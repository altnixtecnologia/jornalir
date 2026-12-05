# Jornal IR — Revisão arquitetural: eventos ("campainha"), navegador e consumo — 04/12/2026

**Etapa:** só diagnóstico e planejamento. Nenhuma mudança funcional nova, nenhum commit, deploy, migration ou escrita em
produção. As melhorias D1/D2/D3/D6 (handoff 64) estão preservadas sem alteração na working tree.

**Fontes:**
- análise estática do código local (base `311f3d74` + D1/D2/D3/D6);
- relatório `19e32f20` (`DESPERDICIOS-SUPABASE-VERCEL-20261204.md`);
- retratos já feitos de `pg_stat_statements`;
- **uma** consulta nova, mínima e só de contagem: confirmação do achado P0 abaixo.

Nenhuma varredura, carga ou build foi feito.

**Legenda:**
- [M] medido;
- [E] estimado;
- A manter · B otimizar · C eventos · D navegador · E eliminar · F periódico necessário.

---

## 0. Achado prioritário (P0): pushes dependem de coincidência desde 28/11

- **Funcionamento:** uma única rota, `/api/cron/agenda-telegram`, executa juntos (`Promise.allSettled`):
  - os lembretes da agenda no Telegram;
  - o **Web Push** (`runPushCron`: push do portal, push da equipe, convites e lembretes de cobertura);
  - o **push nativo** (`runNativePushCron`, FCM);
  - os avisos de solicitações.
- **Defeito:** a migration `20261128100000` (aplicada) passou a chamar essa rota **só** quando há lembrete de agenda
  vencendo ou aviso de Telegram pendente. Notificações do portal, edições, convites da agenda e lembretes de cobertura
  **não** entram na condição. Na prática, esses pushes só saem se coincidirem com um lembrete de agenda.
- **Confirmação [M], consulta de contagem:**
  - 0 entregas pendentes;
  - 0 `notification_events` desde 28/11;
  - último push nativo enviado em 23/10.

  **Nada foi perdido até agora**, mas o próximo push da equipe ou do portal ficará retido.
- **Correção recomendada (C + F, simples):**
  1. a condição do cron passa a incluir "há entrega de push pendente, evento de notificação a vencer, convite sem push ou
     lembrete de cobertura na janela";
  2. opcionalmente, uma "campainha": gatilho em `notification_events` e `agenda_event_invitees` que chama a rota na hora,
     limitado a 1 aviso por transação, com a checagem de minuto mantida como recuperação.
- **Proteções:** já existem claim atômico, reserva UNIQUE e status "uncertain" que nunca é reenviado automaticamente.
  Basta limitar a 1 chamada por minuto pelo próprio cron.
- **Complexidade:** baixa. **Risco:** baixo, porque só amplia a condição.
- **Prioridade 0:** corrigir **antes** de qualquer outra otimização. Afeta som e vibração com o funcionário fora do
  sistema, que só funcionam pelo push.

---

## 1. Matriz consolidada

