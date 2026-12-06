# IR Controle — Ajustes finais do login e preparação da consolidação (06/12/2026)

Relatório para o proprietário e para a análise externa. Continuação de `docs/LOGIN-SESSOES-CONSUMO-20261206.md`.

**Nada foi publicado.** Não houve commit, push, deploy, migration em produção, exclusão, desconexão geral nem ativação de piloto.
Consultas em produção: somente leitura. Branches, worktrees e stashes preservados.

---

## 1. Decisões registradas (sem alteração de código)

| Item | Decisão | Situação |
|---|---|---|
| Biometria/Passkeys | Futuro, quando a integração oficial do Supabase estiver estável (hoje é experimental no SDK 2.116). | Pendência registrada |
| Turnstile | Não agora. Autenticação e limites de tentativas atuais preservados. | Sem mudança |
| Validade dos tokens | Mantida (JWT e renovação do projeto não alterados). | Sem mudança |

## 2. Proteção contra perda de trabalho não salvo

**Problema encontrado:** quando a sessão terminava (inatividade ou "Sair") com o editor de matérias alterado, o aviso do navegador
"sair do site?" (`beforeunload`) prenderia a navegação para o login. Nesse caso a aba ficaria parada, sem sessão. O mesmo valia para as
permissões pendentes em Usuários.

**Solução:**

- **Ordem do encerramento:** o encerramento dispara um evento síncrono (`ir:sessao-encerrando`) **antes** do `signOut`.
- **Editor de matérias** (`ArticleForm`): ao receber o evento com alterações não salvas, guarda um **rascunho de recuperação** e solta a
  proteção de saída. O logout de 15 minutos continua obrigatório e não é atrasado (a gravação é local e síncrona).
- **Onde fica o rascunho:** no `sessionStorage` **da própria aba**.
  - Some ao fechar a aba e não é compartilhado com outras abas.
  - Validade de 12 horas, limite de 1,5 MB, chave por usuário e matéria.
  - Rascunhos de outro usuário na mesma aba são apagados e nunca oferecidos.
- **O que entra no rascunho:** somente campos editoriais (título, linha fina, corpo, seção, localidade, agenda, mídia vinculada).
  - Nenhum dado financeiro, de cliente, pessoal, credencial ou token.
  - Um teste falha se o tipo do rascunho ganhar campos com esses nomes.
- **Ao entrar de novo:** a mesma aba volta à matéria e mostra **Recuperar / Descartar**.
  - Nunca recupera sozinho.
  - Se a matéria foi salva depois, avisa: "A matéria foi salva depois disso: confira antes de salvar de novo."
  - Salvar com sucesso apaga o rascunho.
- **Usuários (permissões):** não viram rascunho, por envolverem dados sensíveis. O encerramento apenas solta a proteção de saída, e
  a alteração pendente se perde, como já acontece hoje ao sair.
- **O mecanismo não é genérico de propósito.** Cada formulário que quiser usá-lo precisa de revisão própria. Financeiro e cadastros
  ficam de fora.

Arquivos:
- `src/lib/session/sessionDrafts.ts` (novo)
- `sessionTermination.ts`
- `ArticleForm.tsx`
- `UsersManager.tsx`
- `globals.css`

Teste: `test/session-drafts.test.ts` (4 casos).

## 3. Migrations: versão duplicada corrigida

**Problema:** `20261210100000` estava usada por duas branches, agendamento das redes (`social_scheduling_instagram_advance`) e
campainha (`bell_private_signals`).

**Conferência feita:** todas as migrations das branches comparadas com o registro oficial de produção (última aplicada:
`20261209100000`; `20261207100000`, do portal, ainda não aplicada). Há uma migration órfã: `20261206100000_instagram_channel_assisted_caption_footer`
existe só em `fix/perfil-mostrar-senha-20261202`, fora do registro e da consolidação. Nenhuma das novas versões colide com ela.

**Correção:** a campainha foi renumerada (o agendamento fica com `20261210100000`). O conteúdo não mudou, só a versão e as referências.
Teste da campainha: 14/14.

