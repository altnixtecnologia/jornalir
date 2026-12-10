# Campainha experimental (sininho + convites da Agenda) — implementação local e comparação A/B/C (04/12/2026)

> **06/12/2026:** migration renumerada de `20261210100000` para `20261212100000` (a versão antiga colidia com
> `20261210100000_social_scheduling_instagram_advance` da branch de agendamento; ledger oficial termina em `20261209100000`).

**Estado:** implementado só localmente na branch `feat/campainha-eventos-20261204` (base `5c9fb2fc` = linha de
produção com a P0). **Sem commit, push, migration, deploy ou escrita em produção.** O piloto depende de autorização.
Legenda: **[M]** medido; **[E]** estimado a partir do código/medições anteriores; **[P]** só o piloto pode medir.

## 1. O que foi implementado

| Parte | Arquivo | Resumo |
|---|---|---|
| Banco (não aplicado) | `supabase/migrations/20261212100000_bell_private_signals.sql` | gatilhos de instrução em `admin_notifications`, `site_interest_requests`, `agenda_event_invitees` e `agenda_events` (só mudança de status/data/tipo) gravam 1 aviso mínimo via `realtime.send`. 2 políticas **somente de leitura** em `realtime.messages`: `staff-bell` (`is_active_staff()`, a mesma regra de leitura das tabelas) e `staff-user:<auth.uid()>`. Lote de mais de 20 linhas → 1 `recount`. Convites: 1 aviso por pessoa por instrução. Desligável sem deploy por `update public.bell_signal_control set enabled=false` (revisão de 05/12; substitui a configuração `ir.bell_signals`) |
| Rollback | `supabase/rollback/20261212100000_bell_private_signals.rollback.sql` | remove 10 gatilhos, 7 funções, 2 políticas e o registro no ledger |
| Lógica do cliente | `apps/sistema/src/lib/notifications/bellSignals.ts` | validação do contrato v1, deduplicação (200 ids), ordem por linha, conjuntos exatos (até 500), saúde do canal, agrupamento |
| Sininho | `apps/sistema/src/components/admin/AdminNotificationBell.tsx` | `leadBroadcast()` novo; `leadPostgresChanges()` = D1/D2 **inalterado** (modo de emergência); trava e mensagens entre abas por usuário |
| Service worker | `apps/sistema/public/sw.js` | após mostrar a notificação, avisa as abas abertas (`{type:"ir-push", kind}`, sem texto) |
| Testes | `tests/campainha/c-0{1,2,3}-*.sql`, `apps/sistema/test/campainha-sininho-convites.test.ts` | ver §4 |

Ajuste em relação ao documento de decisões: os tópicos `staff-admin` e `staff-requests` viraram um só,
`staff-bell`, porque a regra de leitura das duas tabelas é a mesma (`is_active_staff()`). Resultado: 2 canais por
navegador.

**Modo (desligamento emergencial):** a variável `NEXT_PUBLIC_BELL_SIGNAL_MODE` decide.
- Ausente (padrão) ou qualquer outro valor: funcionamento D1/D2 para todos. A opção local é ignorada.
- `pilot`: só os navegadores com `localStorage["ir:bell-signal-mode"]="broadcast"` usam a campainha.
- `broadcast`: todos usam a campainha.

## 2. Fato de produção que muda a análise [M]

Consulta de catálogo de 04/12, só leitura:
- O slot `supabase_realtime_messages_replication_slot` (pgoutput) **já está ativo** em produção. O Broadcast do banco
  não cria um fluxo de replicação novo.
- O slot do `postgres_changes` (wal2json) também está ativo.
- Ainda usam `postgres_changes`: o sininho, a Agenda e a TV da pauta, além de `SiteRequestNotificationBell`, que
  nenhuma tela usa.

## 3. Comparação dos três cenários

A = publicado hoje · B = D1/D2 (local, ainda não publicado) · C = campainha (local).

