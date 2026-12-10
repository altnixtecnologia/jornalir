# Portal otimizado: relatório de prontidão para publicação (06/12/2026)

Para o proprietário e a revisão do ChatGPT. **Somente preparação.** Sem deploy, migration, push, desconexão ou mudança de
configuração. As consultas à Vercel e ao Supabase foram apenas de leitura.

## 1. Referências sincronizadas

- **Branch oficial** `solicitacoes-financeiro-contratos-irc-20261031` = **`5964493a`**. A consolidação local está no mesmo
  commit, com o worktree limpo.
- **Preservados:** branches, os 29 worktrees e os 3 stashes.
- **Portal em produção:**
  - deployment `dpl_9FqS98j4yNQgSCogyg2HFwDVMY7J`, de 02/12/2026, commit `226f322e`;
  - é o **alvo do rollback**;
  - o anterior é `dpl_F2mQ1ameMvEp8jo3XVn5EZ9vSBAG`.
- **O que muda no portal:** de `226f322e` para `5964493a`, 64 arquivos em `apps/site` (+1.872/−261) e nenhum pacote
  compartilhado.

## 2. Escopo do portal (reaproveitando auditorias e testes aprovados)

| Módulo | Commit | Aprovação já registrada |
|---|---|---|
| Cache inteligente: Data Cache com tags e ISR; invalidação por evento em `/api/revalidar`, com lista fechada | `278d4645`, `66145a0a` | `docs/PORTAL-CACHE-MODULO1.md`; portal 46/46 e build em (74); 70/70 no módulo |
| Armazenamento local: navegação no navegador; Service Worker só para arquivos, nunca HTML ou dados | idem | idem, seção 6 e ajustes 12.x (prefetch desligado, SW, sessão) |
| Galerias por lotes, capa prioritária, publicidade pausada em aba oculta | `3f7cf14c` | `docs/PORTAL-MODULO2-IMAGENS-PUBLICIDADE.md` |
| Jornal Online P1 (lista em cache, tag `pub:editions`) e P3 (ETag/Last-Modified e 304 no PDF/capa) | `b984ee86` | `docs/JORNAL-ONLINE-PDF-OTIMIZACAO-20261204.md` |
| D6: feed do portal só com a aba visível | `356618c8` | publicado no sistema em (70); no portal entra agora |
| Imagens (WebP no navegador) | `9cdeb324`, `3c1f4644` | efeito no sistema, já publicado em (83); o portal só exibe |

**Conferência de banco** (já feita para `5964493a`): as 177 RPCs e as 123 tabelas/views usadas pelo IR Controle e pelo
portal existem em produção.

**Testes, builds e auditorias não foram repetidos:** o código do portal não mudou desde as aprovações. A publicação do
login não tocou em `apps/site`.

## 3. Atualização do cache: matérias novas, editadas, programadas e retiradas

| Situação | Com aviso do IR Controle (variáveis no `jornalir-sistema` e redeploy dele) | Sem aviso (situação após publicar só o portal) |
|---|---|---|
| Nova matéria publicada | na hora (evento `article`) | até 60 s |
| Matéria editada (inclusive slug) | na hora | até 60 s |
| **Retirada do ar** (despublicar/arquivar) | **na hora** | **até 60 s.** Depois desse prazo, uma visita ainda pode receber a cópia anterior enquanto o CDN regenera; a seguinte já recebe 404 |
| Programada (pg_cron) | o IR Controle não participa. Com Vault + migration `20261207100000`: na hora; sem elas, até 60 s (65 s medidos) | até 60 s |
| Destaques e janelas que vencem sozinhas | até 60 s | até 60 s |
| Edições do Jornal Online | na hora (evento `edition`); a liberação por data/hora é conferida a cada requisição | até 300 s para nova edição ou alteração |
| Editorias e localidades | na hora | **até 1 h** (mudam raramente) |
| Página já aberta na sessão | +30 s | +30 s |

**Mudança de comportamento a decidir:** hoje o portal publicado é totalmente dinâmico, e uma retirada do ar some **na
hora**. Com o portal otimizado e **sem** o aviso do IR Controle, a retirada passa a levar **até ~60 s**. Para manter a
retirada imediata, o `jornalir-sistema` precisa receber `PORTAL_REVALIDATE_SECRET` e `PORTAL_REVALIDATE_URL` e ser
**republicado**: uma variável nova na Vercel só vale em um novo deployment.

