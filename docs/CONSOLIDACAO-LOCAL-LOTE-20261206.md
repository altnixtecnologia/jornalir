# Consolidação local do lote — Jornal IR (06/12/2026)

Relatório para o proprietário e para a revisão do ChatGPT. **Somente desenvolvimento e integração local.**
- Não houve commit, push, deploy, migration em produção, mudança de configuração externa, exclusão de dados ou envio real.
- **A publicação não foi iniciada.**

## Resumo

| Item | Situação |
|---|---|
| Frente única | worktree `C:/JornalIR-worktrees/lote-local-20261206`, branch `integracao/lote-local-20261206` criada a partir da oficial `5964493a` (o que está em produção no IR Controle). Alterações **não commitadas** |
| Branches de origem | preservadas e intactas: dispositivos `11e0242f`, agendamento `195b5443`, D5 `62d2ee70`, campainha/Agenda `4eac25cd`, login `a2bab5c5` (já publicado) |
| Integração | diferença de cada branch desde a base comum, aplicada com `git apply --3way`. **Sem conflito.** O PautaTvBoard ficou com a guarda de inatividade (login) e a sincronização única da Agenda (Broadcast) |
| Correções do lote | (1) cabeçalho da navegação do portal; (2) cache dos PDFs do Jornal Online; (3) Broadcast **instalado desligado** |
| Testes | apenas os afetados, agrupados; **todos aprovados** (seção 3) |
| Preservados | branches, 30 worktrees, 3 stashes; login publicado, sessões de 15 min, rascunhos, Pauta TV 24 h |

## 1. O que já estava pronto e foi reaproveitado

| Frente | Reaproveitado sem mudança de código |
|---|---|
| Portal e cache inteligente | Revalidação por evento já publicada no IR Controle (`notifyPortalAfterResponse` em matérias: publicar, editar se publicada, despublicar, arquivar; destaques, mídias, editorias, localidades, patrocinadores, valores do Assine, edições). Rota `/api/revalidar` do portal com tags `pub:*`. Migration `20261207100000` para as programadas (testada 11/11). SW v3 sem guardar navegação/RSC. Estudo completo em `PRONTIDAO-PORTAL-20261206.md` |
| Agendamento das redes | Branch inteira: "Agora" padrão, programar data/hora **por rede**, editar/antecipar/cancelar no mesmo modal, proteção contra duplicidade (índice, chave, trava, `publishAttemptedAt`), respeito ao horário da matéria, sem leitura periódica nova. Migration `20261210100000`. Homologação do Facebook intocada |
| Dispositivos | Branch inteira: inventário, preferências/consentimento/som/vibração preservados com o aparelho desconectado, regularização **só por ação do usuário autorizado**, nenhuma exclusão automática. Sem migration |
| D5 | Branch inteira: 14 d sucesso / 365 d falha, lotes de 5.000 (máx. 20), auditoria, simulação (`p_dry_run`), job `cron-log-retention` **criado desativado**. Migration `20261213100000` |
| Broadcast | Campainha (sininho, solicitações de interesse, convites) e Agenda/Pauta TV: migrations `20261212100000` e `20261214100000`, chaves independentes, volta automática ao modo atual, isolamento por usuário, piloto só no navegador do proprietário |
| Diretrizes de consumo | Nova seção em `CLAUDE.md` e `AGENTS.md`: desenvolvimento local, publicação agrupada por projeto, reaproveitar testes, navegador/eventos primeiro, monitorar CPU/memória/invocações/transferência/Realtime/GitHub, conferir limites antes de publicar, nenhum custo novo sem autorização |

## 2. O que precisou de correção

1. **Navegação do portal (`/api/public/navegacao`).**
   - Antes: o cabeçalho dava ao CDN um prazo próprio, fora do alcance do evento.
   - Agora: `Cache-Control: public, max-age=60`, sem `s-maxage`. O CDN guarda só a cópia do ISR, que o evento `section`/`offer` apaga na hora; o navegador reaproveita a resposta por 60 s.
2. **PDF retirado do Jornal Online.**
   - Antes: `max-age=3600` público; um PDF retirado podia continuar servido por cópias intermediárias.
   - Agora:
     - PDF: `private, max-age=300, must-revalidate`;
     - capa: `public, max-age=3600, must-revalidate`.
   - Edição retirada (`active=false`), mesmo com `If-None-Match`: **404 `no-store` sem nenhuma chamada ao R2**.
   - Nenhum arquivo histórico do R2 é apagado. O 304 continua valendo para edições ativas, então a economia é preservada.
