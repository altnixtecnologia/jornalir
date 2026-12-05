# P0 — Pushes independentes de lembretes da Agenda/Telegram (04/12/2026)

**Estado:** pronto, **sem commit**, aguardando autorização de publicação isolada. Branch
`fix/push-cron-condicao-20261204`, criada a partir da linha publicada `311f3d74`, sem nenhum outro módulo de otimização.

## 1. Defeito

`/api/cron/agenda-telegram` executa juntos, numa só chamada:
- Telegram;
- **Web Push** (portal, equipe, convites, lembretes de cobertura e atrasos);
- **push nativo** (FCM).

Desde a `20261128100000` (mantida pela `20261201120000`), o job por minuto só chamava a rota com lembrete de Agenda ou
aviso de Telegram pendente. Os pushes ficavam retidos até coincidir com um deles.

**Medido em produção (leitura):** 0 entregas pendentes, 0 eventos de notificação desde 28/11, último push nativo em
23/10. Nada foi perdido até agora. **Reproduzido** em banco descartável: com push pendente, a função anterior fez 0
chamadas.

## 2. Correção (`supabase/migrations/20261209100000_push_worker_condition_and_event_kick.sql`)

Só banco; **não exige deploy da Vercel**. Mesma rota, mesmo `cron.job`, **nenhum cron novo**.

1. **`push_work_pending()`**: condição só de leitura que espelha o que a rota processa.
   - (a) Portal: entrega pendente no prazo (mesmo filtro de `claim_site_push_deliveries`: urgente 1 h, demais 24 h).
   - (b) Aplicativos: entrega nativa pendente, ou evento do portal sem entrega para aparelho elegível (mesma junção e
     regra geográfica de `claim_native_push_deliveries`).
   - (c) Equipe: aviso no prazo (agenda 10 min, urgente 60 min, demais 24 h), aparelho ativo, preferência ligada, perfil
     ativo da equipe, sem entrega.
   - (d) Convites pendentes (24 h) de reunião futura sem aviso gerado.
   - (e) Lembretes de cobertura (sonoro e confirmação) na janela de 10 min, sem aviso da mesma revisão.
   - (f) Atraso: janela de 60 min, responsável sem concluir, sem aviso de atraso.

   Cada item é um EXISTS com saída antecipada. Com deduplicação, a rota **não** é chamada a cada minuto depois que o
   aviso já foi gerado.
2. **Job por minuto existente**: condições antigas **ou** `push_work_pending()`. É a **recuperação**: horários
   programados, janelas e qualquer aviso perdido.
3. **Campainha**: criar notificação (`notification_events`) ou convite/reconvite (`agenda_event_invitees`) desperta a
   rota na hora.
   - 1 chamada por transação.
   - Intervalo mínimo de 20 s entre chamadas, com trava sem espera (`SKIP LOCKED`).
   - **Sem laço**: gravações da própria rota (`service_role`) não despertam.
   - Horário futuro não desperta: o job pega no horário.
   - Falha no despertar só gera warning e **nunca desfaz** a gravação do usuário.

**Duplicidade e lotes:**
- a rota já reserva cada envio de forma atômica (UNIQUE/claim com `SKIP LOCKED`), e `uncertain` nunca é reenviado;
- uma chamada a mais não duplica;
- lotes inalterados: 20 web push do portal, até 50 nativos, 20 da equipe por execução;
- retentativas do Telegram continuam limitadas a 3.

Depois de uma indisponibilidade, a fila escoa em lotes, sem rajadas.

**Execuções demoradas e sobrepostas (verificado no código):** cada etapa reserva antes de enviar.

| Etapa | Reserva |
|---|---|
| Telegram da Agenda | `insert` com chave única em `agenda_telegram_delivery` (`23505` → pula) |
| Portal / nativo | claim `for update skip locked` + status `sending`; `sending` há mais de 5 min vira `failed` e nunca é reenviado |
| Equipe | `insert` UNIQUE `(event_id, device_id)` em `notification_deliveries` antes do envio |
| Avisos | `upsert ... ignoreDuplicates` por `dedupe_key` |
| Solicitações no Telegram | `skip locked`, `attempts < 3` |

Duas execuções simultâneas não duplicam envios. A frequência fica limitada a 1 por minuto (job) mais, no máximo, 1 a
cada 20 s (campainha), e só quando há eventos.

## 3. Testes (banco descartável local, PostgreSQL 18; Vault e `pg_net` simulados; **nenhum push real**)

