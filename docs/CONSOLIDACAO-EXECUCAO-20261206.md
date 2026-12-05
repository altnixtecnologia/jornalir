# Consolidação local executada — resultados e sequência de publicação (05–06/12/2026)

Branch local **`integracao/consolidacao-20261206`** (worktree `C:\JornalIR-worktrees\consolidacao-20261206`), a partir
da linha publicada **`f88e4a93`** (conferida antes de começar). **Não enviada ao GitHub.** Sem deploy, sem migration,
sem importação real, sem DNS/R2, sem credenciais. Checkout principal (NFS-e não commitada), outras branches,
worktrees, stashes e dependências compartilhadas intactos. Campainha fora (isolada).

## 1. Integração (nesta ordem)

| # | Módulo | Commit de merge | Conflitos |
|---|---|---|---|
| 1 | Jornal Online + portal módulos 1/2 (cache inteligente, armazenamento local, galerias, publicidades) | `f9fa7b29` | CLAUDE/AGENTS (3 diretrizes mantidas), STATUS |
| — | correção: revalidação no projeto `jornalir`, não `altnix-informativo` (`docs/PORTAL-CACHE-MODULO1.md`) | `b0e9aa87` | — |
| 2 | Conversão de imagens no navegador | `23863bd5` | STATUS; `mediaStorage.r2.ts` mesclado sozinho e revisado |
| — | `IMMUTABLE_CACHE_CONTROL` depois dos imports (sem mudança de comportamento) | `cbe75524` | — |
| 3 | Importador de matérias (scripts) | `a094555b` | STATUS |
| 4 | Preferências de notificações + teste direto | `fad6b6ee` | — |
| 5+6 | Proteções da Vercel, dependências, plano (`docs/consolidacao-geral-20261205`, que contém `docs/vercel-vinculos-locais-20261205`) | `b48ce851` | STATUS |
| — | exceções justificadas registradas nas diretrizes | `959c2597` | — |

**Não reintegrados:**
- a branch isolada do cache (contida no Jornal Online, sem merge próprio);
- D1/D2/D3/D6, P0 e permissões das redes (já na base);
- relatório `docs/desperdicios-*`;
- campainha (nenhum arquivo `bell_signal`/campainha na branch).

**Conferências:**
- STATUS com as 66 entradas da união das branches, nenhuma perdida, em ordem decrescente; sem marcas de conflito.
- CLAUDE.md/AGENTS.md cobrem:
  - otimização consciente;
  - navegador primeiro;
  - eventos/campainha;
  - exceções justificadas (adicionadas);
  - controle de consumo;
  - segurança das publicações (invariante Vercel e guarda);
  - dependências compartilhadas.

**Revisão de `mediaStorage.r2.ts`:**
- as duas mudanças coexistem sem interferência: `autoOrient` no plano B do servidor, com dimensões já orientadas, e
  `Cache-Control: public, max-age=31536000, immutable`;
- o cabeçalho imutável só se aplica a chaves sempre novas (`<uuid>/arquivo` e `site-ads/<uuid>/arquivo`), então uma URL
  nunca muda de conteúdo;
- os demais gravadores do R2 (edições, Instagram, NFS-e) não foram afetados.

## 2. Testes direcionados (sequenciais)

| Conjunto | Resultado |
|---|---|
| sistema: portal-revalidation, browser-image-prepare, r2-public-bases, notification-preferences-initial, push-worker-condition-p0, realtime-notifications-d1-d6, agenda-invitation-push | **48/48** |
| sistema: edition-pdf-proxy (falha preexistente investigada) | 15/15 com `--conditions=react-server` |
| portal: public-cache-module1, public-images-ads-module2, jornal-online-p1-p3, edition-asset-proxy, edition-public-release | **46/46** (com `NODE_OPTIONS=--conditions=react-server`, convenção documentada do módulo) |
| importador: `scripts/legacy-audit/lib/*.test.mjs` | **43/43** |
| `tsc --noEmit` | sistema 0 erros; portal 0 erros |
| `next build` (Next 15.5.29 de cada app) | sistema **OK**; portal **OK** |