| # | Funcionalidade | Hoje | Frequência | Consumo | Desperdício | Classe | Proposta | Consumo proposto | Risco | Compl. | Prior. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Pushes (portal, equipe, nativo, cobertura, convites) | rota única sob a condição da agenda | por coincidência | — | **defeito P0** | **C+F** | ampliar a condição; campainha opcional | ≤ 1 HTTP/min só com trabalho | baixo | baixa | **0** |
| 2 | Sininho: contagens + aviso visual | Realtime `postgres_changes` + ciclo de 30 s (D1/D2 locais: 1 aba líder, só convites no ciclo, solta após 10 min oculta) | eventos + 30 s visível | WAL ~117/min com 1 aba, 93% do banco [M] | assinatura mantém leitura do WAL; convites sem evento | **C** | **Broadcast por gatilho** em canal privado por usuário (`user:<id>`), com o aviso levando título e contador | proporcional aos eventos; ~0 em repouso [E] | médio | média | 1 |
| 3 | Convites da agenda no sininho | consulta de 30 s (1–2 queries) | 120/h por navegador visível | [E] 120–240 queries/h | sim | **C** | gatilho em `agenda_event_invitees` → Broadcast só ao convidado | 1 aviso por convite | baixo | baixa | 1 (com o 2) |
| 4 | Contagem de segurança de 5 min | 3–4 queries a cada 5 min | 12/h por navegador visível | [E] 36–48 queries/h | pequeno | **B** | manter até o Broadcast se provar; depois 15 min, mais reconciliação ao reconectar e ao voltar | 4/h | baixo | baixa | 3 |
| 5 | Agenda (tela) | `postgres_changes` em 8 tabelas; refresh agrupado ≤ 1/min; solta após 10 min oculta (D1) | eventos | parte do WAL | assinatura = WAL | **C** | Broadcast por gatilho num tópico da equipe (sinal mínimo "agenda mudou" + data) | por evento | médio | média | 2 |
| 6 | Pauta TV, sessão | `postgres_changes` em 7 tabelas + `router.refresh` a cada 60 s | eventos + 60 s | parte do WAL; 1.440 renders/dia | refresh de 60 s redundante com eventos | **B/C** | entra no mesmo tópico do 5; 60 s → 5 min como recuperação | 288/dia | baixo | baixa | 3 |
| 7 | Pauta TV, dispositivo (D3) | GET `/api/tv-pauta/snapshot` a cada 15 s (1/min oculta, nunca para) | 240/h | RPC ~29 ms [M] + 1 função | snapshot inteiro mesmo sem mudança | **B** | manter 15 s. Opcional: versão barata da pauta (hash/`max(updated_at)`) antes do RPC pesado, respondendo 304 | mesma frequência, consulta leve | baixo | média | 5 |
| 8 | Pareamento da TV | consulta curta durante até 10 min | só no pareamento | desprezível | não | **A** | — | — | — | — | — |
| 9 | Feed público de avisos (D6) | GET a cada 2 min com aba visível; preflight em cache | 30/h por leitor ativo | ~600 RPCs de rate limit/dia [M acumulado] | cada leitura passa pela função, banco e escrita de rate limit | **B+D** | lista pública cacheada na CDN (sem token), com filtro por preferência e "lido/limpo" no navegador; rota atual mantida para compatibilidade | ~0 função/banco por leitura [E] | médio (contrato) | média | 4 |
| 10 | Feed por eventos (Broadcast público) | — | — | — | — | **não recomendado** | cada leitor abriria um WebSocket: limite de conexões simultâneas do plano (risco de sobrecarga) | — | alto | — | — |
| 11 | Publicação programada de matérias | `pg_cron` SQL puro por minuto | 1.440/dia | ~19 ms [M] | não (precisão de horário) | **F** | manter | — | — | — | — |
| 12 | Liberação de edições (`available_at`) | `pg_cron` SQL puro por minuto | 1.440/dia | ~13 ms [M] | não | **F** | manter | — | — | — | — |
| 13 | Separação de matérias das edições | `pg_cron` por minuto com condição SQL; HTTP só com fila [M] | 1 HTTP em 24 h [M] | ~10 ms/min | não; serve também de recuperação de lease | **A/F** | manter | — | — | — | — |
| 14 | Lembretes da agenda / Telegram | condição SQL por minuto | conforme a agenda | ~20 ms/min [M] | — | **F** | manter (com o P0) | — | — | — | — |
| 15 | Log do cron (D5) | sem retenção; 5.760 linhas/dia, ≈ 33 MB/mês [M] | — | 46 MB [M] | linhas "1 row" sem informação | **B/F** | **só retenção** (14/180/365 dias); **não unificar** os 4 jobs agora (seção 4) | regime ≈ 15 MB | baixo | baixa | 3 |
| 16 | Instagram | etapas duráveis + aviso "after" ao salvar + vigia por minuto **que se agenda só com publicação em andamento** | por evento | — | não; é o modelo "campainha" | **A** | manter | — | — | — | — |
| 17 | Facebook | aviso "after" na ação; cron por minuto **inativo** | por evento | — | não | **A** | manter | — | — | — | — |
| 18 | Financeiro / Asaas | webhook (evento) com replay imutável e idempotência; cron diário de serviço | evento + 1/dia | — | não | **A/F** | manter; cobranças nunca por gatilho automático novo | — | — | — | — |
| 19 | Alertas de credenciais | cron diário | 1/dia | — | não | **F** | manter | — | — | — | — |
| 20 | WhatsApp automático | webhook + disparos do financeiro | evento | — | não avaliado para mudança | **A** | **não alterar** (projeto separado do atendimento) | — | — | — | — |
| 21 | NFS-e e assinaturas de contrato | rotas de cron **não agendadas**; processo na ação | sob demanda | — | não | **A** | manter; se ativar, usar aviso por evento + recuperação com condição | — | — | — | — |
| 22 | Cadastros, matérias, financeiro (telas) | Server Actions sob demanda | sob demanda | — | não | **A** | — | — | — | — | — |
| 23 | Fotos do editor | conversão no navegador (local) + plano B no servidor | sob demanda | 0,8–1,9 MB → 80–168 KB [M desktop] | — | **D (feito)** | publicar depois dos testes físicos | — | — | — | — |
| 24 | Portal (páginas, cabeçalho, galeria) | módulos 1 e 2 locais: cache por tag e invalidação por evento | evento | [M local] | — | **C/B (feito)** | publicar | — | — | — | — |
| 25 | Jornal Online | P1/P3 locais (cache por tag, 304) | evento | [M local] | PDF retirado em cache por até 1 h | **B** | decidir prazo e versão do PDF antes de publicar | — | médio | baixa | 4 |
| 26 | PDFs/R2 via Vercel | proxy com Range | por leitura | 5,9 MB por leitura | aguarda domínio | **F** | só na entrada definitiva | — | — | — | — |
| 27 | Rotação de publicidade | navegador; pausa em aba oculta (módulo 2) | local | 0 servidor | não | **A/D** | — | — | — | — | — |
| 28 | Middleware + validação ao voltar | `getUser()` por navegação; foco/pageshow/visibilidade com trava de concorrência | por navegação | ~92 mil leituras de sessão desde 02/11 [M] | pequena duplicidade ao voltar (vários eventos) | **B** | limitar a revalidação ao voltar a 1 por minuto; avaliar `getClaims()` para leitura | −30–50% [E] | baixo | baixa | 5 |
| 29 | Renovação do token (supabase-js) | timer da biblioteca, pausado com aba oculta (comportamento da `GoTrueClient`; confirmar na versão instalada) | ~1/h por aba ativa | desprezível | não | **A** | — | — | — | — | — |
| 30 | Relógio da Agenda (30 s) | local, sem rede | — | 0 | não | **A** | — | — | — | — | — |

