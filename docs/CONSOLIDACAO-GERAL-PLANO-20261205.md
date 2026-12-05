# Consolidação geral — plano de integração, pendências e testes físicos (05/12/2026)

Somente planejamento. Nenhum merge, push, deploy, migration ou alteração em produção foi executado. A medição da
etapa B não foi tocada (janela até 06/12 03:37 UTC). Conflitos foram verificados por simulação em memória
(`git merge-tree --write-tree`), que não altera branches, worktrees nem índice (cria apenas objetos sem referência).

Linha publicada: `origin/solicitacoes-financeiro-contratos-irc-20261031` = **`f88e4a93`** (IR Controle em produção:
`dpl_G7E2vbreJfe3ki4zgt25e3HeR6Mf`, commit de código `356618c8`).

## 1. Módulos → branches

| Trabalho | Branch / commits | Base | À frente / atrás de f88e4a93 |
|---|---|---|---|
| Cache inteligente + armazenamento local (portal, módulo 1) | `feat/portal-cache-inteligente-20261203`: `278d4645`, `66145a0a` | `a69bfe93` | contido no Jornal Online ↓ |
| Otimização das galerias + publicidades no navegador (portal, módulo 2: galeria em lotes, capa prioritária, publicidade pausada em aba oculta) | mesma branch: `3f7cf14c` | `a69bfe93` | contido no Jornal Online ↓ |
| Jornal Online (P1 lista em cache, P3 ETag/304) | `feat/jornal-online-pdf-20261204`: `b3daacdf`, `b984ee86` + merge `292864cd` dos módulos 1/2 | `a69bfe93` | 6 / 6 |
| Conversão de imagens no navegador (+ media-proxy com sessão, apelidos R2) | `feat/imagens-navegador-20261204`: `9cdeb324`, `3c1f4644` | `a69bfe93` | 2 / 6 |
| Importação das matérias (legado) | `feat/sync-materias-20261204`: `b194f460`, `8d667b75` | `a69bfe93` | 2 / 6 |
| Preferências de notificações + teste direto | `feat/preferencias-notificacao-inicial-20261205`: `e66f62dc`, `20be1451`, `c337e305` | `f88e4a93` | 3 / 0 |
| Proteções da Vercel + dependências locais | `docs/vercel-vinculos-locais-20261205`: `bcb10d83`, `029fe29f` | `f88e4a93` | 2 / 0 |
| Documentação/diretrizes (este plano) | `docs/consolidacao-geral-20261205` (sobre `029fe29f`) | `029fe29f` | — |

Hipótese registrada: "publicidades processadas no navegador" = módulo 2 do portal (`3f7cf14c`: `GlobalAdRotation`,
`PaidAdsColumn`, `siteAdsService`). Não há outro commit ou alteração local sobre publicidade (worktrees limpas).

**Já integrados — não duplicar:** D1/D2/D3/D6 (`356618c8`, = `feat/otimizacoes-d1-d6-20261204`), P0 do push
(`db091be3`/`5c9fb2fc`, = `fix/push-cron-condicao-20261204`), permissões das redes (`d8b16254`/`311f3d74`).
**Não integrar:** `docs/desperdicios-supabase-vercel-20261204` (`19e32f20`; conteúdo superado pelo `356618c8`,
diretriz anterior), `feat/campainha-eventos-20261204` (experimental, isolada até o fim do piloto) e a branch
`feat/portal-cache-inteligente-20261203` **separadamente** (já vem dentro do Jornal Online).

## 2. Sobreposição e conflitos (simulação sequencial sobre f88e4a93)

Ordem simulada: Jornal Online → Imagens → Importação → Preferências → Vercel/docs.

- **Código: nenhum conflito.** Único arquivo de código tocado por dois módulos: `apps/sistema/src/providers/r2/mediaStorage.r2.ts`
  (Jornal Online: `CacheControl` imutável; Imagens: `autoOrient`/EXIF). Mesclagem automática; conferir as duas mudanças
  no resultado.
- **D6 publicado × portal (módulos 1/2):** sem arquivo em comum.
- **Documentação:**
  - `docs/STATUS-E-HANDOFF.md` conflita em todos os passos (cada branch insere entradas no topo). Resolver mantendo todas
    as entradas, mais recentes no topo.
  - `CLAUDE.md`/`AGENTS.md` conflitam só no passo do Jornal Online: as seções "otimização consciente" e "contexto
    definitivo do portal" e a seção publicada "campainha, navegador e controle de consumo" são complementares. Manter as
    três.

## 3. Dependências antes de publicar