Builds locais, sem a Vercel:
- **sistema** sem nenhuma variável do portal e com valores públicos fictícios do Supabase (só para o pré-render);
- **portal** contra o PostgREST simulado do repositório (`apps/site/test/cache/mock-postgrest.mjs`): 19 consultas no
  build. Isso é esperado: o módulo 1 trocou a home de `force-dynamic` para `revalidate = 60`, então o build da
  publicação faz essas leituras uma vez.

## 3. As 24 falhas preexistentes — causa identificada (nenhum código alterado)

Rodadas uma a uma, sem e com `NODE_OPTIONS=--conditions=react-server`:

- **23 de 24 são incompatibilidade do ambiente de teste**, não defeito funcional. Os arquivos importam módulos com
  `import "server-only"`, que lança erro no Node puro fora da condição `react-server`. Com a condição, todos passam:
  - Contratos/assinatura/PDF: 11 arquivos;
  - Financeiro/Asaas: os 2 casos do `credit-card-payment` (22/22), `financeiro-notificacoes-20261202`,
    `financial-overview-sao-paulo-date`;
  - NFS-e: 5 arquivos;
  - `etapa2-pendencias`, `visual-capture-draft`;
  - `edition-pdf-proxy`.
- **1 de 24 (`usuarios-modal-cadastro-compacto`)** lê `apps/sistema/src/...` relativo à pasta atual: passa (2/2) quando
  executado da raiz do repositório. Também é ambiente, não defeito.
- **Não corrigido** (Financeiro, Asaas, NFS-e e Contratos fora desta etapa). Recomendação futura, com decisão
  própria:
  - rodar a suíte com `NODE_OPTIONS=--conditions=react-server` a partir da raiz, ou ajustar o script `test` de
    `apps/sistema`;
  - conferir antes se algum teste de componente cliente depende da condição padrão.

## 4. Compatibilidade com o banco publicado (1 consulta somente leitura, 06/12)

- Objetos usados pelo código integrado existem: `native_push_rate_limits` (PK `client_hash, window_start`; grants de
  `service_role`), `notification_preferences`, `notification_devices`, views públicas do portal
  (`public_articles`, `public_article_media`, `public_article_placements`, `public_site_ad_slots`,
  `public_site_ad_media`, `public_editorial_sections`, `public_localities`, `site_offer_settings`).
- Migrations do repositório ausentes no ledger:
  - `20261207100000` (portal; gatilho ausente, como esperado);
  - 7 de NFS-e (`20261122340400`…`341000`), já pendentes na linha publicada e não relacionadas à consolidação.
- **IR Controle sem a migration e sem variáveis do portal:**
  - `portalRevalidateConfigFromEnv` devolve `null` sem URL e segredo de 32+ caracteres;
  - os 31 pontos de chamada viram nada (testado em `portal-revalidation`);
  - o build passou sem as variáveis.
  - Sem migration nova para preferências/teste.

## 5. Pronto para publicação × depende de validação

**Pronto tecnicamente (testes, tsc e build locais OK), aguardando decisão de publicação:**
- IR Controle:
  - preferências com consentimento explícito e teste direto;
  - conversão de imagens no navegador e media-proxy com sessão;
  - revalidação do portal (inerte até configurar);
  - documentação/diretrizes.
- Portal: cache inteligente, galerias, publicidades e Jornal Online (código e build OK).

**Depende de validação/ação antes ou logo após publicar:**
- testes físicos (celular Android e iPhone): envio de fotos (orientação, tamanho, lote), preferências, teste do
  dispositivo e limite, P0 real; portal no celular (atualização após publicar, app instalado/SW, galerias, anúncios em
  aba oculta, PDF/304);
- portal: migration `20261207100000`, Vault (`portal_revalidate_url/secret`) para programadas e variáveis
  `PORTAL_REVALIDATE_*` nos projetos corretos;
- importador: só dry-run até autorização de importação real;
- guarda da Vercel: caminho "OK" após renovar a sessão do CLI.

## 6. Sequência de publicação (cada etapa com autorização própria)