---

## 2. D1/D2: respostas às perguntas do proprietário

- **Trocar o Realtime por Broadcast?** Sim, recomendado (C).
  - Gatilhos nas tabelas relevantes enviam `realtime.send(...)` / `realtime.broadcast_changes` para **canais
    privados**: `user:<profile_id>` para convites e avisos pessoais, e um tópico da equipe para solicitações e agenda.
  - Isso dispensa a leitura contínua do WAL feita pelo `postgres_changes`. O custo passa a ser **por evento** (1 linha
    em `realtime.messages` + entrega).
  - Exige migration (gatilhos + políticas em `realtime.messages`) e a troca nos 3 clientes: sininho, Agenda e TV de
    sessão.
  - Até lá, o D1 já reduz o tempo de assinatura.
- **Web Push no lugar do Realtime?** Não. O push depende de permissão, é por aparelho e é mais lento. Ele **complementa**
  (som com o sistema fechado). O sininho continua com Realtime/Broadcast.
- **Convites de 30 s por eventos?** Sim. Gatilho em `agenda_event_invitees` → Broadcast só ao convidado, com título e
  data no próprio aviso: o cliente atualiza o contador sem consultar.
- **Contagem de 5 min:** manter enquanto o Broadcast não estiver comprovado. Depois, 15 min mais a reconciliação ao
  reconectar e ao voltar.