| Módulo | Banco | Configuração | Alvo de deploy |
|---|---|---|---|
| Portal (módulos 1/2) e Jornal Online | migration **`20261207100000_portal_revalidate_on_article_status.sql` (não aplicada)**; sem ela, programadas atualizam em até 60 s | `PORTAL_REVALIDATE_SECRET` no portal (`jornalir`) e no sistema; `PORTAL_REVALIDATE_URL` no sistema e no importador | portal `jornalir` + IR Controle |
| Revalidação no IR Controle (parte `apps/sistema` do Jornal Online) | — | sem as variáveis, `notifyPortalAfterResponse` não faz nada (seguro publicar antes do portal) | IR Controle |
| Imagens no navegador | — | opcional `R2_PUBLIC_BASE_URL_ALIASES` | IR Controle |
| Importação | — | `PORTAL_REVALIDATE_*` para o aviso ao portal | scripts locais (sem deploy) |
| Preferências + teste | — (usa a tabela existente `native_push_rate_limits`) | VAPID existente | IR Controle |
| Vercel/docs | — | — | nenhum (ferramentas locais) |

**Corrigir na integração:** `docs/PORTAL-CACHE-MODULO1.md` (seção 13) diz "`altnix-informativo` (portal):
`PORTAL_REVALIDATE_SECRET`". O portal do Jornal IR é o projeto **`jornalir`** (`prj_wtPXmg99fnQXUeu49HsPaBZZiKHV`).
`altnix-informativo` é outro produto. Configurar no projeto errado não teria efeito no portal e poluiria outro
produto.

`/api/media-proxy` passar a exigir sessão (Imagens) é seguro: só o editor interno o usa (`ArticleImageEditorModal`,
`ArticleMediaPicker`).

## 4. Sequência recomendada

1. **Fechar a etapa B** (06/12 03:37 UTC): leitura final única e relatório. Só depois pedir a próxima publicação.
2. **Teste real da P0** quando o proprietário confirmar que salvou as preferências no sistema publicado.
3. **Integração local** (autorização de merge local) em worktree nova `integracao/consolidacao-20261206` a partir de
   `f88e4a93`, com junções de dependências (sem instalar):
   1. merge `feat/jornal-online-pdf-20261204` (traz módulos 1/2): resolver CLAUDE/AGENTS/STATUS e corrigir o projeto do
      portal na doc;
   2. merge `feat/imagens-navegador-20261204`: conferir `mediaStorage.r2.ts`;
   3. merge `feat/sync-materias-20261204`;
   4. merge `feat/preferencias-notificacao-inicial-20261205`;
   5. merge `docs/consolidacao-geral-20261205` (traz Vercel/docs).

   Depois: testes direcionados (lista abaixo), um `tsc` por app e um único build por app.
4. **Publicação do IR Controle** (decisão separada, sem migration): imagens no navegador, preferências e teste,
   revalidação inerte.
   - Guarda da Vercel antes (`vercel-guarda-conta.ps1`; renovar a sessão do CLI no contêiner).
   - Rollback: `vercel promote dpl_G7E2vbreJfe3ki4zgt25e3HeR6Mf`.
   - Testes físicos de notificações e imagens.
5. **Publicação do portal** (decisão separada): aplicar a migration `20261207100000`, configurar as variáveis nos
   projetos certos e publicar `jornalir` (inclui D6 já presente na linha). Testes físicos do portal e do Jornal Online.
6. **Importador:** dry-run, depois `--commit` autorizado. Completar as 2 galerias antigas só com autorização (altera
   matérias existentes).
7. **Campainha:** F2/C somente após o piloto e com autorização específica; até lá continua isolada.
8. **Higiene (com aprovação):** retirar a variável de usuário `VERCEL_TOKEN` e/ou revogar o token antigo, depois de
   confirmar as dependências (seção 7). Desfazer junções antes de remover worktrees.

Testes direcionados por módulo (sem suíte completa):
- portal: `apps/site/test/{public-cache-module1,public-images-ads-module2,jornal-online-p1-p3,edition-asset-proxy,edition-public-release}.test.ts`;
- sistema: `portal-revalidation`, `browser-image-prepare`, `r2-public-bases`, `notification-preferences-initial`,
  `push-worker-condition-p0`, `realtime-notifications-d1-d6`, e `edition-pdf-proxy` (uma das 24, ver seção 6);
- SQL: `tests/security/portal-revalidate-trigger.sql` em banco descartável;
- scripts: `scripts/legacy-audit/lib/*.test.mjs`.

## 5. Funcionalidades ainda não publicadas e testes físicos necessários