O republicar seria do mesmo commit `5964493a`, com o mesmo código já publicado em `dpl_3B3Lx4fU…`. Foi excluído nesta
etapa e depende de autorização (seção 7, A3).

**A migration `20261207100000` não substitui o aviso do IR Controle.** Ela ignora de propósito as gravações feitas pela
API (`authenticator`), que são exatamente as do IR Controle. Cobre só:
- a publicação programada pelo pg_cron;
- SQL manual.

Um aviso por transação; sem Vault, não faz nada.

## 4. Variáveis e migration

| Item | Onde | Situação atual (lida da Vercel/banco) | Necessário para |
|---|---|---|---|
| `PORTAL_REVALIDATE_SECRET` (48+ caracteres, gerado na hora, nunca versionado) | `jornalir` (Production) | **ausente** (o projeto tem 8 variáveis, nenhuma de revalidação) | o portal aceitar avisos. Sem ela, `/api/revalidar` recusa tudo e o portal funciona pela expiração |
| `PORTAL_REVALIDATE_SECRET` (mesmo valor) + `PORTAL_REVALIDATE_URL=https://jornalir.vercel.app/api/revalidar` | `jornalir-sistema` (Production) | **ausentes**; o código que avisa já está publicado e inerte | aviso imediato do IR Controle (exige redeploy do IR Controle) |
| Vault `portal_revalidate_url` / `portal_revalidate_secret` | Supabase | não criados | só para a migration opcional |
| Migration `20261207100000_portal_revalidate_on_article_status` | Supabase | **pendente**; testada 11/11 em banco descartável; rollback `drop trigger` + `drop function` | só para as programadas aparecerem na hora (opcional) |

- **Domínio do portal:** `jornalir.vercel.app` (o projeto não tem domínio próprio).
- **Rota nova:** `/api/revalidar` responde 404 hoje, porque ainda não está publicada.

## 5. Vercel: conta e projeto do portal

- **Guarda** (`scripts/vercel-guarda-conta.ps1 -ProjectId prj_wtPXmg99fnQXUeu49HsPaBZZiKHV`): **OK**, conta oficial
  `suportealtnix-5004`, projeto **`jornalir`** (portal).
- **Projeto:**
  - `rootDirectory apps/site`, Next.js, Node 24.x;
  - domínios `jornalir.vercel.app` e `jornalir-virid.vercel.app`.
  - O projeto `altnix-informativo` não é tocado.
- **Integração com o Git desligada** nos dois projetos (`createDeployments: disabled`): os pushes não geram build. Os
  pushes de hoje não geraram nenhum deployment.
  - O campo `commandForIgnoringBuildStep` está `"exit 1"`, mas não tem efeito enquanto a integração estiver desligada.
  - Registro apenas para conhecimento. Nada alterado.
- **Proteção:** SSO `all_except_custom_domains`, com **bypass de automação já existente**. Isso permite validar o
  deployment antes da promoção sem criar segredo. Não usar o `vercel curl`, que cria um segredo se não achar um.
- **IR Controle preservado:** `dpl_3B3Lx4fUAiXFJYgi3mhX4qU2iL1f` em produção. Nenhum deploy administrativo nesta etapa.

## 6. Sequência de publicação, validação e rollback (para autorização)

**Etapa B1: portal** (não exige nada do IR Controle)

1. Guarda da Vercel e sessão do CLI. O CLI foi renovado hoje; se expirar, renovar pelo procedimento do contêiner e
   devolver o `auth.json`.
2. **Retrato T1 do consumo** (seção 8), logo antes.
3. Registrar o rollback: `dpl_9FqS98j4yNQgSCogyg2HFwDVMY7J`.
4. Gerar o segredo e criar `PORTAL_REVALIDATE_SECRET` em `jornalir` (Production).
   - Opcional: pode ficar para B2. Sem ele, o portal funciona pela expiração e só recusa avisos.
5. Build Linux no contêiner a partir de `git archive 5964493a`, com `vercel pull` de Production do `jornalir`. É **um**
   build: o build aprovado em (74) usou o PostgREST simulado e não é implantável.