Versões reservadas:

| Versão | Migration | Branch |
|---|---|---|
| `20261210100000` | agendamento Instagram (inalterada) | `feat/agendamento-redes-20261205` |
| `20261211100000` | Pauta TV 24 h | `feat/login-sessoes-consumo-20261206` |
| `20261212100000` | campainha (renumerada) | `feat/campainha-eventos-20261204` |
| `20261213100000` | D5 retenção do pg_cron | `feat/d5-retencao-cron-20261206` (nova) |
| `20261214100000` | Agenda/Pauta TV por Broadcast | `feat/campainha-eventos-20261204` |

## 4. Pauta TV 24 h validada em banco descartável

Ambiente: PostgreSQL 18 local e descartável. Arquivo: `tests/security/tv-pauta-24h-assertions.sql`. Resultado: **22/22**.

Cobertura:
- desligada por padrão; só a administração liga;
- `active_until` = ativação + 24 h exatas; consultar ou atualizar a página não renova o prazo;
- expirada, a TV recebe só `{inactive:true}`, sem dados e sem cron;
- reativar concede novas 24 h; desligar a qualquer momento;
- módulo desabilitado recusa ligar; permissões e `security definer` preservados;
- **rollback** volta à expiração à meia-noite (idêntico a `20261201150000`), e a reaplicação volta às 24 h.

Produção: a Pauta TV está desligada (`active_until` nulo).

## 5. D5 — retenção do histórico do pg_cron (preparada, não aplicada)

Branch e worktree novos e isolados: `feat/d5-retencao-cron-20261206` (sobre `6c23c978`).
Migration: `20261213100000_cron_log_retention.sql`, com rollback.

- **Retenção:**
  - `succeeded` mantido **14 dias**;
  - todas as demais execuções (falhas, interrompidas, sem fim) mantidas **365 dias**.
- **Lotes controlados:**
  - padrão de 5.000 linhas × até 20 lotes = 100 mil por execução, do mais antigo para o mais novo;
  - o acúmulo atual (cerca de 185 mil linhas elegíveis) zera em cerca de 2 execuções;
  - depois disso, cerca de 5,8 mil linhas por dia.
- **Auditoria preservada:**
  - não toca em `audit_events` nem em outras auditorias, em `cron.job` ou em `net._http_response`;
  - cada execução real grava **1 registro** em `audit_events` (`entity_type 'cron_log_retention'`) com as contagens.
- **Travas:**
  - sucesso ≥ 7 dias, falhas ≥ 90 dias e falhas ≥ sucesso;
  - lote entre 100 e 20.000; até 200 lotes;
  - trava consultiva contra execução simultânea;
  - `security definer` com `search_path` vazio; anon e authenticated não executam.
- **Simulação:** `select public.cron_log_retention(p_dry_run := true);` só conta e não grava nada.
- **Job:** `cron-log-retention`, diário às 04:17 UTC (01:17 em Brasília), criado **desativado**. A ativação é uma decisão separada.
- **Produção conferida (leitura):** colunas de `cron.job_run_details` iguais ao espelho do teste; pg_cron 1.6.4; status existentes:
  `failed` e `succeeded`; nenhum gatilho em `audit_events`.
- **Teste:** `tests/security/cron-log-retention-assertions.sql`, **24/24**. Cobre simulação, retenções, limite de lotes, ordem, auditoria,
  travas, permissões, job desativado e não duplicado, e o rollback (que remove job e função e preserva a auditoria).

Limite conhecido: linhas apagadas não voltam com o rollback (é histórico técnico).

## 6. Agenda e Pauta TV por Broadcast (frente isolada, desligada por padrão)

Branch: `feat/campainha-eventos-20261204`, a mesma frente experimental da campainha, separada do login.
Migration: `20261214100000_agenda_tv_broadcast_signals.sql`, com rollback.

**Servidor:**