3. **Broadcast nascia LIGADO (achado da revisão).**
   - Problema: as tabelas `bell_signal_control` e `agenda_signal_control` eram criadas com `enabled=true`. Só aplicar a migration já faria os gatilhos gravarem avisos em `realtime.messages` (escrita no WAL sem nenhum ouvinte).
   - Agora as duas nascem com `enabled=false, updated_at='epoch'`:
     - aplicar não envia nada e a entrada nos canais é recusada;
     - o reaviso de desligamento só ocorre nas 6 h seguintes a um desligamento real;
     - reaplicar preserva o estado (`on conflict do nothing`).
   - Ligar passa a exigir `update ... set enabled = true`, uma decisão separada e reversível sem deploy. O plano do piloto foi atualizado (`PILOTO-CAMPAINHA-PLANO-20261205.md`).

## 3. Resultados dos testes (somente os afetados)

| Conjunto | Resultado |
|---|---|
| Testes TS agrupados do lote (Agenda/TV Broadcast, campainha, dispositivos, notificações D1–D6, permissões e agendamento das redes, login/sessões, rascunhos, ativação da TV, navegação da Agenda, revalidação do portal) | 75/75 |
| Campainha + Agenda/TV TS, após a mudança "nasce desligada" | 21/21 |
| Portal: cache e proxy do Jornal Online | 33/33 |
| SQL campainha (`c-01` + migration + `c-02`), banco descartável PG18, com o cenário "instalada desligada" | 38/38 |
| SQL Agenda/TV (`c-04`), incluindo A0 "instaladas desligadas" e reinstalação desligada após rollback | 32/32 |
| SQL D5 (retenção, lotes, auditoria, simulação, job desativado) | 24/24 |
| `tsc` sistema e site | 0 erros / 0 erros |
| `next build` do sistema (variáveis públicas fictícias) | OK |

**Não repetidos** (código inalterado desde a aprovação): login/senha 17/17, TV 24 h 22/22, `social-scheduling-assertions.sql`.

## 4. Migrations necessárias e ordem

`20261211100000` já está aplicada (etapa A). Cada uma em transação única com o registro em `schema_migrations`.

| Ordem | Migration | Efeito ao aplicar | Rollback |
|---|---|---|---|
| 1 | `20261210100000_social_scheduling_instagram_advance` | RPC do Instagram aceita programação. A chamada antiga, de 5 argumentos, continua válida. Nada é publicado | `supabase/rollback/20261210100000_…` |
| 2 | `20261212100000_bell_private_signals` | gatilhos instalados, **desligados** | `supabase/rollback/20261212100000_…` |
| 3 | `20261213100000_cron_log_retention` | função + job **desativado**; nada é apagado | `supabase/rollback/20261213100000_…` |
| 4 | `20261214100000_agenda_tv_broadcast_signals` (depois da 2) | gatilhos instalados, **desligados** | `supabase/rollback/20261214100000_…` |
| opcional | `20261207100000_portal_revalidate_on_article_status` | só tem efeito com o Vault configurado (programadas aparecem na hora) | `drop trigger` + `drop function` |

## 5. Funcionalidades que continuam desligadas após a publicação

- **Campainha e Agenda/TV por Broadcast:**
  - chaves do banco desligadas;
  - `NEXT_PUBLIC_BELL_SIGNAL_MODE` e `NEXT_PUBLIC_AGENDA_SIGNAL_MODE` ausentes, então vale o comportamento atual;
  - piloto: `pilot` + chave no `localStorage` só do proprietário, mais `update ... enabled = true`.
- **D5:** job `cron-log-retention` inativo. Ativar exige uma simulação (`p_dry_run`) e autorização.
- **Facebook programado:** `facebook_enabled=false` e o job `social-publications-worker` inativo, porque a homologação foi preservada. O Instagram programado funciona quando a migration 1 e o deploy estiverem no ar, mas só com um pedido feito na tela.
- **Revalidação imediata do portal:** fica inerte até existir `PORTAL_REVALIDATE_SECRET` no portal, e `PORTAL_REVALIDATE_SECRET`/`PORTAL_REVALIDATE_URL` no IR Controle (configuração externa, não feita nesta etapa). Sem elas, o portal funciona pela expiração (60 s editorial).
- **Desconexão geral das sessões antigas:** não executada.