- **Uma aba visível parada por horas** (monitor ligado à noite):
  - hoje, com D1: Realtime ativo + convites a cada 30 s ≈ 120–240 consultas/h [E];
  - com Broadcast: ~0 consultas em repouso.

  Sem Broadcast, alternativa simples (B): detectar inatividade (sem teclado/mouse por 30 min, recurso nativo) e espaçar
  os convites para 5 min. Sem logout e sem suspender formulários.
- **Sem permissão de push:** o funcionário só recebe o contador e o aviso visual com o sistema aberto. Recomendação:
  aviso discreto na tela de preferências e, opcionalmente, som curto dentro da página no aviso visual (o navegador
  exige uma interação prévia na aba).
- **PWA, celular e segundo plano:** o sistema operacional suspende timers e WebSocket. Ao voltar, a reconciliação
  (visibilidade/foco/reconexão) já recalcula. Fora do app, só o push é confiável, o que reforça o **P0**.
- **Avisar só o interessado:** com canais privados por usuário, sim. Hoje cada assinante recebe toda alteração da
  tabela, filtrada pela RLS, e reconsulta.
- **WAL:** não presumir que desligar o Realtime zera toda a leitura do WAL. Há outras assinaturas (Agenda, TV de
  sessão), e o comportamento do Realtime sem assinantes precisa ser **medido** depois de publicar o D1. Teste
  adicional: retrato de `pg_stat_statements` com 0 assinaturas.

## 3. D3 — TV

Manter 15 s e o funcionamento atual. Alternativas avaliadas:

| Alternativa | Avaliação |
|---|---|
| Broadcast | a TV não tem sessão Supabase (cookie de dispositivo); exigiria token de canal e conexão permanente. **Não recomendado** |
| 304 por ETag | evita transferência, mas não a função nem o RPC |
| Versão barata antes do RPC | ganho real só com TVs ligadas o dia todo. **Opcional, prioridade baixa** |

A regra "nunca para de consultar quando o navegador informa oculto por engano" foi preservada (1/min).

## 4. D5 — avaliação separada (nada executado)

- **Retenção:** recomendada (B/F).
  - Sucessos dos 4 jobs por minuto: 14 dias. Demais jobs: 180 dias. Falhas: 365 dias.
  - Nenhum log de auditoria, financeiro, fiscal, de segurança ou de publicação está nesta tabela.
  - A exclusão diária afeta ≈ 5.760 linhas: leve, mas convém rodar de madrugada e em lotes, se necessário.
- **Unificação dos 4 jobs: não recomendada agora.**
  - Benefício: ↓75% linhas e 3 processos/min a menos.
  - Riscos:
    - a execução passa a ser sequencial: um passo travado por lock atrasa os outros (exigiria `lock_timeout` e
      `statement_timeout` por passo);
    - uma transação única segura os locks das matérias até o fim do job;
    - o isolamento de falhas fica dependente de subtransações;
    - um log único piora o diagnóstico.
  - Tempo típico somado ≈ 60–80 ms [M média histórica], então não há risco de estourar o minuto. Ainda assim, o ganho
    não compensa: a retenção já resolve o armazenamento.
  - Reavaliar só se o número de processos do `pg_cron` virar problema.

## 5. D6 — feed por eventos

Um Broadcast público para leitores anônimos abriria um WebSocket por leitor, com risco de estourar o limite de
conexões simultâneas do plano em pico de audiência. **Não recomendado.**

Melhor: **D/B**, ou seja, um feed público cacheado na CDN e preferências, "lido" e "limpo" guardados no navegador,
mantendo a rota atual, com autenticação, origem e limites, para compatibilidade com app/PWA. Ganho proporcional à
audiência. Hoje é pequeno (~600 leituras/dia [M acumulado]): prioridade 4.

## 6. Proteção contra sobrecarga (aplicável às propostas C)