| Critério | A (publicado) | B (D1/D2) | C (campainha) |
|---|---|---|---|
| **Consultas do sininho por hora, aba visível, sem eventos** | 360–480 **por aba** [E, contado no código] | 140–260 **por navegador** [E] (convites a cada 30 s + contagem completa a cada 5 min) | **≤ 60 por navegador** [E]: só a contagem de segurança (5 consultas a cada 5 min). Voltar à aba ou ganhar foco gera +5, e uma recontagem em andamento absorve a outra |
| **Leitura do WAL causada pelo sininho** | contínua com qualquer aba: 117 consultas/min, ≈ 47 s de banco/h, 93% [M, 04/12] | igual enquanto houver aba visível; 0 após 10 min sem aba visível [E] | **o sininho deixa de consultar o WAL** (não assina `postgres_changes`). O slot de mensagens já existe [M]. Se a Agenda ou a TV estiverem abertas, a leitura continua por causa delas [P] |
| **Custo no banco por acontecimento** | o Realtime aplica o RLS da alteração para cada assinante, e **cada aba** reconta (4–5 consultas) | cada **navegador** reconta (4–5 consultas) | gatilho + 1 linha em `realtime.messages`: ≈ 85 µs a mais por gravação [M local]; atualização irrelevante +10 µs [M local]. Contador: **0 consultas**. Aviso visual: 1 leitura por chave para o grupo. Convite: 1–2 consultas **só para o convidado** |
| **Vários acontecimentos ao mesmo tempo** (ex.: 30 avisos numa instrução) | 30 eventos × aba → até ~150 consultas por aba [E] | até ~150 por navegador [E] | **1 aviso `recount`** → 1 recontagem (5 consultas) por navegador após 1 s [M: 25 linhas → 1 aviso] |
| **Mensagens Realtime** | 1 por alteração por assinante (todo staff recebe tudo) | 1 por alteração por navegador | 1 por acontecimento por inscrito do tópico. Convites vão **só ao convidado** |
| **Conexões simultâneas** | 1 WebSocket por aba | 1 por navegador; liberada após 10 min oculta | igual a B (2 canais na mesma conexão) |
| **Invocações da Vercel** | 0 (o sininho consulta o Supabase direto) | 0 | 0. O repasse do SW não chama servidor |
| **Sem nenhum acontecimento** | WAL contínuo + 360–480 consultas/h por aba | WAL enquanto visível + 140–260/h por navegador | ≤ 60 consultas/h por navegador visível; sem WAL do sininho; só o heartbeat do WebSocket, que não passa pelo banco [E] |
| **Após indisponibilidade** | o SDK tenta reentrar indefinidamente; recontagem ao voltar | igual a A, com 1 navegador em vez de N abas | recontagem agrupada ao reconectar. **Após 3 recusas seguidas, desiste**: consulta de 30 s e nova tentativa a cada 5 min ou ao voltar à aba, sem martelar entradas em canal |
| **CPU/memória no navegador** | — | — | 1,9 µs por aviso processado [M, 100 mil avisos em 187 ms]. Memória limitada por construção: ≤ 1.000 ids + 200 recentes + ≤ 2.000 horários [E < 0,5 MB]. A medição de heap foi inconclusiva |

**O que NÃO está comprovado:**
- quanto o Realtime cobra internamente pelos canais privados [P];
- se a leitura do WAL cai a zero com só o sininho em C (Agenda e TV abertas mantêm a leitura) [P].

Por isso **C ainda não é considerado superior**: os ganhos de consultas e de agrupamento são estruturais e foram
verificados no código e no banco descartável; o ganho de WAL depende do piloto.

## 4. Testes executados (local)

**Banco descartável PG18** (`realtime.send` e `realtime.topic` copiados de produção): **30/30 cenários** [M].
- Delta privado sem título nem mensagem; leitura gera `n-`; edição irrelevante não gera aviso.
- Lote de 25 → 1 `recount`; lote de 3 → 1 aviso agrupado.
- Solicitação sem nome, telefone ou e-mail.
- Convites: 1 aviso por pessoa, agrupado, nunca no tópico geral; resposta avisa; cancelamento avisa só os pendentes;
  exclusão em cascata avisa.
- Autorização:
  - A entra em `staff-bell` e no próprio tópico; **A não entra no tópico de B**;
  - perfil sem equipe, sem sessão ou tópico desconhecido: negado;
  - **perfil desativado perde o canal**.
- O cliente **não consegue inserir** em `realtime.messages` nem executar `bell_signal_send`.
- `ir.bell_signals=off` não envia.
- **Com o Realtime indisponível, a gravação conclui.**
- Nenhum gatilho em `realtime.messages` (sem laço); funções revogadas; nenhuma política de envio.

**Concorrência** [M]: 4 sessões × 600 gravações + 100 ciclos de convite em paralelo, sem erros:
- 1.200 `n+` e 1.200 `n-`, com 0 não lidos no fim, coerentes;
- 402 avisos de convite = 400 esperados + 2 da limpeza inicial.

**Defeito real encontrado e corrigido pelo teste:** no gatilho de INSERT, a CTE citava `old_rows`, que não existe
nessa operação. O erro era engolido como aviso, então nenhum convite seria sinalizado.