| Funcionalidade | Situação | Testes físicos |
|---|---|---|
| Portal: cache inteligente, invalidação por evento, armazenamento local, SW | branch, migration pendente | celular Android e iPhone: publicar/editar/despublicar e ver o portal atualizar; agendada; app instalado atualizando o SW; uso sem rede |
| Portal: galeria em lotes, capa prioritária, publicidade pausada em aba oculta | branch | celular: "Mostrar mais fotos", leitura até o fim; anúncios param em aba oculta e voltam |
| Jornal Online: lista em cache, ETag/304 no PDF/capa | branch | abrir edição/PDF no celular e no computador; segunda abertura usando 304 |
| D6 do portal (feed só com aba visível) | na linha publicada, portal não publicado | junto com a publicação do portal |
| Imagens no navegador (WebP, redimensionamento, EXIF) + media-proxy com sessão | branch | envio real de fotos da câmera Android e iPhone (orientação, tamanho, lote de 12, memória); recorte no editor |
| Importação de matérias (galeria completa, divergências, aviso ao portal) | branch (scripts) | execução real contra o site legado (dry-run antes) |
| Preferências com consentimento explícito | branch | Android Chrome e iPhone (PWA instalado): ativar, conferir sugestão, confirmar; linha existente intacta |
| Teste direto do dispositivo | branch | receber no aparelho certo, som/vibração, segundo clique < 2 min → limite; outro aparelho da mesma pessoa não recebe |
| P0 real (um evento) | autorizado, aguardando preferências | recebimento, som e vibração confirmados pelo proprietário |
| D1/D2/D3 (publicados) | em medição | várias abas, aba oculta > 10 min e volta; TV a 15 s no aparelho da TV |
| Proteções Vercel | locais | caminho "OK" da guarda após renovar a sessão do CLI (não físico) |
| Campainha (sininho/convites por Broadcast) | experimental, migration não aplicada | piloto planejado (`docs/PILOTO-CAMPAINHA-PLANO-20261205.md`, branch experimental) |

## 6. As 24 falhas preexistentes da suíte (registro de 04/12, iguais na linha limpa)

Classificação por módulo e relevância a partir do registro (`docs/FALHAS-PREEXISTENTES-SUITE-20261204.md`, branch
experimental). **Causa não investigada; nenhuma correção iniciada; suíte não reexecutada.**

| Módulo | Testes | Qtde | Relevância |
|---|---|---|---|
| Jornal Online / edições | `edition-pdf-proxy` | 1 | **Alta para esta consolidação**: mesmo domínio do Jornal Online; rodar isoladamente na integração para saber se o P3 muda o resultado |
| Financeiro / Asaas | 2 casos do provedor Asaas (cartão pela fatura hospedada; recuperação de PIX), `financeiro-notificacoes-20261202`, `financial-overview-sao-paulo-date` | 4 | **Alta** (cobrança real em produção); fora desta consolidação |
| NFS-e | `danfse-pdf`, `nfse-danfse-release-gate`, `nfse-entrega-consolidacao`, `nfse-resend-simulated`, `nfse-resend-webhook` | 5 | **Alta** (fiscal). O checkout principal tem trabalho NFS-e em andamento, não commitado, nesses mesmos arquivos; tratar no módulo NFS-e |
| Contratos / assinatura / PDF | `client-completion-tokens`, `commercial-contract-templates-v2`, `-v3`, `company-signature-pdf`, `company-signing`, `composition-document`, `contract-composition-security`, `contract-document-style`, `external-signature-placement`, `external-signed-pdf-smoke`, `google-signature-proof` | 11 | Média (documentos jurídicos; modelos v3 ainda sem aprovação jurídica); fora desta consolidação |
| Etapa 2 (pendências gerais) | `etapa2-pendencias` | 1 | Média/baixa; conferir o que verifica antes de classificar |
| Usuários (UI) | `usuarios-modal-cadastro-compacto` | 1 | Baixa |
| Captura visual de matérias | `visual-capture-draft` | 1 | Baixa (módulo `feature/captura-visual-materias-20261107` não integrado) |

Total: 1 + 4 + 5 + 11 + 1 + 1 + 1 = 24.

## 7. `VERCEL_TOKEN` antigo — quem ainda depende (busca local)

- **Origem:** `docs/HANDOFF-CODEX.md:124` (Jornal IR) registra que o token foi configurado como variável de usuário
  persistente para o "Vercel Preview" da época (conta antiga).
- **Nenhum script, workflow ou configuração usa `VERCEL_TOKEN`:**
  - nos dois repositórios (Jornal IR e Altnix Informativo, sem `node_modules`/`.next`);
  - nos workflows de `.github/workflows` dos dois;
  - nas tarefas agendadas do Windows.

  Só há menções em documentos/relatórios (HANDOFF-CODEX, RELATORIO-VERCEL-SYNC/RELATORIO-AUDITORIA-CREDENCIAIS de
  25/11, PLATFORM-ARCHITECTURE).
- **Sessões oficiais existentes que não dependem dele:**
  - `%APPDATA%\com.vercel.cli` (procedimento do contêiner);
  - `%USERPROFILE%\.vercel-suportealtnix` (login separado de 25/11, conta oficial).
- **Não verificado:** as demais pastas em `OneDrive\Altnix\Projetos` (cópias do Altnix Informativo, TVBOX, MagiaTV,
  bot-clientes etc.). A leitura em massa nessa pasta do OneDrive (arquivos sob demanda) foi interrompida para não
  baixar/varrer tudo. Conferir uma a uma, se necessário, antes de retirar o token.
- **Conclusão provisória:** nenhuma dependência ativa encontrada nos projetos do Jornal IR e do Altnix Informativo. O
  token só representa risco, por desviar o CLI para a conta antiga. Mantido (sem remoção/revogação nesta etapa); a
  guarda `vercel-guarda-conta.ps1` continua obrigatória.
