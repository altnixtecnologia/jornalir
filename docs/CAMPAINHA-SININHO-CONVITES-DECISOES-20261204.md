# Módulo experimental da campainha: sininho e convites da Agenda — decisões técnicas (04/12/2026)

**Estado:** desenho. Implementado localmente em 04/12 (ver `CAMPAINHA-EXPERIMENTAL-RESULTADOS-20261204.md`); os tópicos `staff-admin` e `staff-requests` foram unidos em `staff-bell` (mesma regra `is_active_staff()`). Sem publicação. Construído sobre D1/D2 (liderança entre abas e
BroadcastChannel), que ficam preservados. Base de dados: código local + 2 consultas leves de catálogo.

**Encontrado em produção [M]:**
- `realtime.send(payload, event, topic, private)` e `realtime.broadcast_changes(...)` existem;
- `realtime.messages` tem RLS ligado, **sem políticas** (canais privados nunca usados) e 0 linhas;
- existe a publicação própria `supabase_realtime_messages_publication`.

## 1. Alternativas comparadas

| Alternativa | Como avisa | Custo da sinalização | Direcionado? | Confiabilidade | Veredito |
|---|---|---|---|---|---|
| A. `postgres_changes` (hoje, com D1) | o Realtime **consulta** o WAL ~2×/s com RLS por mudança enquanto houver assinante | **contínuo** mesmo sem eventos: 93% do banco com 1 aba [M] | não: todo staff recebe toda alteração e reconsulta | boa; convites não cobertos (sem Realtime) | substituir |
| B. **Broadcast do banco, canal privado** (`realtime.send` em gatilho) | gatilho grava 1 mensagem em `realtime.messages`, entregue pelo Realtime aos inscritos do tópico | **por evento** (1 linha + entrega); autorização por RLS **só ao entrar** no canal; ~0 em repouso [E] | **sim**: tópico por usuário e por permissão | entrega no máximo uma vez: precisa de reconciliação (reconexão, foco e contagem de segurança) | **recomendado (principal)** |
| C. Web Push → service worker → abas (`postMessage`) | o push da equipe (já despertado pelo P0) acorda o SW, que avisa as abas abertas | nenhuma conexão própria; 1 função Vercel por evento, que já existe para o push | sim, por aparelho | depende de permissão e cadastro do aparelho; segundos de atraso | **complemento** (atualiza o sininho na hora para quem tem push) |
| D. Só consulta periódica (30 s, com ETag) | o cliente pergunta | 120–240 consultas/h por navegador visível [E] | — | simples | **mantida só como rede de segurança (5 min)** |
| E. SSE/conexão longa na Vercel | função aberta por usuário | função contínua por usuário | sim | — | **rejeitado** (custo e conexões permanentes) |

**Ponto a medir, sem presumir:** o Broadcast do banco também usa replicação lógica (publicação própria de
`realtime.messages`). A expectativa é que o fluxo contínuo e a autorização feita uma vez sejam muito mais baratos que a
consulta repetida do `postgres_changes`. **O custo real da sinalização será medido** no piloto com dois retratos de
`pg_stat_statements` e a contagem de `realtime.messages`, antes de qualquer decisão de ampliar.

## 2. Desenho proposto (B + C + D)

- **Tópicos privados** (autorização por políticas novas em `realtime.messages`, somente `select` para `authenticated`;
  **nenhum cliente envia**):
  - `staff-user:<profile_id>`: convites, reconvites e respostas da própria pessoa. Política: `realtime.topic() =
    'staff-user:' || auth.uid()`;
  - `staff-admin`: `admin_notifications` (inserção e leitura). Política: `is_active_staff()`, a mesma regra da tabela;
  - `staff-requests`: `site_interest_requests`. Política: as mesmas permissões granulares da tabela
    (`publicidade.solicitacoes_gerenciar` ou `assinaturas.assinaturas_criar`).
- **Gatilhos de sinal** (`AFTER INSERT/UPDATE`):
  - payload mínimo, que basta para dispensar consulta quando possível:
    - aviso administrativo: `{id, title, message, href}` → aviso visual imediato e contador +1, sem consulta;
    - leitura: `{id, read:true}` → contador −1;
    - convite: `{event_id, status, invited_at}` → recalcula só os convites da pessoa (1–2 consultas, agrupadas em 1 s);
    - solicitação: `{id, attended}` → 1 contagem agrupada;
  - sem consulta dentro do gatilho; nunca grava em tabela observada (**sem laço**);
  - gravação em lote (mais de 20 linhas na mesma instrução) → 1 sinal "recontar" em vez de um por linha.
- **Cliente**: a aba líder de D1 abre os canais privados numa **única conexão por navegador** e repassa às outras abas
  pelo BroadcastChannel (já existe).
  - **Deduplicação:** guarda os últimos 200 ids recebidos (de Broadcast e de push).
  - **Recuperação:** ao reconectar, voltar à aba ou ganhar foco, recálculo completo.
  - **Rede de segurança:** contagem completa a cada 5 min **mantida** até a comprovação.
- **Complemento C:** o `sw.js` repassa às abas abertas (`clients.matchAll` → `postMessage`) o push da equipe que já
  recebe. A aba atualiza na hora; o som e a notificação do sistema continuam iguais.
- **Sem permissão de push:** funciona só com B + D enquanto o sistema está aberto, igual a hoje.
- **Desligamento emergencial:** uma variável de ambiente (`NEXT_PUBLIC_BELL_SIGNAL_MODE`, padrão `postgres_changes`)
  faz o cliente voltar ao modo atual sem novo deploy de banco. Os gatilhos sem inscritos não custam entrega.

## 3. Proteções

| Risco | Proteção |
|---|---|
| Evento perdido (entrega no máximo uma vez) | reconexão, foco e visibilidade recalculam; contagem de 5 min |
| Duplicado (Broadcast + push, reconexão) | ids recentes ignorados; contador reconciliado pela contagem |
| Fora de ordem | o contador local nunca fica negativo; a próxima contagem corrige |
| Rajada (importação, muitas leituras) | sinal único "recontar" por instrução com muitas linhas; recálculo no cliente agrupado em 1 s |
| Vazamento entre usuários | tópico por `auth.uid()` e por permissão em RLS; payload sem dados privados além do que a tabela já mostra |
| Conexões | 1 WebSocket por navegador (líder); solto após 10 min sem aba visível (D1) |
| Laço | gatilhos só chamam `realtime.send` |

## 4. Validação antes de propor publicação

1. Banco descartável: gatilhos, payloads, políticas RLS por usuário e permissão, lote → sinal único (sem Realtime
   real).
2. Teste de cliente local: liderança, deduplicação, recuperação, modo de emergência.
3. **Piloto em produção (exige autorização):** migration dos gatilhos e políticas + cliente com o modo `broadcast`
   ligado. Medir antes e depois o WAL, `realtime.messages`, as consultas do sininho e as conexões.
4. Agenda e TV de sessão: só depois do piloto validado (decisão do proprietário).