6. `vercel deploy --prebuilt --prod --skip-domain` e validação **antes da promoção**, pelo bypass existente:
   - home, matéria, listagem, editoria, `/jornal-online`;
   - PDF/capa com `ETag` e 304;
   - `/api/revalidar` 401 sem segredo;
   - `/api/public/navegacao` com `s-maxage=300`;
   - cabeçalhos `s-maxage=60`;
   - SW registrado só para arquivos.
7. `vercel promote` e verificação no domínio `jornalir.vercel.app`.
8. **Homologação** (computador e celular, incluindo o app instalado):
   - publicar uma matéria de teste no IR Controle e medir quando aparece (≤60 s sem B2);
   - editar; despublicar (some em ≤60 s);
   - galeria; anúncios param em aba oculta; Jornal Online;
   - atualização do SW (sem HTML preso);
   - sem erros de JavaScript.
9. **Rollback:** `vercel promote dpl_9FqS98j4yNQgSCogyg2HFwDVMY7J --yes --scope suportealtnix-5004`.
   - Nada a desfazer no banco.
   - O SW novo guarda só arquivos; a versão anterior volta pelo HTML do CDN.

**Etapa B2: aviso imediato do IR Controle** (recomendada para manter a retirada imediata)

1. `PORTAL_REVALIDATE_SECRET` (mesmo valor) e `PORTAL_REVALIDATE_URL` em `jornalir-sistema`.
2. Redeploy do IR Controle a partir do **mesmo commit** `5964493a`, com o código idêntico ao publicado. Smoke e promote.
3. Validar: despublicar no IR Controle → some na hora; resposta 200 de `/api/revalidar` nos registros.
4. **Rollback:** promover de novo `dpl_3B3Lx4fU…` (o aviso para; o portal segue pela expiração).

**Etapa B3 (opcional): programadas na hora**

1. Vault `portal_revalidate_url` / `portal_revalidate_secret`.
2. Migration `20261207100000`, em transação com o registro.
3. Validar com uma matéria programada de teste.
4. **Rollback:** `drop trigger articles_notify_portal_visibility on public.articles;` e `drop function public.notify_portal_article_visibility();`.

## 7. Autorizações necessárias

| # | Autorização | Efeito em produção |
|---|---|---|
| **A1** | Criar `PORTAL_REVALIDATE_SECRET` no projeto `jornalir` | configuração do portal |
| **A2** | Build e deploy do portal (`5964493a`), validação, **promoção** e homologação; rollback se houver falha crítica | publica o portal otimizado |
| **A3** | Decisão sobre a retirada do ar: **(a)** aceitar até ~60 s sem aviso; ou **(b)** variáveis em `jornalir-sistema` e redeploy do IR Controle, mesmo commit (B2) | (b) é um deploy administrativo |
| **A4** | Opcional: Vault e migration `20261207100000` (B3) | programadas aparecem na hora |
| **A5** | Push: **não é necessário** (a branch oficial já está em `5964493a`) | — |

**Recomendação:** A1 + A2 + A3(b) na mesma janela, com B2 logo depois de B1 estável. A4 pode ficar para depois.

## 8. Comparação de consumo antes e depois

- **Retrato T0** tirado agora (06/12 20:00 UTC):
  - arquivo local `portal-consumo/T0-20261206.json`, no diretório temporário da sessão;
  - script `snap-portal.sql`, só de leitura, com consultas às views `public_*`, edições e oferta, mais os totais do papel anon.
  - Desde 02/11: **~438 mil chamadas** do papel anon ao banco, cerca de 12,9 mil por dia.
  - As maiores consultas são editorias, mídias, localidades, matérias e publicidade, de 23 a 27 mil chamadas cada.
- **Comparação:**
  - T1 logo antes da publicação; a diferença T0→T1 dá a taxa diária atual;
  - T2 24 h depois; a diferença T1→T2 dá a taxa com cache.
  - Medir chamadas e tempo das consultas do portal, mais os totais do papel anon.
- **Vercel** (painel Usage/Observability do projeto `jornalir`, 24 h antes e 24 h depois):
  - invocações de função;
  - Edge Requests;
  - leituras e escritas de ISR e do Data Cache;
  - Fast Origin Transfer.
- **Esperado** (pela medição do módulo 1):
  - home sem consultas na maioria dos acessos (antes: 16 por acesso);
  - listagem ×2 de 10 para 4;
  - regeneração no máximo a cada 60 s com visitas, ou após um evento.

O relatório de comparação usa as mesmas consultas, sem nova infraestrutura.