- **Aviso:** cada **transação** que altera as 8 tabelas da Agenda/Pauta grava **1** aviso mínimo no tópico privado `staff-agenda`, com
  `{v, t: tabela, at}` e sem conteúdo.
  - Lote de 30 linhas = 1 aviso; 3 tabelas na mesma gravação = 1 aviso.
  - Instrução sem linhas (UPDATE/DELETE vazio) não avisa.
- **Autorização:** a mesma regra de leitura da Agenda/Pauta (`is_active_staff()`, que é o que `has_staff_module_access('agenda'|'pauta', false)` usa).
  - Não há política de envio: cliente não grava avisos, não chama a função interna e não lê o controle.
  - Perfil desativado perde o canal na próxima verificação.
- **Desligamento emergencial próprio, sem deploy:** `agenda_signal_control`, independente da campainha.
  - Ao desligar, um aviso `control` manda os navegadores voltarem já ao modo atual.
  - Quem perdeu esse aviso recebe o desligamento no próximo acontecimento (no máximo 1 por minuto).
  - Quem tentar entrar no canal é recusado.
- **Falha do Realtime não derruba a gravação.**
- **Teste em banco descartável:** `tests/campainha/c-04-agenda-tv.sql`, **28/28**. Inclui convivência com a campainha, as 8 tabelas,
  autorização, desligamento, falha do Realtime, rollback e reaplicação idempotente.

**Cliente:** `src/lib/notifications/agendaSignals.ts`, um ponto único usado pela Agenda e pela Pauta TV com sessão da equipe.

- **Ativação** pela variável `NEXT_PUBLIC_AGENDA_SIGNAL_MODE`, separada da campainha:
  - ausente → todos no modo atual, com o mesmo canal e as mesmas tabelas de antes;
  - `pilot` → só navegadores com a opção local `ir:agenda-signal-mode=broadcast`;
  - `broadcast` → todos.
- **Volta automática ao modo atual**, no mesmo componente e sem recarregar a página:
  - 3 recusas seguidas → 30 minutos no modo atual;
  - aviso de desligamento → 6 horas no modo atual.
  - Ao voltar, o componente reconcilia como numa reconexão.
- **Comportamento preservado:** recarga sob RLS, limite de 1 por minuto da Agenda, formulário aberto não é recarregado, pausa após
  10 minutos de aba oculta, consulta de 60 s da TV.
- **TV pareada** (dispositivo, sem login): não muda e continua com a consulta de 15 s.
- **Testes:**
  - `test/agenda-tv-broadcast.test.ts` (7 casos) mais os 4 arquivos que já cobriam Agenda/TV/realtime/campainha: **35/35**;
  - `tsc` sem erros.

## 7. Encerramento geral das sessões: procedimento revisado (não executado)

Arquivo: `tests/release/encerramento-geral-sessoes-ir-controle.sql`.

**Isolamento** (conferido no código e por leitura em produção):

- Apaga somente `auth.sessions` de contas da equipe (`staff_memberships` + owner/admin/operator).
- Hoje existem **10 sessões, de 5 pessoas, todas da equipe**, e **0 sessões fora da equipe**.
- O app Android do IR Controle (`com.jornalir.controle`) é uma WebView de controle.altnix.com.br e entra no mesmo encerramento.
- Não são afetados:
  - o app do portal (`com.jornalir`), sem login;
  - a TV pareada (cookie próprio);
  - signatários de contrato (token próprio);
  - Altnix Informativo e Platform (outros projetos Supabase);
  - dispositivos e preferências de notificação.
- O "Sair" normal já usa `scope: "local"`.

**O que a revogação não garante na hora:** o refresh token some na hora, mas o **JWT já emitido vale até o `exp`**. Uma aba antiga
mantém as assinaturas até:
- o SDK tentar renovar e receber recusa; o AuthGate antigo então leva ao login; ou
- o Realtime encerrar o canal ao vencer o JWT.

Uma aba congelada pode demorar até cair por falta de heartbeat.

**Verificação acrescentada:**