**Cliente** (`tsx --test`): 13 testes novos, mais as suítes D1/D2/D6, cron, TV e P0: **33/33**.
- Modos e desligamento emergencial; validação do contrato.
- Duplicados (id e transição); fora de ordem; contador nunca negativo; reaplicação durante a recontagem.
- **Simulação com 50 rodadas de duplicação e troca de ordem:** o contador exato nunca desvia. Com perda, a
  recontagem corrige.
- Agrupamento; canal desiste após 3 falhas.
- Identidade por usuário (trava, mensagens, troca e saída); SW sem texto; contrato da migration e do rollback.

**Suíte completa do sistema:** 949/973. As 24 falhas (contratos, PDF, NFS-e, Asaas) **se repetem iguais na linha de
produção limpa** (`5c9fb2fc`): são anteriores e não relacionadas. `tsc` sem erros.

**Consumo durante o desenvolvimento:** `tsc` 6 s, suíte completa 27 s (uma vez), testes de banco com poucos segundos.
Nenhum build e nenhum serviço permanente.

## 5. Segurança — como cada ponto foi tratado

| Ponto | Tratamento |
|---|---|
| Isolamento entre usuários | tópico pessoal amarrado a `auth.uid()` no RLS [M]; mensagens entre abas carregam o usuário e as abas de outra sessão ignoram; trava por usuário |
| Revogação durante conexão aberta | o RLS é verificado ao entrar e, pelo comportamento documentado do Realtime, ao renovar o token [P]. **Mitigação independente:** o aviso não tem conteúdo (só ids); o texto é lido sob o RLS da tabela, então quem foi revogado não recebe nada além de "algo mudou" até a próxima verificação |
| Troca de usuário / saída | efeito ligado ao `uid`: encerra canais, solta a trava, zera contador e aviso |
| Duplicados / fora de ordem | id do aviso (200 recentes) + horário do banco por linha + conjuntos exatos [M] |
| Perda de conexão / recuperação | recontagem ao reconectar, ao voltar à aba e no foco; contagem de 5 min mantida |
| Falha do Web Push | é só complemento: o sininho funciona por Broadcast + recontagem |
| Falha do Broadcast | 3 recusas → consulta de 30 s (como hoje). Gravação nunca falha [M] |
| Sem permissão de notificações | sem push o sininho funciona igual dentro do sistema; som e notificação do sistema continuam dependendo do push, como hoje |
| Múltiplas abas | 1 líder por usuário e navegador (D1); as outras recebem o estado por BroadcastChannel |
| Laços | gatilhos só chamam `realtime.send`; nenhum gatilho em `realtime.messages` [M] |
| Dados sensíveis | avisos sem título, mensagem, nome, telefone ou e-mail [M] |
| Clientes emitindo eventos | sem política de INSERT; funções revogadas [M] |

## 6. Riscos e pendências

1. **Custo e quotas do Realtime nos canais privados** [P]: medir no piloto, com `pg_stat_statements` antes e depois e a
   contagem de `realtime.messages`.
2. **O WAL continua sendo lido por Agenda e TV.** O ganho total exige levar a Agenda e a TV ao mesmo modelo depois
   (fora do escopo; decisão do proprietário).
3. `realtime.messages` guarda os avisos em partições diárias por poucos dias (gerido pelo Supabase). O volume esperado
   é de dezenas por dia.
4. O gatilho de instrução em `agenda_events` monta as tabelas de transição em **toda** atualização da tabela. O custo
   é pequeno (+10 µs medido em tabela similar), mas é uma tabela com vários gatilhos: observar no piloto.
5. Revogação durante a conexão depende da reverificação do Realtime na renovação do token [P]; mitigada por avisos
   sem conteúdo.
6. Teste com Realtime real (navegador + projeto) só é possível no piloto: o banco descartável não tem o servidor
   Realtime.

## 7. Recomendação

**Ainda não substituir.**
1. Publicar primeiro **D1/D2** (só cliente, sem migration; risco menor; corta o custo de abas esquecidas).
2. Depois, com autorização, um **piloto de C**: aplicar a migration (inofensiva sem inscritos: só grava avisos) e usar
   `NEXT_PUBLIC_BELL_SIGNAL_MODE=pilot` com a opção local ligada **apenas no navegador do proprietário**. Medir WAL,
   consultas e mensagens por 1–2 dias.
3. Só então decidir entre `broadcast` para todos ou manter D1/D2.

O modo D1/D2 continua no código como desligamento imediato.