### A. IR Controle (`jornalir-sistema`, `prj_feFmo15MHIg709l6QFW27LLnJhpU`, controle.altnix.com.br) — sem migration

1. Push da branch de integração e fast-forward/merge autorizado na linha de produção. Sem force push.
2. `Remove-Item Env:VERCEL_TOKEN`. Renovar a sessão do CLI no contêiner e copiar o `auth.json` de volta.
   `pwsh scripts/vercel-guarda-conta.ps1 -ProjectId prj_feFmo15MHIg709l6QFW27LLnJhpU` deve terminar em OK.
3. Build no contêiner (`git archive` do commit), `vercel deploy --prebuilt --prod --skip-domain --scope suportealtnix-5004`,
   smoke no URL do deployment, `vercel promote`.
4. Não configurar `PORTAL_REVALIDATE_*` ainda (revalidação fica inerte).
5. Rollback: `vercel promote dpl_G7E2vbreJfe3ki4zgt25e3HeR6Mf --scope suportealtnix-5004`. Nada a desfazer no banco
   (linhas de preferência são do próprio usuário; limites do teste vão para tabela existente).
6. Testes físicos de imagens e notificações; P0 real (já autorizado) quando o proprietário salvar as preferências.

### B. Portal (`jornalir`, `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV`) — depois de A estável

1. Gerar o segredo (48+ caracteres) e configurar:
   - `PORTAL_REVALIDATE_SECRET` em `jornalir` e em `jornalir-sistema`;
   - `PORTAL_REVALIDATE_URL=https://<portal>/api/revalidar` em `jornalir-sistema`;
   - no importador, quando usado.
2. Opcional para programadas: Vault `portal_revalidate_url` e `portal_revalidate_secret`, depois a migration
   `20261207100000`. Rollback: `drop trigger` e `drop function` (ver seção 9); sem ela, as programadas aparecem
   em até 60 s.
3. Redeploy do IR Controle só para ler as variáveis novas (ou na próxima publicação).
4. Guarda com `-ProjectId prj_wtPXmg99fnQXUeu49HsPaBZZiKHV`; build (≈19 leituras da home no build), deploy prebuilt,
   smoke, promote. Registrar antes o deployment atual do portal para rollback (`vercel promote <anterior>`).
5. Testes físicos do portal e do Jornal Online.

### C. Depois

- Importador: dry-run, depois `--commit` autorizado; completar as 2 galerias antigas só com autorização.
- Campainha F2/C: após o piloto, com autorização específica. D5: não.

## 7. Riscos

- Abas do portal/app instaladas com SW antigo atualizam no próximo carregamento (comportamento do módulo 1, testado
  só em navegador de desktop/emulação).
- Imagens: sem teste em aparelho físico nem no R2 oficial (só S3 descartável). Fotos HEIC/iPhone e memória em
  aparelhos modestos ainda não confirmadas.
- O build do portal passa a ler o banco (≈19 consultas) a cada publicação. Pequeno e documentado.
- STATUS longo resolvido por script (ordem por número); conferido sem perda, mas revisar visualmente na publicação.
- Dependências da worktree: junções diretas para `jornalir-integracao-20261127` (Next 15.5.29, React 19.1.10,
  `@pdf-lib/fontkit`) e, no importador, para o `Site-sistema`. O lockfile dessa pasta difere do de `f88e4a93`, mas as
  versões principais coincidem. O build de produção (contêiner) instala do lockfile da branch.
- Atenção operacional: usar o `next` de cada app (`apps/*/node_modules/.bin/next`, 15.5.29). O da raiz é 14.2.33 e gera
  erros falsos.

## 8. Configuração correta para executar os testes (registrada em 05/12, sem nova execução)

Executor: `tsx --test` (TypeScript) e `node --test` (importador). Os apps não têm script `test` no `package.json`.