## 6. Limitações reais e pendências

**Portal, depois de tudo publicado e configurado:**
- cache de rotas do navegador de 30 s numa aba já aberta (mínimo do Next);
- menu de navegação exibido do `localStorage` antes da atualização em segundo plano;
- trechos de PDF já baixados ficam no navegador até 5 min;
- capas até 1 h;
- conteúdo já na tela ou aberto offline continua visível até recarregar;
- fim automático de destaque em até 60 s (não há evento).

O SW não guarda páginas nem RSC, e as imagens do R2 não passam por ele. **Retirada pela URL direta:** imediata após o evento (a página ISR é apagada e a próxima leitura dá 404).

**Pendências:**
- **Programadas na hora exata:** dependem de Vault + migration `20261207100000`. Sem elas, até 60 s.
- **Homologação autenticada H1–H14** do IR Controle (etapa A): pelo proprietário.
- **Testes físicos:** Android/iPhone de dispositivos, portal no celular e Pauta TV com sessão real.
- **Reaplicar a D5 recria o job desativado:** se já estiver ativado, é preciso reativá-lo (é o lado seguro).

A relação única está em `PENDENCIAS-UNICAS.md`.

## 7. Publicação agrupada proposta (não iniciada)

**Antes de tudo:** conferir os limites do plano (Supabase: CPU, memória, Realtime; Vercel: invocações, transferência, builds; GitHub). Depois, um commit do lote e um push fast-forward na branch oficial.

| Passo | Projeto | Ação | Rollback |
|---|---|---|---|
| 1 | Supabase | migrations 1→4 (seção 4), cada uma conferida no catálogo | scripts de rollback; para o Broadcast basta manter desligado |
| 2 | Vercel `jornalir` | `PORTAL_REVALIDATE_SECRET` (autorização de configuração); **um** build/deploy, validação com o bypass existente, promoção | `vercel promote dpl_9FqS98j4yNQgSCogyg2HFwDVMY7J` |
| 3 | Vercel `jornalir-sistema` | `PORTAL_REVALIDATE_SECRET` + `PORTAL_REVALIDATE_URL`; **um** build/deploy (sem as variáveis do Broadcast), validação, promoção | `vercel promote dpl_3B3Lx4fUAiXFJYgi3mhX4qU2iL1f` |
| 4 (opcional) | Supabase | Vault + `20261207100000` | `drop trigger` + `drop function` |
| depois, cada um com decisão própria | — | piloto da campainha / Agenda (`enabled=true` + variável); ativação da D5; Facebook em produção; desconexão geral | `enabled=false` (imediato, sem deploy) / `active := false` |

São **2 deploys** no total (um por projeto) e nenhum deploy por mudança isolada.

## 8. Impacto esperado no consumo

| Fonte | Antes (medido) | Depois (esperado) |
|---|---|---|
| Leitura do WAL pelo Realtime (`postgres_changes`) | 55,5 s/h de banco, **86%** na leitura do WAL, mantida por uma única aba do painel (medição B) | igual até ligar o piloto; com o Broadcast ligado, ≈ 117 leituras/min → **≈ 0** com o painel aberto. Instalar desligado não acrescenta escrita |
| Página inicial do portal | 16 consultas por acesso | **0** na maioria dos acessos (ISR + tags); só o evento refaz |
| Navegação | CDN com prazo próprio | só a cópia do ISR, apagada por evento; navegador 60 s |
| PDFs do Jornal Online | `max-age=3600` público | 5 min privado + 304 para ativas (sem baixar de novo); retiradas sem chamada ao R2 |
| Agendamento das redes | — | programar não chama a Vercel; vigia SQL só enquanto houver pedido do Instagram ativo; nenhuma leitura periódica nova na tela |
| `cron.job_run_details` | cresce sem limite | com a D5 ativada: só 14 d de sucessos (lotes limitados, 1×/dia às 04:17) |

A comparação usa os mesmos scripts de leitura (`snap-portal.sql`, `piloto-metricas.sql`) e os painéis, sem infraestrutura nova.