- `tests/push/p0-01-schema-descartavel.sql` (mesmas colunas e índices),
  `p0-02-defeito-funcao-anterior.sql` (reprodução) e `p0-03-cenarios.sql`: **41/41**. Cobrem portal, nativo,
  equipe, convites, cobertura, atraso, condições antigas, campainha, falha sem segredo e permissões.
- **Concorrência:** 3 transações simultâneas → **1 chamada**; as 3 gravações concluídas sem espera.
- **Custo [M, local]:** a condição com 50 mil eventos históricos, 200 perfis e 500 aparelhos leva ≈ 20 ms. Produção tem
  ≈ 30 eventos: desprezível [E]. Nenhum índice novo é necessário agora; se `notification_events` crescer muito, avaliar
  índice em `scheduled_at`.
- **Rollback:** testado (remove tudo e volta exatamente ao comportamento anterior). Migration reaplicada 2× sem erro.
- `apps/sistema/test/push-worker-condition-p0.test.ts`: confere que a condição em SQL espelha a rota (prazos,
  preferências, chaves de deduplicação, janelas, lotes, campainha e permissões). Com `agenda-invitation-push` e
  `cron-consumption-and-staff-check`: **16/16**.
- **Compatibilidade com produção (leitura de `information_schema`):**
  - todas as colunas existem;
  - nenhum nome colide;
  - `invoke_agenda_telegram_cron` em produção é **idêntica** à base (md5 `1747028a…`);
  - ledger em `20261208100000`;
  - `pg_net` 0.20.4.

## 4. Roteiro de publicação isolada (quando autorizado)

1. Conferir de novo: ledger sem `20261209100000`; md5 da função igual; 0 publicações e pushes em andamento.
2. Aplicar **só** esta migration, em transação, com o registro no ledger.
3. Pós-checagem:
   - 3 funções e 3 gatilhos criados;
   - `push_work_pending()` retorna `false` (nada pendente hoje), então o cron continua sem chamar a rota;
   - `cron.job_run_details` sem falhas nos minutos seguintes;
   - `net._http_response` sem chamadas novas sem motivo.
4. Teste real **opcional e só com autorização**: um aviso de equipe direcionado a um aparelho do proprietário. Confirmar
   o recebimento e que houve exatamente 1 entrega.
5. **Rollback:** `supabase/rollback/20261209100000_push_worker_condition_and_event_kick.rollback.sql`. Também remove o
   registro do ledger.

Não é preciso deploy na Vercel. Os módulos de otimização continuam locais.

## 5. Observações

- Inserções feitas pelo sistema com `service_role` (fora da rota) não despertam na hora; são enviadas pelo job em até
  1 min.
- Lembretes de horário (Agenda, cobertura, atraso) continuam com precisão de minuto pelo job, como antes.

## 6. Publicação realizada (04/12/2026, autorizada)

- **Antes:**
  - ledger em `20261208100000`;
  - função do cron idêntica à base (md5 `1747028a…`);
  - nenhum objeto novo existente;
  - filas em 0;
  - 0 chamadas HTTP e 0 falhas na última hora.
- **Commit e push:** commit `db091be3`; push fast-forward `311f3d74..db091be3` na linha
  `solicitacoes-financeiro-contratos-irc-20261031`. O remoto não tinha divergências.
- **Migration:** aplicada em transação com registro no ledger (HTTP 201). Sem deploy na Vercel.
- **Depois:**
  - ledger com `20261209100000`;
  - 4 funções e 3 gatilhos presentes;
  - o cron usa `push_work_pending()`;
  - tabela de controle zerada e sem acesso para `authenticated`;
  - `push_work_pending()` = falso; filas em 0.
- **Custo [M]:** a primeira chamada por conexão é ≈ 14 ms (compilação e catálogo em cache, 2.573 blocos); as
  seguintes ≈ 2 ms (≈ 17 blocos). As tabelas têm 1 a 3 blocos: não há varredura relevante.
- **Observação de 6 min [M]:**
  - job 2 bem-sucedido em todas as execuções, com 31–47 ms (221 ms na primeira, com cache frio);
  - 0 falhas em todos os jobs;
  - **0 chamadas à Vercel** sem trabalho;
  - fila HTTP vazia;
  - nenhum despertar (nenhum evento criado).
- **Sem notificações reais.** O teste real com aparelho do proprietário continua opcional e depende de autorização.
- **Rollback pronto:** `supabase/rollback/20261209100000_push_worker_condition_and_event_kick.rollback.sql`.