| Conjunto | Diretório de execução | Comando |
|---|---|---|
| IR Controle, testes que importam `server-only` (Contratos, Financeiro/Asaas, NFS-e, `edition-pdf-proxy`, `etapa2-pendencias`, `visual-capture-draft`) | `apps/sistema` | `NODE_OPTIONS=--conditions=react-server ../../node_modules/.bin/tsx --test test/<arquivo>.test.ts` |
| IR Controle, demais testes | `apps/sistema` | `../../node_modules/.bin/tsx --test test/<arquivo>.test.ts` (a condição também não atrapalha os testes direcionados desta consolidação) |
| `usuarios-modal-cadastro-compacto` (lê `apps/sistema/src/...` relativo à pasta atual) | **raiz do repositório** | `node_modules/.bin/tsx --test apps/sistema/test/usuarios-modal-cadastro-compacto.test.ts` |
| Portal (`apps/site/test/**`) | `apps/site` | `NODE_OPTIONS=--conditions=react-server ../../node_modules/.bin/tsx --test test/<arquivo>.test.ts` |
| Importador | `scripts/legacy-audit` | `node --test lib/*.test.mjs` (precisa de `cheerio` em `scripts/legacy-audit/node_modules`) |
| Tipos | `apps/sistema` ou `apps/site` | `../../node_modules/.bin/tsc --noEmit` |
| Build local | `apps/sistema` ou `apps/site` | **`node_modules/.bin/next build` do próprio app (15.5.29)**; nunca o `next` da raiz (14.2.33) |

Observações:
- Sem a condição `react-server`, `import "server-only"` lança erro no Node puro: foi a causa de 23 das 24 falhas
  "preexistentes". Sem ela, os testes falham sem que haja defeito no código.
- O build do portal pré-renderiza a home (`revalidate = 60`) e precisa de dados. Localmente, usar o PostgREST simulado
  (`apps/site/test/cache/mock-postgrest.mjs`). O build do IR Controle só precisa de valores públicos do Supabase,
  podendo ser fictícios.
- Depois de um build local, restaurar `apps/*/next-env.d.ts` e `package-lock.json` se o Next os reescrever.
- Rodar em sequência, só o conjunto do módulo alterado. A suíte completa (973) só com motivo.

## 9. Portal — o que é obrigatório e o que é opcional

| Item | Obrigatório? | Sem ele |
|---|---|---|
| Código consolidado (cache inteligente, galerias, publicidades, Jornal Online) e as variáveis públicas já existentes do portal (`NEXT_PUBLIC_SUPABASE_*`, `NEXT_PUBLIC_SITE_URL`, gateways) | **Sim** | — |
| Views públicas (`public_articles`, `public_article_media`, `public_article_placements`, `public_site_ad_*`, `public_editorial_sections`, `public_localities`, `site_offer_settings`) | **Sim, e já existem no banco publicado** (conferido) | — |
| `PORTAL_REVALIDATE_SECRET` no projeto `jornalir` (48+ caracteres) | Recomendado (atualização imediata) | `/api/revalidar` responde 503. O conteúdo ainda se atualiza pela expiração: **60 s** para matérias/home, 3600 s para categorias/localidades e para a lista de edições do Drive |
| `PORTAL_REVALIDATE_SECRET` + `PORTAL_REVALIDATE_URL` no projeto `jornalir-sistema` | Recomendado, junto com o item anterior (mesmo segredo) | O IR Controle não avisa o portal (os 31 pontos ficam inertes); vale a expiração acima |
| Vault `portal_revalidate_url` / `portal_revalidate_secret` | **Opcional**, só para publicações programadas | O gatilho não faz nenhuma chamada |
| Migration `20261207100000` (gatilho de entrada/saída do ar) | **Opcional**, só para publicações programadas pelo `pg_cron` e SQL manual | A matéria programada aparece no portal em até **60 s** após o `pg_cron` publicá-la |

Ordem segura, se os opcionais forem aplicados:
1. Segredo nos dois projetos.
2. Publicação do portal.
3. Vault.
4. Migration.

Aplicar a migration antes do Vault não quebra nada: o gatilho fica inerte.

Rollback de cada item:
- variáveis: remover e fazer redeploy (volta à expiração);
- migration (não há arquivo em `supabase/rollback/`): `drop trigger if exists articles_notify_portal_visibility on public.articles; drop function if exists public.notify_portal_article_visibility();`;
- código: `vercel promote <deployment anterior do portal>`, registrado antes de publicar.