| Propostas | Proteção |
|---|---|
| Gatilhos de Broadcast | sem consulta dentro do gatilho; payload mínimo; `AFTER ... FOR EACH STATEMENT` quando houver lote, para agrupar; nunca disparam escrita em tabela observada (**sem loops**) |
| Campainha do push (P0) | 1 aviso por transação (`set_config` local, mesmo padrão do `notify_portal_article_visibility`); cron de minuto como **recuperação**; rota com claim atômico e lote máximo (`MAX_SEND_PER_RUN = 20`); "uncertain" nunca é reenviado |
| Retomada depois de indisponibilidade | lotes limitados por execução (20 web push / 10 nativos) impedem rajadas: a fila escoa em minutos, nunca milhares de chamadas simultâneas. Retentativas limitadas por `attempts < 3` (Telegram). Manter esse padrão |
| Cobranças e publicações | **nenhuma** ação financeira ou de publicação passa a ser disparada por gatilho novo. Idempotência atual (replay imutável do Asaas, publicações sociais duráveis) preservada |
| Desligamento emergencial | flags existentes (`site_notification_feature_flags`, social em homologação). Para o Broadcast, uma flag de configuração faz o cliente voltar ao `postgres_changes`/consulta |

## 7. O que pode causar sobrecarga ou instabilidade (atenção)

1. **P0:** pushes retidos; com a correção, a primeira execução escoa a fila em lotes (seguro).
2. Broadcast público para leitores: limite de conexões. Evitar.
3. Unificar os jobs do cron sem timeouts por passo: atraso em cascata.
4. Gatilhos que consultam ou escrevem em tabelas observadas: loops. Evitar por desenho.
5. Polling de 5 s na TV com várias TVs: já reduzido para 15 s.
6. Aba esquecida aberta com `postgres_changes`: mitigado pelo D1; resolvido pelo Broadcast.

## 8. Sequência de implementação proposta (cada item depende de aprovação individual)

| Ordem | Item | Benefício | Risco | Consumo durante o desenvolvimento |
|---|---|---|---|---|
| 0 | **P0:** condição do cron inclui trabalho de push (+ campainha opcional) | restaura pushes, som e vibração | baixo | só local + 1 migration pequena |
| 1 | Publicar D1/D2/D3/D6 (já prontos) e **medir** o WAL sem assinantes | valida a hipótese do WAL | baixo | 2 retratos de `pg_stat_statements` |
| 2 | Broadcast privado: sininho (avisos + convites) | ~0 consultas em repouso; só o destinatário | médio | banco descartável local para gatilhos/RLS |
| 3 | Broadcast: Agenda + TV de sessão (60 s → 5 min) | elimina as últimas assinaturas `postgres_changes` | médio | idem |
| 4 | Retenção do log do cron (sem unificar) | armazenamento estável | baixo | 1 migration |
| 5 | Contagem de segurança 5 → 15 min (depois do 2) | pequeno | baixo | local |
| 6 | Jornal Online: decisão sobre o PDF retirado | segurança editorial | médio | local |
| 7 | Feed público em CDN + estado no navegador | proporcional à audiência | médio | local |
| 8 | TV: versão barata antes do RPC; revalidação ao voltar limitada a 1/min | pequeno | baixo | local |

**Não vale a pena alterar:** Instagram, Facebook, financeiro/Asaas, WhatsApp automático, NFS-e/assinaturas, publicação
programada, liberação de edições, separação de matérias, pareamento da TV, relógio da Agenda e renovação de token.

**Depende de testes adicionais:**
- WAL com 0 assinaturas;
- Broadcast com RLS em banco descartável;
- PWA/celular em segundo plano;
- push em aparelho físico;
- fotos em Android/iPhone físicos;
- Safari WebP real;
- comportamento da borda da Vercel ao revalidar o PDF.

**Pendências mantidas:**
- consolidação (base `311f3d74`, integrar o Jornal Online, que já contém o cache, sem duplicar commits);
- PDF retirado em cache;
- testes físicos;
- domínio oficial/CDN do R2;
- separação dos dois projetos de WhatsApp.