- `realtime.subscription` por `claims`, separando equipe, outras contas e anon, com o **prazo máximo do JWT** de cada grupo.
- **Critério de sucesso:**
  - sessões antigas da equipe = 0 logo após a execução;
  - assinaturas criadas antes da execução = 0 depois desse prazo.
- As assinaturas novas são esperadas: enquanto o Broadcast estiver desligado, o painel usa `postgres_changes`.
- Não apagar linhas de `realtime.subscription` manualmente.
- Hoje há 0 assinaturas Realtime.

## 8. Integração do login com a consolidação

**Situação das branches:**

- `feat/login-sessoes-consumo-20261206` nasce de `integracao/consolidacao-20261206` em `6c23c978`, a ponta atual. Depois do commit
  entra por **fast-forward**, sem perder nada dos outros módulos.
- Sobreposição de arquivos com as outras frentes:
  - dispositivos (`11e0242f`) e agendamento (`195b5443`): **nenhuma**;
  - campainha: apenas `PautaTvBoard.tsx`. A fusão simulada (`git merge-file`, base idêntica em `f88e4a93` e `6c23c978`) deu **0 conflitos**.
  - `docs/STATUS-E-HANDOFF.md`: entradas novas no topo, resolvidas à mão se for preciso (só documentação).
- `git merge-tree` das 3 branches (estado commitado) sobre `6c23c978`: limpo.

**Testes desta etapa** (só os novos ajustes; os 128 já aprovados não foram repetidos):

| Teste | Resultado |
|---|---|
| Rascunhos + login | 13/13 |
| 7 arquivos existentes que tocam ArticleForm/UsersManager | 68/68 |
| usuarios-modal | 2/2 |
| `tsc` do worktree do login (depois da última edição) | 0 erros |
| SQL da TV 24 h | 22/22 |
| Campainha (renumeração) | 14/14 |
| SQL Agenda/TV | 28/28 |
| TS Agenda/TV + vizinhos | 35/35 |
| `tsc` da campainha | 0 erros |
| SQL D5 | 24/24 |

## 9. Sequência de publicação proposta (cada passo depende de autorização própria)

**A. Login (publicação principal):**

1. Commit no worktree do login (`feat/login-sessoes-consumo-20261206`).
2. Fast-forward de `integracao/consolidacao-20261206` para esse commit. Rodar os testes direcionados mais o build do IR Controle.
3. Migration `20261211100000` (Pauta TV 24 h) em produção, com conferência no registro oficial. Rollback pronto.
   - Aplicar **antes** do deploy: sem ela o painel novo diria "24 horas" e a TV ainda desligaria à meia-noite.
     O código não depende da migration para funcionar.
4. Deploy do IR Controle (projeto `jornalir-sistema`, com a guarda da conta Vercel conferida).
5. Validação funcional:
   - login com conta lembrada;
   - inatividade em 2 abas;
   - "Sair";
   - recuperação do rascunho;
   - Pauta TV liga com prazo de 24 h.
6. Opcional e separado: o encerramento geral das sessões (procedimento da seção 7), depois de avisar a equipe.

**B. Demais módulos, em decisões separadas e nesta ordem de versões:**

7. Agendamento das redes (`20261210100000`) e dispositivos (sem migration). Já estão prontos em branches locais.
8. D5 (`20261213100000`):
   - aplicar com o job desativado;
   - rodar a simulação;
   - decidir a ativação; acompanhar a primeira execução e o registro em `audit_events`.
9. Campainha (`20261212100000`) e Agenda/TV (`20261214100000`):
   - migrations, com os desligamentos emergenciais prontos;
   - deploy com as variáveis de modo **ausentes**: comportamento idêntico ao atual;
   - piloto só do proprietário (`pilot` + opção local);
   - medição do WAL antes e depois.

**Não misturar o passo 9 com o A.**

**Mantido:** sem unificar crons; sem DNS, CORS, R2 ou credenciais; `VERCEL_TOKEN` antigo preservado.
