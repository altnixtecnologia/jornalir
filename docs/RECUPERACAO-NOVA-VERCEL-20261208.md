# Recuperação dos sistemas — nova Vercel (08/12/2026)

## Resultado

Trabalho executado sem push, deploy, migration, DNS, domínio, GitHub automático ou contratação. A conta antiga,
os tokens globais, worktrees, branches, stashes e alterações locais foram preservados.

## Autenticação preservada

- Nova conta validada: `altnixfinanceiro@gmail.com`, equipe `jornal-ir`, Team ID
  `team_bpaPIfHb9HxbYrmPIpGlr9kx`.
- Configuração dedicada: `%USERPROFILE%\.vercel-jornal-ir`; as operações usam `--scope jornal-ir`.
- O `VERCEL_TOKEN` global antigo não foi alterado nem apagado. A autenticação oficial anterior de suporte também
  permanece separada em `%USERPROFILE%\.vercel-suportealtnix`.
- Backup do login padrão anterior: `%LOCALAPPDATA%\Altnix\VercelAuthBackups\auth-old-account-20261208-194201.json`.

## Projetos, variáveis e vínculos

| Projeto | Project ID novo | Variáveis recuperadas | Estado |
| --- | --- | ---: | --- |
| IR Controle | `prj_siNVSSDJgk6AFmaKYj3zIBKZLwyL` | 60/60 + 1 flag de segurança | vínculo e build validados |
| Altnix Informativo | `prj_BmXkr3NFE7fJvl2JfmEM0fp9cmTz` | 34/34 | vínculo validado; build local pendente |
| Altnix Platform | `prj_vZW523dMznOBS9PdMCqILkWoW1N1` | 7/7 | vínculo validado; build local pendente |
| Portal Jornal IR | `prj_qsiY1vywYkv5EKEVDlfZTMcb0k29` | 8/8 + 3 flags de segurança | bloqueado até homologar o Worker |

Os valores foram transferidos diretamente da conta oficial anterior sem impressão ou arquivo intermediário. A
Vercel não permite reler valores do tipo Secret na conta de destino; por isso a prova funcional desses valores
continua condicionada à futura homologação, sem regeneração indiscriminada. Metadados, alvos e quantidades foram
preservados.

Vínculos locais atualizados, todos confirmados com owner `jornal-ir` e seus respectivos IDs:

- `apps/sistema/.vercel/project.json` e `apps/site/.vercel/project.json` neste worktree;
- `dashboard-next/.vercel/project.json` e `platform-next/.vercel/project.json` no repositório Altnix Informativo.

Cada vínculo anterior possui backup `project.json.pre-jornal-ir-20261208.bak`. Nenhum projeto recebeu integração
GitHub ou deployment.

## Proteções aplicadas

As variáveis abaixo estão em `false` nos alvos Production, Preview e Development da nova equipe:

- IR Controle: `EDITION_ADMIN_VERCEL_PROXY_ENABLED`;
- Portal: `JORNAL_ONLINE_ENABLED`, `EDITION_VERCEL_PROXY_ENABLED` e
  `JORNAL_ONLINE_LEGACY_DRIVE_PROXY_ENABLED`.

O proxy legado do Google Drive agora falha fechado, não faz buffer nem retentativa e só pode ser reativado por flag
explícita. O leitor usa o preview direto do Google Drive no dispositivo. Assim, a falha do Worker não reativa um
proxy pesado na Vercel.

## Validações locais

- Portal: TypeScript limpo; testes direcionados de entrega/paginação/proxy `10/10`.
- IR Controle: TypeScript limpo e `next build` completo aprovado com as variáveis oficiais carregadas somente na
  memória do processo. Os erros anteriores eram causados pelo junction de dependências incompatível; ele foi
  preservado com sufixo `pre-recovery-junction-20261208` e substituído por instalação coerente com o lockfile.
- Informativo: `next build` ficou ativo por cerca de nove minutos no OneDrive, sem erro emitido, e foi interrompido
  para não repetir consumo local indefinidamente. A alteração automática do SWC no lockfile foi desfeita.
- Platform: `next build` não avançou nem consumiu CPU e foi interrompido. Não houve tentativa repetida.
- Portal: build deliberadamente não executado antes da homologação do Worker.

Avisos não bloqueantes do IR Controle: `outputFileTracing` não reconhecido pelo Next 15 e base do Browserslist
desatualizada. A instalação local reportou 22 vulnerabilidades de dependências; nenhum `audit fix` foi executado.

## Configuração externa ainda necessária

O Worker está preparado localmente com o bucket privado `jornal-ir-edicoes`, autorização por edição publicada,
Range, rate limiting obrigatório e kill switches fechados. Dependem do proprietário/Cloudflare:

1. confirmar/criar o namespace do binding `RATE_LIMITER` e preencher seu ID;
2. cadastrar `SUPABASE_ANON_KEY` e `ADMIN_DELIVERY_SECRET` como secrets, sem commit;
3. preencher a URL Supabase e escolher o hostname público do Worker;
4. homologar retirada de edição, Range/PDF.js, abuso e falha fechada;
5. somente depois preencher `EDITION_ASSET_BASE_URL` e o segredo correspondente no IR Controle;
6. ativar primeiro a entrega administrativa, depois o Jornal Online, em janela controlada.

Domínios, DNS, webhooks que dependem da URL pública e crons deverão ser conferidos na etapa deliberada de
publicação. As configurações existentes foram preservadas; nada foi ativado nesta etapa.

## Prontidão e sequência

1. **IR Controle:** apto para publicação deliberada, sujeito à conferência final de webhooks/domínio e sem ativar o
   proxy administrativo.
2. **Altnix Informativo:** variáveis e vínculo prontos; falta concluir um build fora do gargalo local do OneDrive.
3. **Altnix Platform:** variáveis e vínculo prontos; falta diagnosticar/concluir o build local silenciosamente
   interrompido.
4. **Portal Jornal IR:** não publicar até homologar o Worker e manter os três kill switches em `false`.

O monitoramento futuro deve cobrir Vercel, Supabase, Cloudflare, GitHub, Meta e demais fornecedores, incluindo
transferência, processamento, armazenamento, operações, requisições, automações e custos.

---

## Atualização 08–09/12/2026 — prebuilts finalizados e auditoria de variáveis

Nenhum deploy, push, DNS, migration, contratação ou alteração remota foi feito. Valores de credenciais não foram impressos
nem gravados aqui; só nomes e categorias.

### Estado dos quatro prebuilts (todos com código de saída 0)

| Projeto | Contêiner | Artefato | Crons no artefato |
|---|---|---|---|
| IR Controle | `ir-controle-prebuilt-20261208` | 17 MB em `/workspace/.vercel/output`; embute `iqnzrpdccecgalqboeyf` | nenhum |
| Altnix Informativo | `informativo-prebuilt-20261208` | 22 MB; embute `vzrywxsslnrusiucshva` | `/api/internal/billing/reconcile` (03:15) e `/api/internal/media/expire` (03:20) |
| Portal Jornal IR | `portal-prebuilt-20261208` | 55 MB, 48 funções; embute `iqnzrpdccecgalqboeyf` | nenhum |
| Altnix Platform | `platform-prebuilt-20261208` | 1,8 MB; embute `tshafpgirfzbpauhbczu` | `/api/internal/media/purge` (03:30) |

- **Portal:** o 2º build passou depois da correção local de `NEXT_PUBLIC_SUPABASE_URL`/`..._PUBLISHABLE_KEY`. O log do
  1º build ficou em `/tmp/build-portal-1.log`.
- **Platform:** commit `3491c2df` (somente `platform-next`), CLI 62.2.0, vínculo a `altnix-platform`. O 1º build passou
  com `NEXT_PUBLIC_PLATFORM_SUPABASE_URL="True"`; o ambiente local foi corrigido (URL e chave publishable) e o build
  refeito. Log do 1º: `/tmp/build-platform-1.log`; backup do env puxado: `/tmp/env.platform.pulled.bak`.
- **Crons:** antes de publicar Informativo e Platform, desativar os mesmos crons no projeto/conta antigos para não
  executar em duplicidade (reconciliação de cobrança e expiração/purga de mídia).

### Defeito de recuperação: valores literais `True`/vazios no cadastro remoto

O `vercel pull` retorna o valor real das variáveis tipo Config. O resultado mostra que parte delas foi cadastrada com o
texto `True` no lugar do valor original, ou vazia. As variáveis `Hidden/Secret` (sensíveis) não são legíveis por pull e
**não puderam ser verificadas**.

**A. Credencial/URL com `True` literal (corrigir no cadastro remoto — prioridade alta)**

- IR Controle: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
  `NFSE_CERTIFICATE_MASTER_KEY`, `JORNALIR_FINANCE_BRIDGE_SECRET`, `JORNALIR_FINANCE_BRIDGE_ALLOWED_CLIENT_IDS`,
  `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_ENDPOINT`, `R2_PUBLIC_BASE_URL`,
  `STAFF_FIREBASE_CLIENT_EMAIL`, `STAFF_FIREBASE_PROJECT_ID`, e **`ASAAS_ENV`** (deve ser o ambiente textual correto;
  `True` é perigoso para o financeiro).
- Informativo: `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_DASHBOARD_URL`, `PLATFORM_PUBLIC_API_BASE_URL`,
  `JORNALIR_FINANCE_BRIDGE_SECRET`.
- Platform: `NEXT_PUBLIC_SITE_URL`; `NEXT_PUBLIC_PLATFORM_SUPABASE_URL` e `..._PUBLISHABLE_KEY` (corrigidas só no
  ambiente local do build; remoto pendente).
- Portal: `NEXT_PUBLIC_SUPABASE_URL` e `..._PUBLISHABLE_KEY` (corrigidas só no local; remoto pendente).

**B. Vazias — conferir contra a origem**

- IR Controle (não-flags, provavelmente indevidas): `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
  `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_SUBJECT`, `PUSH_ALLOWED_SITE_ORIGINS`, `WHATSAPP_PAYMENT_CONFIRMED_TEMPLATE`.
- Flags vazias (definir `true`/`false` explícito conforme a origem; vazio = desligado, mas ambíguo): IR Controle —
  `ALTNIX_CLIENT_SYNC_ENABLED`, `ALTNIX_CLIENT_WRITE_ENABLED`, `EDITORIAL_PUSH_MANUAL_ENABLED`,
  `JORNALIR_FINANCE_BRIDGE_READ_ENABLED`, `JORNALIR_SERVICE_AUTH_WRITE_ENABLED`,
  `JORNALIR_SERVICE_FINANCE_WORKER_ENABLED`, `NATIVE_FCM_DELIVERY_ENABLED`, `NATIVE_FCM_REGISTRATION_ENABLED`,
  `NATIVE_FCM_TEST_SEND_ENABLED`, `SITE_REQUEST_TELEGRAM_ENABLED`; Informativo — `ALTNIX_CLIENT_CREATE_ENABLED`,
  `ALTNIX_CLIENT_SYNC_ENABLED`, `ALTNIX_CLIENT_WRITE_ENABLED`, `JORNALIR_FINANCE_BRIDGE_READ_ENABLED`,
  `JORNALIR_OPERATIONAL_DELIVERY_ENABLED`, `JORNALIR_SERVICE_AUTH_WRITE_ENABLED`,
  `NEXT_PUBLIC_JORNALIR_CADASTRO_READ_ENABLED`.

**C. Booleanas legítimas (sem ação):** Portal — `JORNAL_ONLINE_ENABLED=false`, `EDITION_VERCEL_PROXY_ENABLED=false`,
`JORNAL_ONLINE_LEGACY_DRIVE_PROXY_ENABLED=false`; IR Controle — `EDITION_ADMIN_VERCEL_PROXY_ENABLED=false`.

**D. Sensíveis não verificáveis:** todas as `Hidden/Secret` (ex.: segredos Asaas, WhatsApp, Telegram, Firebase, R2_EDITIONS_*,
CRON_SECRET, Supabase service role do Informativo/Platform). Conferir com a origem (conta antiga) ou por teste de
runtime pós-publicação controlado, nunca por impressão de valores.

**Observação de risco:** o prebuilt embute apenas `NEXT_PUBLIC_*`; as demais variáveis são lidas em runtime do cadastro
remoto. Publicar sem corrigir o grupo A faz as funções (Supabase, R2, Asaas, NFS-e) falharem ou operarem com valor
inválido.

### Worker `edition-delivery` — preparo para homologação

Testes locais com mocks: 8/8. Não criado nem configurado na Cloudflare. Pendências, em ordem, todas dependentes de
autorização: (1) confirmar conta/plano/cotas e bucket `jornal-ir-edicoes`; (2) copiar `wrangler.example.jsonc`
preenchendo só identificadores (`namespace_id` do rate limit, `ALLOWED_ORIGINS`, `SUPABASE_URL`
`https://iqnzrpdccecgalqboeyf.supabase.co`); (3) secrets `SUPABASE_ANON_KEY` e `ADMIN_DELIVERY_SECRET` (≥32 caracteres,
igual no IR Controle); (4) manter `DELIVERY_ENABLED=false` e `ADMIN_DELIVERY_ENABLED=false`; (5) smoke por URL
temporária com uma edição liberada e uma retirada, medindo Range 512 KiB, 304, 429 e operações R2; (6) só então
`EDITION_ASSET_BASE_URL` e `EDITION_ADMIN_DELIVERY_SECRET` no IR Controle; (7) ativar em janela controlada, rollback por
`DELIVERY_ENABLED=false` e `JORNAL_ONLINE_ENABLED=false`. Portal permanece sem publicação até a homologação.

---

## Atualização 09/12/2026 (2) — origem x destino, artefatos e Worker

Somente leitura no remoto (`vercel env pull` para arquivo temporário). Nenhuma configuração remota alterada, nenhum cron
antigo desativado, sem deploy/push/DNS/migration/contratação. Valores nunca impressos nem gravados; comparação por
SHA-256 em memória. Snapshots temporários apagados ao final.

### Causa provável do defeito (hipótese apoiada em evidência)

O histórico do PowerShell não guarda o procedimento (comandos colados em outras sessões). Evidência: o texto literal é
`True` com T maiúsculo, que é a conversão de `[bool]` do PowerShell/.NET; o defeito só atinge variáveis do tipo
legível (Config/encrypted) e nunca as gravadas depois por `vercel env add` (Sensitive). Compatível com a cópia de um
atributo booleano da resposta da API (p.ex. `decrypted`/`sensitive`) no lugar de `value`. Não comprovado.

### Comparação Production (origem local x destino remoto)

Origens: `sistema.env.dpapi`/`portal.env.dpapi` (backup de 25/11, valores de Production da equipe antiga) e os
`.env.local` dos quatro projetos. A DPAPI é a origem preferida; `.env.local` pode divergir de Production.

- **Corrigir, origem local disponível (22):** IR Controle (13): `ASAAS_ENV`, `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
  `R2_BUCKET`, `R2_ENDPOINT`, `R2_PUBLIC_BASE_URL` (todas com DPAPI), `JORNALIR_FINANCE_BRIDGE_SECRET`,
  `STAFF_FIREBASE_CLIENT_EMAIL`, `STAFF_FIREBASE_PROJECT_ID`, `PUSH_VAPID_PUBLIC_KEY` (só `.env.local`, cruzar com a
  Vercel antiga). Informativo (3): `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_DASHBOARD_URL`,
  `PLATFORM_PUBLIC_API_BASE_URL`. Platform (3): `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_PLATFORM_SUPABASE_URL`,
  `..._PUBLISHABLE_KEY`. Portal (2): `NEXT_PUBLIC_SUPABASE_URL`, `..._PUBLISHABLE_KEY` (DPAPI).
- **Corrigir, só na Vercel antiga (8):** IR Controle: `NFSE_CERTIFICATE_MASTER_KEY` (criptográfica: não substituir nem
  gerar outra), `JORNALIR_FINANCE_BRIDGE_ALLOWED_CLIENT_IDS`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
  `PUSH_VAPID_SUBJECT`, `PUSH_ALLOWED_SITE_ORIGINS`, `WHATSAPP_PAYMENT_CONFIRMED_TEMPLATE`. Informativo:
  `JORNALIR_FINANCE_BRIDGE_SECRET` (provavelmente o mesmo valor do IR Controle; confirmar).
- **Divergência:** IR Controle `SITE_REQUEST_TELEGRAM_ENABLED` (vazio no destino; `.env.local` tem valor).
- **Sensíveis não comparáveis (Hidden/Secret):** 36 com origem local possível (DPAPI/.env) e 15 sem origem local:
  Informativo (`ALTNIX_CADASTRO_INTENT_HMAC_SECRET`, `ALTNIX_CLIENT_SYNC_SECRET`, `ALTNIX_CLIENT_WRITE_SECRET`,
  `ASAAS_API_KEY`, `ASAAS_ENV`, `ASAAS_WEBHOOK_TOKEN`, `BUNNY_STREAM_*`, `JORNALIR_SERVICE_AUTH_WRITE_SECRET`,
  `PORTAL_OTP_PEPPER`); IR Controle (`ALTNIX_CLIENT_SYNC_SECRET`, `ALTNIX_CLIENT_WRITE_SECRET`,
  `CREDENTIAL_ALERTS_TELEGRAM_ENABLED`, `JORNALIR_SERVICE_AUTH_WRITE_SECRET`). Só verificáveis pela Vercel antiga ou
  por teste de runtime controlado.
- **Flags `*_ENABLED` vazias:** ver lista da atualização anterior; vazio = desligado, mas o valor original deve ser
  confirmado na Vercel antiga.
- Ausentes no destino e presentes só localmente (decisão de necessidade): `RESEND_API_KEY`, `NFSE_EMAIL_FROM`, `R2_NFSE_*`.

### NEXT_PUBLIC embutidas nos artefatos

| Artefato | Resultado |
|---|---|
| Informativo | **DEFEITO**: `NEXT_PUBLIC_DASHBOARD_URL` ficou como `"True"` em 3 rotas (`api/admin/media-replacement-requests`, `api/portal/media-replacement-requests`, `api/internal/media/expire`). O link de Telegram de nova solicitação de substituição vira `True/media-replacement-requests?request=…`. `NEXT_PUBLIC_API_BASE_URL`: sem efeito (o navegador usa `/apk`). `PLATFORM_PUBLIC_API_BASE_URL` não é inlinada (lida em runtime; basta corrigir o remoto). `NEXT_PUBLIC_JORNALIR_CADASTRO_READ_ENABLED` vazia inlinada: recurso fica desligado (seguro). Supabase correto. **Não refeito** (prebuilt aprovado preservado); corrigir exige rebuild com `NEXT_PUBLIC_DASHBOARD_URL=https://painel.altnix.com.br`, valor presente no `.env.local` local. |
| Platform | **DEFEITO corrigido**: `NEXT_PUBLIC_SITE_URL` estava `True`, gerando `redirectTo:"True/auth/recovery"` na recuperação de senha. Corrigida só no ambiente local do build (`https://app.altnix.com.br`) e refeito 1 build. Verificado: 0 literais `"True"`, `redirectTo` correto, ref `tshafpgirfzbpauhbczu`, cron preservado. Artefato anterior guardado em `/workspace/.vercel/output-v1-site-url-true`; log do anterior em `/tmp/build-platform-2.log`. |
| Portal | limpo (0 literais `"True"`). |
| IR Controle | limpo (0 literais `"True"`); embute `iqnzrpdccecgalqboeyf`. |

### Worker — preparo

- Testes com mocks: 8/8 (08/12). Nada criado na Cloudflare.
- **Bloqueio:** a sessão do `wrangler` desta máquina expirou (token não renovável sem login interativo). Não foi possível
  confirmar conta, plano, bucket nem criar namespace de rate limit. Requer `wrangler login` interativo do proprietário
  ou token de API restrito, mediante autorização.
- Bindings/variáveis lidas por `src/index.mjs`: `EDITIONS`, `RATE_LIMITER`, `RATE_LIMITER_REQUIRED`, `DELIVERY_ENABLED`,
  `ADMIN_DELIVERY_ENABLED`, `ADMIN_DELIVERY_SECRET`, `ADMIN_TOKEN_MAX_TTL_SECONDS`, `ALLOWED_ORIGINS`,
  `MAX_RANGE_BYTES`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Portal lê `EDITION_ASSET_BASE_URL`; IR Controle lê
  `EDITION_ASSET_BASE_URL` e `EDITION_ADMIN_DELIVERY_SECRET`.
- Valores a preencher quando houver acesso: `SUPABASE_URL=https://iqnzrpdccecgalqboeyf.supabase.co`;
  `namespace_id` do rate limit (inteiro único da conta); `ALLOWED_ORIGINS` = origens exatas de produção do portal e do
  IR Controle (a confirmar); bucket `jornal-ir-edicoes` (a confirmar na conta correta). Secrets: `SUPABASE_ANON_KEY`
  (publishable do projeto Jornal IR) e `ADMIN_DELIVERY_SECRET` (≥32 caracteres, igual no IR Controle).
- `DELIVERY_ENABLED` e `ADMIN_DELIVERY_ENABLED` permanecem `false`; `EDITION_VERCEL_PROXY_ENABLED=false`.

---

## Atualização 09/12/2026 (3) — Informativo refeito e conta Cloudflare do Worker

### Informativo (prebuilt refeito, código 0)

Corrigidas só no ambiente local do build: `NEXT_PUBLIC_DASHBOARD_URL=https://painel.altnix.com.br`,
`NEXT_PUBLIC_API_BASE_URL=/apk`, `PLATFORM_PUBLIC_API_BASE_URL=https://app.altnix.com.br`;
`NEXT_PUBLIC_JORNALIR_CADASTRO_READ_ENABLED` mantida vazia (recurso desligado). Verificado: 0 literais `"True"`,
`https://painel.altnix.com.br` compilado nas 3 rotas, Supabase `vzrywxsslnrusiucshva`, 2 crons preservados, 22 MB.
Artefato anterior preservado em `/workspace/.vercel/output-v1-dashboard-url-true` (env anterior em
`/tmp/env.informativo.before-fix.bak`, log anterior em `/tmp/build-informativo-1.log`). Remoto continua com `True`.

### Cloudflare — conta correta do Worker

- Conta `suporte@altnix.com.br` (`69b765fec3a313ee49dc3c9cd262c07c`): bucket `jornal-ir-edicoes` com **996 objetos,
  3,76 GB** (criado 05/11/2026); `R2_EDITIONS_ENDPOINT` do backup (IR Controle e Portal) aponta para esta conta.
  Worker `jornalir-edition-delivery` **não existe** ainda.
- Conta `altnixtecnologia@gmail.com` (`5ef89deab31ba81a76750ae07b9026f3`): NÃO usar para o Worker. `jornal-ir-edicoes`
  vazio (0 objetos); `jornalir-media` com 46.458 objetos/3,64 GB; `R2_ENDPOINT` de mídia aponta para ela.
- `wrangler deploy --dry-run` (sem publicar) com `account_id` da conta suporte@: bundle 13,56 KiB, bindings
  `EDITIONS`→`jornal-ir-edicoes`, `RATE_LIMITER` 120/60 s e flags `false` reconhecidos.
- O login do `wrangler` usa o escopo padrão (inclui escrita); a sessão foi usada só para leitura e dry-run.

### Pendente para homologar (nada criado)

`ALLOWED_ORIGINS` com as origens exatas de produção; `namespace_id` do rate limit (inteiro único da conta);
secrets `SUPABASE_ANON_KEY` e `ADMIN_DELIVERY_SECRET`; plano da conta e rota/domínio do Worker (decisão do
proprietário); depois smoke por URL temporária e só então `EDITION_ASSET_BASE_URL`/`EDITION_ADMIN_DELIVERY_SECRET` no
IR Controle. `MAX_RANGE_BYTES` do README é 2 MiB; o handoff fala em 512 KiB por bloco: confirmar o valor a usar.

---

## Atualização 09/12/2026 (4) — Worker preparado para publicação controlada (nada publicado)

Conta `suporte@altnix.com.br` (`69b765fe…`). Sessão `wrangler` mantida aberta até a conclusão da configuração; encerrar com
`wrangler logout` depois.

**Conta (leitura):** única assinatura é *R2 Paid* (US$ 0 fixo, pay-as-you-go); sem assinatura Workers, portanto
**Workers Free** (modelo `standard`). Sem Workers e sem namespaces de rate limit na conta (nenhum conflito).
Consumo 30 dias: 0 invocações de Workers; R2 `jornal-ir-edicoes` 996 objetos / 3,76 GB, 5.061 GetObject, 9 HeadObject,
2 PutObject, 6 ListObjects. A conta **não tem subdomínio `workers.dev` registrado**: registrá-lo é decisão/ação remota
pendente (define a URL `jornalir-edition-delivery.<subdominio>.workers.dev`).

**Arquivos (worktree P0, `workers/edition-delivery`, não commitados):**
- `wrangler.jsonc`: `account_id`, bucket `jornal-ir-edicoes` (996 objetos preservados), `RATE_LIMITER` 120/60 s com
  `namespace_id` **70012**, `workers_dev=true`, `preview_urls=false`, `MAX_RANGE_BYTES=2097152`, `DELIVERY_ENABLED=false`,
  `ADMIN_DELIVERY_ENABLED=false`, `RATE_LIMITER_REQUIRED=true`, `SUPABASE_URL` do `site-system-ir`
  (`iqnzrpdccecgalqboeyf`). Sem segredos.
- `ALLOWED_ORIGINS` (exatas, sem wildcard/localhost): `https://jornalir.vercel.app` (portal; origem fixa no código),
  `https://jornalir-one.vercel.app` (provisória do portal), `https://controle.altnix.com.br` (IR Controle),
  `https://jornalir-sistema-phi.vercel.app` (provisória do IR Controle). Se o portal ganhar domínio próprio, incluir antes
  de ativar.
- `scripts/publicar-controlado.ps1`: sem `-Executar` só verifica conta/cofre/flags, roda 8 testes e `deploy --dry-run`
  (executado: 8/8, bundle 13,42 KiB, bindings `EDITIONS` e `RATE_LIMITER` ok). Com `-Executar`: deploy (flags
  `false`) e gravação dos 2 secrets por stdin.

**Segredos:** `C:\Users\caber\AltnixSecrets\JornalIR\worker-edicoes.env.dpapi` (DPAPI, usuário `caber`; só abre neste
usuário/PC; incluir no plano de cópia fora do PC). Contém `ADMIN_DELIVERY_SECRET` (48 bytes aleatórios, base64url, 64
caracteres) e `SUPABASE_ANON_KEY` (publishable do `site-system-ir`: prefixo `sb_publishable_`, sem `service_role`;
validada com HTTP 200 em `newspaper_editions`). Nenhum valor impresso ou versionado. O **mesmo** `ADMIN_DELIVERY_SECRET`
deve ir depois para `EDITION_ADMIN_DELIVERY_SECRET` no IR Controle.

**Sequência da publicação controlada (aguarda autorização):** (1) registrar subdomínio `workers.dev`; (2) rodar o script
com `-Executar`; (3) smoke por URL temporária com edição liberada e retirada, medindo Range/304/429/R2; (4) só então
`EDITION_ASSET_BASE_URL` (URL do Worker) e `EDITION_ADMIN_DELIVERY_SECRET` no IR Controle; (5) `DELIVERY_ENABLED=true`
em janela controlada; rollback: `DELIVERY_ENABLED=false` e `JORNAL_ONLINE_ENABLED=false`.

---

## Atualização 09/12/2026 (5) — sequência de publicação, smoke test e backup portátil (nada remoto executado)

Definições do proprietário: subdomínio `altnix` (alternativa `altnix-servicos`), Worker `jornalir-edition-delivery`, Workers
Free sem contratação, sessão `wrangler` mantida até a homologação, flags de entrega desligadas, cofre DPAPI preservado.
Todos os scripts estão em `workers/edition-delivery/scripts/` (worktree P0, não commitados) e sem `-Executar` só descrevem.

- `sequencia-homologacao.ps1 -Etapa N [-Executar]`: 1 registra subdomínio `workers.dev` (via API; só se a conta ainda não
  tiver um; `-UsarAlternativa` para `altnix-servicos`; fica fixo para a conta) · 2 publica com flags `false` e grava os 2
  secrets do cofre (reaproveita `publicar-controlado.ps1 -PularTestes`) · 3 smoke fechado · 4 abre
  `DELIVERY_ENABLED=true` só para a janela · 5 smoke aberto · 6 lista as variáveis do IR Controle/Portal (não altera) ·
  9 rollback (`DELIVERY_ENABLED=false`, `ADMIN_DELIVERY_ENABLED=false`). Simulação das 7 etapas executada: sem erros e Worker
  ainda inexistente na conta.
- `smoke-test.mjs` (sintaxe validada; ainda não executado contra um Worker real): fechado ≈7 requisições; aberto ≈12 (1 capa
  e 1 bloco PDF de 512 KiB, HEAD, 304, 416 em Range múltiplo, edição inexistente e, se informada, retirada → 404). Sem
  rajada, sem carga; o teste do rate limit em si não é feito em produção (apenas verifica o binding no `/health`).
  Teste administrativo (`/admin/editions/...`) fica para depois de o IR Controle ter o segredo.
- `cofre-portatil.ps1` (pwsh 7): AES-256-GCM, chave por PBKDF2-SHA256 (600.000 iterações) de uma **senha mestra ≥16
  caracteres que só o proprietário digita** (`-Exportar [-IncluirTodos]`, `-Verificar`, `-Restaurar`). Autoteste com dados
  fictícios: ida e volta idêntica, adulteração e senha errada detectadas. Nenhum cofre real foi exportado ainda: o
  proprietário precisa rodar `-Exportar` (ideal com `-IncluirTodos`, cobrindo também os 34 segredos de portal/sistema do
  backup de 25/11), guardar o `.enc` fora do PC e a senha em local separado. DPAPI existente é preservado; `-Restaurar`
  copia o cofre local antes de sobrescrever.

---

## Atualização 09/12/2026 (6) — Worker PUBLICADO e homologado (entrega desativada ao final)

Autorizado pelo proprietário; somente o Worker foi tocado (Vercel, DNS, banco e demais recursos Cloudflare intactos; nenhuma
edição modificada; sem contratação, plano Workers Free).

- **Subdomínio registrado:** `altnix.workers.dev` (conta suporte@altnix.com.br). **URL definitiva do Worker:**
  `https://jornalir-edition-delivery.altnix.workers.dev`.
- **Publicação:** versão inicial `91316cb1…` com `DELIVERY_ENABLED=false`, `ADMIN_DELIVERY_ENABLED=false`,
  `RATE_LIMITER_REQUIRED=true`, bindings `EDITIONS`→`jornal-ir-edicoes` e `RATE_LIMITER` 120/60 s (namespace 70012);
  secrets `ADMIN_DELIVERY_SECRET` e `SUPABASE_ANON_KEY` cadastrados (listagem mostra só nome/tipo).
- **TLS do endereço novo** levou ≈2 min para propagar (primeiro smoke falhou com handshake; `/health` passou a 200 na 14ª
  sondagem de 10 s). Não houve alteração de configuração.
- **Smoke fechado:** 9/9 (health, rate limiter presente, admin desligada, OPTIONS não autorizada 403, autorizada 204 com
  eco exato, sem curinga, id inválido 404, GET público 503 falha fechada).
- **Smoke aberto** (janela com `DELIVERY_ENABLED=true`, versão `bb35390d…`): 17/17 — capa 206 (227.782 B), PDF 206
  `bytes 0-524287/5852712` (bloco de 512 KiB, `%PDF-`), CORS eco exato, ETag, HEAD 200, `If-None-Match` 304, Range
  múltiplo 416, edição inexistente 404. 11 requisições, 752.144 B recebidos, sem rajada.
- **Rollback:** versão `4f437c3f…` (100%) com `DELIVERY_ENABLED=false`/`ADMIN_DELIVERY_ENABLED=false`; `/health` e GET
  público (503) confirmados. Bucket intacto: 996 objetos, 3,76 GB.
- **PENDENTE de homologação real:** teste negativo de edição **retirada/agendada com PDF no R2** (não existe caso real no
  Supabase; coberto apenas pelos testes locais). Também pendentes: rota administrativa (`/admin/editions/…`) após o IR
  Controle receber o segredo; ativação definitiva; variáveis do IR Controle/Portal (etapa 6 do roteiro, ação remota na
  Vercel); `wrangler logout` ao encerrar a homologação.

---

## Atualização 09/12/2026 (7) — domínio, segredo administrativo e conferências pós-recuperação

Contexto: o ChatGPT concluiu 48 correções nas variáveis da Vercel nova (23 `True` corrigidos, 6 vazias recuperadas, 17 flags
vazias definidas como `false`, `EDITION_ASSET_BASE_URL` no IR Controle e no Portal, 4 flags P0 `false`). Aqui, sem deploy,
push, migration, contratação ou alteração de outros domínios, e flags de automação e entrega do Worker **não** reativadas.

1. **Domínio:** `jornalir.vercel.app` adicionado ao projeto `jornalir` (`prj_qsiY1vywYkv5EKEVDlfZTMcb0k29`, equipe
   `jornal-ir`) via API; `verified: true`, sem redirecionamento. O projeto agora tem `jornalir.vercel.app` e
   `jornalir-one.vercel.app`. Sem deploy: o endereço só responde após a publicação controlada do Portal.
2. **Segredo administrativo:** `EDITION_ADMIN_DELIVERY_SECRET` cadastrada no IR Controle (Production, tipo sensível),
   lida do cofre `worker-edicoes.env.dpapi` (`ADMIN_DELIVERY_SECRET`, 64 caracteres) e enviada por stdin sem newline e sem
   impressão. Não é legível de volta; a confirmação de igualdade com o Worker virá do teste administrativo.
3. **Sensíveis (56 = 55 do ChatGPT + a nova):** não comparáveis com o remoto. Cobertura local por hash: 16 com duas ou mais
   origens locais que concordam (nenhuma divergência), 24 com uma origem local, 16 sem origem local. **Sem origem local:**
   Informativo (`ALTNIX_CADASTRO_INTENT_HMAC_SECRET`, `ALTNIX_CLIENT_SYNC_SECRET`, `ALTNIX_CLIENT_WRITE_SECRET`,
   `ASAAS_API_KEY`, `ASAAS_ENV`, `ASAAS_WEBHOOK_TOKEN`, `BUNNY_STREAM_API_KEY`, `BUNNY_STREAM_CDN_HOST`,
   `BUNNY_STREAM_LIBRARY_ID`, `JORNALIR_SERVICE_AUTH_WRITE_SECRET`, `PORTAL_OTP_PEPPER`); IR Controle
   (`ALTNIX_CLIENT_SYNC_SECRET`, `ALTNIX_CLIENT_WRITE_SECRET`, `CREDENTIAL_ALERTS_TELEGRAM_ENABLED`,
   `JORNALIR_SERVICE_AUTH_WRITE_SECRET`; `EDITION_ADMIN_DELIVERY_SECRET` está no cofre do Worker com outro nome).
   Nenhuma credencial foi substituída por valor presumido. Esses 16 só se confirmam com a origem (conta antiga) ou por teste de
   runtime após a publicação.
4. **`NEXT_PUBLIC` x prebuilts:** todas as variáveis `NEXT_PUBLIC` legíveis do remoto corrigido estão embutidas nos
   artefatos (IR Controle, Informativo, Portal, Platform): **nenhum rebuild necessário**. Valores legíveis do remoto: 0 `True`
   e 0 vazios fora de flags `*_ENABLED`; `NEXT_PUBLIC_JORNALIR_CADASTRO_READ_ENABLED` agora `false` (build tem vazio:
   comportamento idêntico, recurso desligado). `NEXT_PUBLIC_SUPABASE_URL`/`ANON_KEY` do Informativo são sensíveis; o valor da
   origem local é o embutido. Usadas no código e **ausentes do remoto** (e dos `.env.local`): IR Controle
   `NEXT_PUBLIC_AGENDA_SIGNAL_MODE`, `NEXT_PUBLIC_BELL_SIGNAL_MODE`, `NEXT_PUBLIC_GOOGLE_SIGNATURE_CLIENT_ID`,
   `NEXT_PUBLIC_SISTEMA_URL`; Portal `NEXT_PUBLIC_NOTIFICATIONS_GATEWAY_URL`, `NEXT_PUBLIC_PUSH_GATEWAY_URL`,
   `NEXT_PUBLIC_SITE_URL` (usam padrão no código). Conferir na Vercel antiga se existiam; se existiam, exigem rebuild.

**Incidente de manuseio (09/12):** um erro do meu script de verificação (função `H` colidiu com o alias `h` do PowerShell)
imprimiu na saída da sessão o valor de um segredo, que parece ser o token de bot do Telegram do backup do IR Controle
(`AGENDA_TELEGRAM_BOT_TOKEN`). O valor não foi gravado em arquivo nem neste documento. Recomenda-se rotacionar esse token
(BotFather) e atualizar o cofre e a Vercel. Snapshots temporários com valores foram apagados.

**Pendente:** teste administrativo do Worker; ativar `ADMIN_DELIVERY_ENABLED`/`DELIVERY_ENABLED` somente depois; publicação
dos projetos; `wrangler logout` ao fim; backup portátil real (`cofre-portatil.ps1 -Exportar -IncluirTodos`).

---

## Atualização 09/12/2026 (8) — decisões após conferência na Vercel antiga

- **`NEXT_PUBLIC` ausentes (7):** o ChatGPT confirmou na Vercel antiga que nenhuma estava cadastrada (IR Controle:
  `AGENDA_SIGNAL_MODE`, `BELL_SIGNAL_MODE`, `GOOGLE_SIGNATURE_CLIENT_ID`, `SISTEMA_URL`; Portal: `NOTIFICATIONS_GATEWAY_URL`,
  `PUSH_GATEWAY_URL`, `SITE_URL`). Decisão do proprietário: manter os comportamentos padrão do código; **não criar** as
  variáveis e **não refazer** builds. Pendência encerrada sem ação.
- **PENDENTE — rotação do token `AGENDA_TELEGRAM_BOT_TOKEN`:** o valor foi exposto na saída de uma sessão de trabalho em
  09/12/2026 (falha de script, sem gravação em arquivo). O proprietário fará a rotação pelo BotFather. Até lá, **manter os
  envios automáticos para Telegram desativados** (flags de automação permanecem `false`; não reativar). Depois da
  rotação: atualizar `AGENDA_TELEGRAM_BOT_TOKEN` no cofre `sistema.env.dpapi`, no `.env.local` do IR Controle e na Vercel
  (`jornalir-sistema`, Production, tipo sensível), e só então decidir a reativação. Conferir também se o mesmo token é
  usado em outro ponto (ex.: `TELEGRAM_BOT_TOKEN` do Informativo) e rotacionar junto se for o mesmo bot.
- **Preservados:** quatro prebuilts, domínio `jornalir.vercel.app` no projeto `jornalir`, Worker com as duas flags
  desativadas. Sessão `wrangler` mantida até o teste administrativo. Sem deploy.

---

## Atualização 09/12/2026 (9) — homologação administrativa do Worker e mapa do Telegram

### Homologação administrativa (concluída; entregas desligadas ao final)

Capacidade emitida pelo código real do IR Controle (`handleEditionDirectDeliveryRequest` em
`apps/sistema/src/lib/editorial/editionDirectDelivery.ts`, mesmo `EDITION_ADMIN_DELIVERY_SECRET` do cofre). A verificação de
permissão foi **simulada** (`checkPermission`); a lógica real de negação foi exercida (403 sem URL), mas o login real de
staff não foi usado, pois o IR Controle não está publicado. Janela com `ADMIN_DELIVERY_ENABLED=true` (versão `563cdd46…`),
`DELIVERY_ENABLED=false` o tempo todo; rollback no `finally` (versão `a49ba5cf…`) confirmado em `/health`
(`publicDelivery=false`, `adminDelivery=false`, `rateLimiter=true`).

**22/22 verificações, 13 requisições, 524.288 B (um bloco de PDF):** negação sem permissão 403; URL emitida aponta para o
Worker (`workers.dev`), não para a Vercel; token opaco (chave do objeto R2 não aparece em claro); 206 `bytes
0-524287/5852712` com `%PDF-`; resposta com `server: cloudflare` e `cf-ray`, sem `x-vercel-*` (bytes entregues direto
pelo Worker); CORS com eco exato de `https://controle.altnix.com.br`, sem curinga; `Cache-Control: private, no-store`;
nenhuma chave/endpoint R2 nos cabeçalhos (inclusive nas respostas de erro); HEAD 200; Range múltiplo 416; OPTIONS
autorizado 204 e de origem estranha 403; token adulterado, de outra edição, sem token, sem `expires`, expirado, com
validade acima do teto e assinado com outro segredo → todos 404. Nenhuma edição, banco ou credencial alterados.
**Pendente:** teste administrativo com login real de staff, após a publicação do IR Controle, e o teste negativo de edição
retirada/agendada com PDF no R2 (sem caso real).

### Mapa do Telegram (somente arquivos, nomes e correspondências; nenhum token impresso)

Varredura de `.env*` e cofres `.dpapi` (backups incluídos) em Jornal IR/Site-sistema, Informativo, Platform e pastas
auxiliares. **Nenhum cofre DPAPI contém variável Telegram** (conforme o inventário de 25/11, estavam pendentes); a
Platform não tem. Ocorrências em 2 arquivos físicos:
- `Informativo Regional\Site-sistema\apps\sistema\.env.local` (IR Controle): `AGENDA_TELEGRAM_BOT_TOKEN`,
  `AGENDA_TELEGRAM_GROUP_CHAT_ID` (com valor); `FINANCE_TELEGRAM_BOT_TOKEN`, `FINANCE_TELEGRAM_CHAT_ID` (vazios);
  `FINANCE_TELEGRAM_ENABLED`, `SITE_REQUEST_TELEGRAM_ENABLED` (booleanas). A pasta
  `…\_worktrees\jornalir-p0-transfer-20261208\node_modules.pre-recovery-junction-20261208\@ir\sistema` é uma **junção**
  para a mesma pasta (mesmo arquivo físico, sem cópia).
- `Altnix Informativo\altnix-informativo\dashboard-next\.env.local` (Informativo): `TELEGRAM_BOT_TOKEN`,
  `TELEGRAM_CHAT_ID`.
- O código do IR Controle também lê `CONTRACTS_TELEGRAM_BOT_TOKEN`/`CONTRACTS_TELEGRAM_CHAT_ID`, inexistentes em todos os
  arquivos locais.

**Correspondências por hash:** são **dois bots diferentes**. `AGENDA_TELEGRAM_BOT_TOKEN` (IR Controle) e
`TELEGRAM_BOT_TOKEN` (Informativo) não compartilham token nem bot, e os chats também diferem. Portanto a rotação do token
exposto (`AGENDA_TELEGRAM_BOT_TOKEN`, IR Controle; atribuição por ordem de execução do script e pelo mapa acima) **não
afeta** o bot do Informativo. Onde o token exposto está armazenado: `Site-sistema\apps\sistema\.env.local` e na Vercel
nova (`jornalir-sistema`, sensível); não está em nenhum cofre DPAPI. Após a rotação: atualizar esses dois pontos e,
opcionalmente, incluir no cofre `sistema.env.dpapi`.

---

## Atualização 09/12/2026 (10) — IR Controle: deploy de homologação (sem domínio)

- **Deploy:** `vercel deploy --prebuilt --prod --skip-domain` a partir de `ir-controle-prebuilt-20261208`, conta
  `altnixfinanceiro-4475`, equipe `jornal-ir`, projeto `jornalir-sistema` (`prj_siNVSSDJgk6AFmaKYj3zIBKZLwyL`), sem
  recompilar. Deployment `dpl_4nodGdb567emjkePmMbgfSJbeGPT`, status **READY** em 29 s, target `production`, 1.531 arquivos
  (19,2 MB enviados), 2 vCPU/8 GiB plano padrão, duração faturável 1 min. Sem erro de plano ou faturamento; nada alterado
  em conta, plano ou faturamento.
- **URL temporária:** `https://jornalir-sistema-qbc9o6iud-jornal-ir.vercel.app` (Deployment Protection / Vercel
  Authentication ativa; acesso por `vercel curl --deployment <URL>` com `-Q /vercel-auth`, que reutiliza o bypass de
  automação **já existente** no projeto; nenhuma configuração de proteção foi criada ou alterada).
- **Domínios:** o projeto continua só com `jornalir-sistema-phi.vercel.app`; `controle.altnix.com.br` **não** foi atribuído
  nem alterado (domínio, DNS e webhooks seguem no ambiente antigo).
- **Smoke (somente GET, sem cobranças, webhooks ou notificações):** `/` 307→`/sistema`; `/login` 200 (título "JornalIR |
  Sistema interno", sem erros de aplicação); `/manifest.webmanifest` 200; `/sistema`, `/sistema/financeiro` e `/tv` 307→`/login?erro=sessao` (sessão
  exigida); `/pre-cadastro` 404 (rota exige parâmetro), `/api/sistema` 404 e rota inexistente 404. Sem crons no projeto.
- **Estado preservado:** Worker com `DELIVERY_ENABLED=false` e `ADMIN_DELIVERY_ENABLED=false`; flags de automação `false`;
  envios de Telegram desativados até a rotação do token da agenda.
- **Pendente:** teste com **login real de staff** (abrir a URL temporária autenticado na Vercel e entrar no IR Controle)
  para validar permissões, Supabase em runtime, as 16 variáveis sensíveis sem origem local e o teste administrativo do
  Worker (exige abrir `ADMIN_DELIVERY_ENABLED` em nova janela controlada); promoção para `controle.altnix.com.br` e ajuste
  de webhooks (Asaas, Resend, WhatsApp) somente com decisão separada.

---

## Atualização 09/12/2026 (11) — Altnix Informativo: deploy de homologação (sem domínio, sem crons)

- **Identidade:** conta `altnixfinanceiro-4475`, equipe `jornal-ir`, projeto `altnix-informativo`
  (`prj_BmXkr3NFE7fJvl2JfmEM0fp9cmTz`). Deploy `--prebuilt --prod --skip-domain` a partir de
  `informativo-prebuilt-20261208`, sem recompilar: `dpl_3XRAaBJ5PHDMM5ptnmoMJojzRwau`, **READY** em 25 s, target
  `production`. URL temporária: `https://altnix-informativo-1nhs54t08-jornal-ir.vercel.app` (Deployment Protection ativa;
  acesso por `vercel curl --deployment`, reutilizando o bypass de automação já existente).
- **Crons (duplicidade impedida):** o artefato tem 2 crons (`/api/internal/billing/reconcile` 03:15 e
  `/api/internal/media/expire` 03:20), que rodariam contra o mesmo Supabase do ambiente antigo. Implantado com a cópia do
  `.vercel/output/config.json` **sem a chave `crons`** (nenhuma recompilação); o original foi restaurado e confere por hash
  (backup em `/workspace/.vercel/config.com-crons.json.orig`). Verificado na Vercel: o deployment e o projeto não têm crons
  registrados. **Para ativar depois:** primeiro desativar os mesmos crons no projeto/conta antigos, depois redeployar o
  prebuilt com a `config.json` original (com crons), em decisão separada.
- **Domínios:** `painel.altnix.com.br` e `cliente.altnix.com.br` não foram tocados; o projeto continua só com
  `altnix-informativo-navy.vercel.app` (provisório).
- **Automações:** flags de automação confirmadas `false` no remoto (`ALTNIX_CLIENT_CREATE/SYNC/WRITE_ENABLED`,
  `JORNALIR_FINANCE_BRIDGE_READ_ENABLED`, `JORNALIR_OPERATIONAL_DELIVERY_ENABLED`, `JORNALIR_SERVICE_AUTH_WRITE_ENABLED`,
  `NEXT_PUBLIC_JORNALIR_CADASTRO_READ_ENABLED`).
- **Smoke (somente GET; sem rotas internas, cron, OTP, ativação de dispositivo ou webhooks; nada de cobranças,
  mensagens ou notificações):** `/` 200 (título "Altnix Informativo", sem erro de aplicação nem `"True"`), `/screens` 200,
  `/playlists` 200, `/api/public/login-showcase` 200 (JSON), `/cliente` 404 e rota inexistente 404 (o portal do cliente
  depende do host `cliente.`).
- **Pendente:** teste com login real e as 11 variáveis sensíveis do Informativo sem origem local, em runtime; promoção
  para os domínios, ajuste de webhooks e ativação dos crons só com decisão separada.

---

## Atualização 09/12/2026 (12) — Portal Jornal IR: deploy de homologação (sem domínio)

- **Identidade e deploy:** conta `altnixfinanceiro-4475`, equipe `jornal-ir`, projeto `jornalir`
  (`prj_qsiY1vywYkv5EKEVDlfZTMcb0k29`). `--prebuilt --prod --skip-domain` a partir de `portal-prebuilt-20261208` (correções
  P0 de consumo), sem recompilar: `dpl_AMqxmhnrfUZwxQQRRq4Kjse7NjgK`, **READY** em 17 s. URL temporária:
  `https://jornalir-5cot50ouu-jornal-ir.vercel.app` (Deployment Protection ativa; `vercel curl --deployment`). Sem crons.
- **Domínios preservados:** `jornalir.vercel.app` e `jornalir-one.vercel.app` continuam vinculados ao projeto (nenhuma
  alteração; `--skip-domain` não reatribui domínios).
- **Flags no remoto durante a implantação:** `JORNAL_ONLINE_ENABLED=false`, `EDITION_VERCEL_PROXY_ENABLED=false`,
  `JORNAL_ONLINE_LEGACY_DRIVE_PROXY_ENABLED=false`; `EDITION_ASSET_BASE_URL` aponta para o Worker. Worker com
  `DELIVERY_ENABLED=false` e `ADMIN_DELIVERY_ENABLED=false`.
- **Smoke (somente GET):** `/` 200 ("Informativo Regional"), `/noticias`, `/materias`, `/busca`, `/sobre`, `/contato`,
  `/aplicativo`, `/jornal-online` 200; uma matéria real 200; `/editoria` e rota inexistente 404. Imagens: a home referencia o
  R2 público (`pub-….r2.dev`, 50 ocorrências); uma imagem real respondeu 200 `image/webp` (60 KB) **direto do R2/Cloudflare,
  sem passar pela Vercel**.
- **Sem retorno ao proxy pesado:** com as flags `false`, as rotas legadas falham fechadas, sem bytes:
  `/api/jornal-online/editions/<id>/pdf` e `/cover` 503 (67 B), `/api/jornal-online/editions` 503, `drive-file` 503 (47 B).
  A rota `/api/jornal-online/drive` devolve só metadados (7 itens do acervo histórico com links diretos do Google Drive,
  2,2 KB), sem transferir PDF pela Vercel. A requisição de PDF usou limite de bytes (`-r 0-1023`, `--max-filesize`).
- **Pendente (etapa final):** ativação do Worker (`DELIVERY_ENABLED`) e do Jornal Online, atribuição de domínios, teste com
  login/uso real e as variáveis sensíveis do Portal em runtime (`R2_EDITIONS_*`); Platform ainda não implantada.

---

## Atualização 09/12/2026 (13) — Altnix Platform: deploy de homologação (sem domínio, sem cron)

- **Identidade e deploy:** conta `altnixfinanceiro-4475`, equipe `jornal-ir`, projeto `altnix-platform`
  (`prj_vZW523dMznOBS9PdMCqILkWoW1N1`). `--prebuilt --prod --skip-domain` a partir de `platform-prebuilt-20261208`
  (commit `3491c2df`, versão 0.3.9, build com `NEXT_PUBLIC_*` corrigidas), sem recompilar:
  `dpl_BshWkgtNtHRctZhxizfh8XGaXZLF`, **READY** em 13 s. URL temporária:
  `https://altnix-platform-evg8ki2jj-jornal-ir.vercel.app` (Deployment Protection ativa; `vercel curl --deployment`).
- **Cron:** o artefato tem `/api/internal/media/purge` (03:30), que duplicaria a purga de mídia do projeto antigo. Implantado
  com a cópia do `config.json` **sem a chave `crons`**; original restaurado (confere por hash; backup em
  `/workspace/.vercel/config.com-cron.json.orig`). Verificado: o deployment não tem crons registrados. Para ativar depois:
  desativar o cron no projeto antigo e redeployar o prebuilt com o `config.json` original.
- **Domínio:** `app.altnix.com.br` não foi alterado; o projeto continua só com `altnix-platform-mu.vercel.app`.
- **Smoke (somente GET; sem rotas internas, cron, dispositivo ou escrita):** `/login` 200 (título "Altnix Platform", sem erro
  de aplicação nem `"True"`), `/esqueci-senha` 200, `/api/version` 200 (`0.3.9`); `/`, `/resumo`, `/midias`, `/telas` e
  rota inexistente 307 → `/login?...reason=session_expired` (sessão exigida). Sem coleta de localização (Platform não coleta).
- **Pendente:** teste com login real e as 4 variáveis sensíveis da Platform em runtime (`CRON_SECRET`,
  `PLATFORM_CRON_SECRET`, `PLATFORM_SESSION_COOKIE_NAME`, `PLATFORM_SUPABASE_SECRET_KEY`; todas com uma origem local);
  recuperação de senha em produção só depois da atribuição do domínio `app.altnix.com.br` (o link embute essa URL).
- **Etapa final (a decidir):** atribuição de domínios, ativação do Worker e do Jornal Online, ativação dos crons do
  Informativo e da Platform após desativar os do ambiente antigo, e `wrangler logout`.

---

## Atualização 09/12/2026 (14) — domínios e promoção: Portal no ar; três projetos aguardam TXT

- **DNS (Cloudflare, conferido):** CNAMEs corretos para os alvos individuais da Vercel: `controle` → `888d2762…vercel-dns-017.com`,
  `painel` e `cliente` → `e8d5b088…vercel-dns-017.com` (mesmo projeto), `app` → `52dcbc7b…vercel-dns-017.com`.
  `/v6/domains/<host>/config`: `misconfigured=false`, `configuredBy=CNAME`, sem conflitos.
- **Vinculação:** `controle.altnix.com.br` → `jornalir-sistema`; `painel.` e `cliente.altnix.com.br` → `altnix-informativo`;
  `app.altnix.com.br` → `altnix-platform`. Adicionados ao projeto correto, porém **`verified=false`** nos quatro:
  a Vercel exige **TXT novo** (a verificação existente em `_vercel.altnix.com.br` pertence à equipe antiga e **deve ser
  mantida** até o corte; TXTs podem coexistir no mesmo nome).
- **TXT a criar na Cloudflare** (tipo TXT, nome `_vercel.altnix.com.br`; valores públicos de desafio DNS, não segredos):
  - `vc-domain-verify=controle.altnix.com.br,36a3629f5f9433565734`
  - `vc-domain-verify=painel.altnix.com.br,9a02b12469651b06a44f`
  - `vc-domain-verify=cliente.altnix.com.br,b0afe27203935317582a`
  - `vc-domain-verify=app.altnix.com.br,a67899d18b93638e5392`
  Depois: `POST /v9/projects/<id>/domains/<host>/verify` e `vercel promote` do deployment homologado de cada projeto
  (ordem: IR Controle `dpl_4nodGdb567emjkePmMbgfSJbeGPT`, Informativo `dpl_3XRAaBJ5PHDMM5ptnmoMJojzRwau`, Platform
  `dpl_BshWkgtNtHRctZhxizfh8XGaXZLF`). Nada disso foi promovido: sem verificação o domínio não pode ser atribuído, e
  contornar isso não é possível nem desejável.
- **Portal promovido (sem dependência de TXT):** `vercel promote` de `dpl_AMqxmhnrfUZwxQQRRq4Kjse7NjgK` → `jornalir.vercel.app`
  e `jornalir-one.vercel.app` já servem o novo portal (`aliasAssigned=true`). Verificação pública: `/`, `/noticias`,
  `/materias`, `/jornal-online` 200 ("Informativo Regional"); proxy legado de PDF segue fechado
  (`/api/jornal-online/editions/<id>/pdf` e `drive-file` 503, 67 e 47 B); Worker `publicDelivery=false`,
  `adminDelivery=false`. Sem recompilação, sem crons, sem alteração de faturamento.
- **Crons não ativados** (Informativo e Platform continuam sem cron até desativar os do ambiente antigo).

---

## Atualização 09/12/2026 (15) — domínios definitivos: IR Controle, Informativo e Platform promovidos

- **Sessão da Vercel renovada:** a sessão `altnixfinanceiro-4475` nos contêineres foi recusada pela Vercel (`The specified token is not
  valid`, 403 nas quatro chamadas), embora o `auth.json` ainda não tivesse expirado localmente (revogação do lado do servidor;
  provável efeito de login paralelo/rotação de token). Nenhuma promoção foi tentada com o token inválido. Novo login por código
  de dispositivo autorizado pelo proprietário (conta `altnixfinanceiro@gmail.com`, equipe `jornal-ir`, plano **hobby**). O
  `auth.json` do host `%USERPROFILE%\.vercel-jornal-ir` foi atualizado; as demais sessões compartilham esse diretório.
- **Domínios:** `verified=true` para `controle.altnix.com.br`, `painel.altnix.com.br`, `cliente.altnix.com.br` e
  `app.altnix.com.br` (TXT criados pelo proprietário e conferidos pelo ChatGPT).
- **Promoções (sem recompilar, sem DNS, sem faturamento, sem crons):** IR Controle `dpl_4nodGdb567emjkePmMbgfSJbeGPT`;
  Informativo `dpl_3XRAaBJ5PHDMM5ptnmoMJojzRwau`; Platform `dpl_BshWkgtNtHRctZhxizfh8XGaXZLF`. Portal já promovido
  (`dpl_AMqxmhnrfUZwxQQRRq4Kjse7NjgK`, `jornalir.vercel.app`).
- **Verificação pelos endereços definitivos (somente GET):** `controle.` `/login` 200 ("JornalIR | Sistema interno"), manifest 200,
  `/sistema` 307 → login (sessão), rota inexistente 404; `painel.` `/` 200 ("Altnix Informativo"), `/screens` 200,
  `/api/public/login-showcase` 200; `cliente.` `/` 200 (`/login` 404, como no deployment de homologação); `app.` `/login`,
  `/esqueci-senha`, `/api/version` (0.3.9) 200 e `/resumo` 307 → login. TLS Let's Encrypt válido nos quatro (até fev/mar 2027).
- **Estado:** crons **não ativados** (Informativo e Platform seguem sem cron); flags de automação e de entrega do Worker
  `false`; Jornal Online desligado; Telegram da agenda desativado até a rotação do token.
- **Pendente:** testes com login real nos quatro (permissões, Supabase, variáveis sensíveis em runtime); teste administrativo do
  Worker com login real de staff; ativação do Worker/Jornal Online; ajuste de webhooks (Asaas, Resend, WhatsApp); crons após
  desativar os do ambiente antigo; backup portátil; rotação do token do Telegram; `wrangler logout`; **plano Hobby da Vercel** a
  resolver antes de uso comercial.

## (16) Notificacoes Telegram pos-migracao - diagnostico (09/12/2026, nada aplicado)
- Sonda sem credencial nos dominios definitivos: painel.altnix.com.br monitor/screens e presentation-readings = 401; controle.altnix.com.br cron/agenda-telegram, push, native-push = 401. As rotas EXISTEM e os dominios estao ativos; 401 sem token e o comportamento esperado.
- 402 (DEPLOYMENT_DISABLED): causa documentada em docs/monitoramento-telas.md (incidente 26/11): Vault `screen_monitor_url` apontava ao alias antigo da Vercel. Correcao: so o endereco no Vault para https://painel.altnix.com.br/api/internal/monitor/screens (mesmo segredo).
- 404: nao reproduzido nas rotas atuais; provavel janela em que o dominio nao estava ligado ao projeto novo (antes das promocoes). Confirmar pelas ultimas linhas de net._http_response apos a proxima execucao.
- 401 recorrente apos migracao: CRON_SECRET do Vault (`screen_monitor_cron_secret`, `agenda_telegram_cron_secret`) diferente do CRON_SECRET (variavel sensivel) da Vercel nova. Valores nao legiveis daqui; comparar por hash dentro do Supabase/Vercel pelo proprietario/ChatGPT, sem imprimir.
- Telegram: Informativo usa TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID (sem eles notifyTelegram devolve not_configured, silencioso). Agenda usa AGENDA_TELEGRAM_BOT_TOKEN/GROUP_CHAT_ID (503 se faltar); token exposto NAO reativar antes da rotacao. Push web exige PUSH_VAPID_*; push nativo exige NATIVE_FCM_DELIVERY_ENABLED=true (flag que ChatGPT pode ter deixado false).
- Soneca: as funcoes SQL atuais chamam a Vercel incondicionalmente (5 min e 1 min). Rascunho de gate leve no proprio Supabase: docs/RASCUNHO-TELEGRAM-GATES-SONECA-20261209.sql (sem cron novo, tolerancia 720 s preservada, prevencao de duplicidade pelas leases/UNIQUE existentes).

## 17. Manifesto dos dispositivos: 503 corrigido (09/12/2026)

- **Sintoma:** `GET /apk/api/device/manifest` respondia 503 (`stage: auth`, `code: unknown`) em painel e cliente.
  Falha de exceção/configuração, não de consulta (sem código PostgREST).
- **Correção:** `SUPABASE_SERVICE_ROLE_KEY` (sensível), `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  recriadas em Production a partir do `.env.local` validado (valores não impressos; as duas públicas como Config, pois o CLI
  recusa `NEXT_PUBLIC_*` como segredo; anon gravada via API). Cópias de Preview removidas (previews desativados).
  Platform não alterada. O valor exato defeituoso (chave ou URL) não foi isolado: variáveis sensíveis são ilegíveis.
- **Deploy:** prebuilt de diagnóstico, crons removidos, `--skip-domain`; token inválido => 401; promovido
  `dpl_GeX2qCmeKcMaaZboGwyTUKAzu7sw`. Painel e cliente => 401 estável.
- **Diagnóstico sanitizado** (commit local `cd7d1692`, branch `fix/manifest-auth-diag-20261209`, worktree
  `_worktrees/manifest-auth-diag-20261209`, sem push): `lib/supabase-diagnostics.ts` + `offline-manifest-loader.ts` + log
  da rota. Sem valores, chaves nem token de dispositivo. **Deve ser preservado na integração do Analyzer** (o Analyzer
  parte de `origin/main`, que ainda não o contém): integrar este commit antes/junto, sem conflito esperado (arquivos distintos
  dos 46 do patch do hub, salvo `offline-manifest-loader.ts`/`manifest/route.ts` se forem tocados).
- **Dispositivos:** TV Jornal comunica (sync após a promoção). TB20-001 e BOX002 sem contato há ~21 h e Box Painel 001
  há ~49 dias; sem requisição ao manifesto até a verificação. Não forçados. Moldura (`display_frame`) está habilitada no
  banco; entrega ao TB20 pendente de ele buscar o manifesto.
- **Monitor de conectividade NÃO foi resolvido por essa correção:** o pg_cron chega a `painel.altnix.com.br` a cada 5 min
  (`/api/internal/monitor/screens`), mas recebe **401**. URL do Vault está correta; falta **paridade de `CRON_SECRET`**
  entre Vault (`screen_monitor_cron_secret`) e Vercel. Correção pendente de autorização (comparar por hash e alinhar um
  lado; ver seção 16 e `RASCUNHO-TELEGRAM-GATES-SONECA-20261209.sql`). O mesmo vale para os demais crons que usam o segredo.

## 18. Confirmação do TB20 e diagnóstico do CRON_SECRET (09/12/2026)

- **TB20:** o proprietário confirmou que a moldura voltou a aparecer. Comunicação e entrega de configurações restabelecidas
  nesse aparelho (BOX002 e Box Painel 001 sem confirmação).
- **Crons do Supabase (pg_cron), todos ativos, sem mudança:** monitor de telas (5 min), media-expiry (5 min, com gate),
  expire-pending-payments (5 min, SQL interno, sem HTTP), holiday-check (diário), equipment-master-sync-retry (15 min),
  shared-live-refresh (hora cheia), presentation-readings. Sonda em `net._http_response` (últimas 3 h): 40x `401 unauthorized`
  (monitor e leituras) e 12x `401 invalid admin bearer token` (equipment-master-sync, guarda diferente).
- **Vault:** `screen_monitor_cron_secret` e `presentation_readings_monitor_secret` têm o mesmo hash (`6c1a978e4bde`, 32
  chars); as funções `invoke_*` reutilizam esse segredo. `agenda_telegram_cron_secret` não existe no Vault.
- **CRON_SECRET da Vercel (Production, sensível, criado 08/12 22:49Z):** valor ilegível (API não devolve). Testei por HTTP as
  três únicas origens locais (hashes `6c1a978e4bde`, `3930fb7a9a99` [11 chars], `c8f491f3696b` [64, Platform]) contra
  `/api/internal/holidays/check`: **todas 401**. O valor efetivo NÃO foi confirmado.
- **Decisão:** por instrução do proprietário, o Vault não foi alterado por tentativa. Nenhum deploy, nenhum cron novo.
  Sem envios do Telegram de conectividade no momento (todas as chamadas 401), logo sem duplicidade.
- **Opções para destravar (aguardam decisão):** (A) gravar na Vercel `CRON_SECRET` = valor do Vault (hash `6c1a…`, que também
  é o do `.env.local` do Informativo) e fazer novo deploy prebuilt, preservando o valor anterior desconhecido (não é possível
  salvá-lo: ilegível; o rollback é recriar a variável); (B) o proprietário informa a origem do valor que ChatGPT gravou
  em 08/12 para alinhar o Vault sem deploy. Depois, validar na próxima execução natural (`net._http_response` = 200).

## 19. Crons e Telegram do Informativo restaurados (09/12/2026)

- Opção A executada: `CRON_SECRET` (valor do Vault, hash `6c1a978e4bde`, idêntico ao `.env.local` original),
  `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` (somente do `.env.local` da pasta original `dashboard-next`; token validado por
  getMe e chat por getChat = grupo, sem envio) recriados como sensíveis em Production. Vault não alterado.
- `equipment-master-sync` "invalid admin bearer token" era o fallback do mesmo `CRON_SECRET`. Depois dele, `Invalid URL`:
  `PLATFORM_SUPABASE_URL` malformada na Vercel (`new URL()` em `lib/platform-admin/client.ts`). URL e
  `PLATFORM_SUPABASE_SERVICE_ROLE_KEY` recriadas do `.env.local` (origem fixa no código conferida; chave testada 200).
- Deploys prebuilt sem crons (0 no config), `--skip-domain`, promovido `dpl_JC7emTkAGR8hoiKQh5avgNXdmQba`
  (inclui o diagnóstico do manifesto `cd7d1692`). Rollback: promover `dpl_GeX2qCmeKcMaaZboGwyTUKAzu7sw`.
- Validação natural (`net._http_response`): monitor 200 às 13:50/13:55/14:00/14:10/14:15; equipment-master-sync 200 às 14:15.
  Mensagem de teste do monitor enviada 1x ao grupo (`test_alert_sent`). Todos os aparelhos ativos online (TV Jornal, BOX002,
  TB20-001); sem quedas novas, logo nenhum alerta real de conectividade ainda a confirmar. Box Painel 001 segue offline desde 21/10.
- Pendente: media-expiry (gate sem trabalho), holiday-check (diário 12:00Z, rota testada 200) e shared-live-refresh (:05)
  na próxima execução natural; rotação do `AGENDA_TELEGRAM_BOT_TOKEN` e Analyzer continuam separados.

## 20. Moldura, manifesto e vídeo: deploy consolidado (09/12/2026)

- **Deployment promovido:** `dpl_3ekJUB6xp84uHPzZDCzogW6BFCN7` (`altnix-informativo-hju1wu24q-jornal-ir.vercel.app`), um único build
  prebuilt, crons removidos (0), `--skip-domain` + validação + promoção. Rollback: promover `dpl_JC7emTkAGR8hoiKQh5avgNXdmQba`.
- **Código:** branch local `fix/moldura-fidelidade-20261209` (worktree `_worktrees/moldura-fidelidade-20261209`), sem push:
  `cd7d1692` (diagnóstico do manifesto), `ad992aaa` (moldura), `65127aa8`+`123a5a1a` (diagnóstico CloudConvert),
  `5aabd128` (cherry-pick do `86a06040`: Salvar desativado sem alterações). **Preservar na integração do Analyzer.**
- **Altura da moldura (TB20, 336x672 px, 88,03", 3,36 px/cm):** 10 cm = 33,6 px (5%), 14 cm = 47 px (7%), 20 cm = 67,2 px (10%);
  fórmula do painel = Android. Defeito corrigido: o manifesto offline não levava `screen_size_inches` no `display_frame`, então
  o Android ignorava `height_cm` e usava só `height_percent`; agora a diagonal vai junto quando há `height_cm` (revisão do manifesto muda
  uma vez, só para telas com cm) e o painel grava `height_percent` coerente. Não comprovado qual modo (manifesto/sync) o TB20 usa:
  o proprietário testará 10/14/20 cm no aparelho. Sem atualização de APK.
- **Layout:** área ampliada deixa de ter 132 px fixos (88–360 px, acompanha a faixa); coluna da prévia rola em vez de cortar em
  zoom 100%. Verificado em maquete (Chrome, 1366x768); outras resoluções/celular não testados.
- **CloudConvert:** `CLOUDCONVERT_API_KEY` recriada (sensível) a partir do `.env.local` original (válida: `/users/me` 200, 10 créditos).
  A rota devolve ao admin só status/código do CloudConvert; tamanho e SHA-256 da chave ficam só no log do servidor.
- **Validação pré-promoção:** manifesto token inválido 401; equipment-master sem segredo 401 / com segredo 200; media-optimize sem auth 401;
  build contém `media-optimize failed` e `screen_size_inches` no manifesto. Painel/cliente 401 estável após promoção.

## 21. IR Controle: automações recuperadas (09/12/2026)

- **Causa:** `CRON_SECRET` do `jornalir-sistema` na Vercel nova diferia do Vault do Supabase IR (`iqnzrpdccecgalqboeyf`,
  `agenda_telegram_cron_secret`/`edition_materias_cron_secret`, hash `dc9f09feed`, igual ao `.env.local` original). Todas as rotas
  `/api/cron/*` respondiam 401 mesmo com o segredo correto (sonda em `/api/cron/edition-materias`).
- **Gates e URLs do Supabase IR (inalterados):** as funções `invoke_*` já apontam para `controle.altnix.com.br` e só chamam a Vercel
  com trabalho pendente (agenda, push, matérias, alertas). `social-publications-worker` segue inativo (decisão anterior).
- **Credenciais restauradas** (sensíveis, do `.env.local` original, validadas sem imprimir): `CRON_SECRET`; `FIREBASE_PRIVATE_KEY`
  e `STAFF_FIREBASE_PRIVATE_KEY` (OAuth Google 200); `PUSH_VAPID_PRIVATE_KEY` (par com a pública conferido);
  `SUPABASE_SERVICE_ROLE_KEY` (REST IR 200).
- **Flags** restauradas ao estado documentado em 20/10 (docs `NOTIFICACOES-AUTOMATICAS-EDITORIAL-20261020.md`):
  `NATIVE_FCM_DELIVERY_ENABLED=true`, `NATIVE_FCM_REGISTRATION_ENABLED=true`, `NATIVE_FCM_TEST_SEND_ENABLED=true`.
  Mantidas `false`: `EDITORIAL_PUSH_MANUAL_ENABLED`, `SITE_REQUEST_TELEGRAM_ENABLED`, finanças/ALTNIX/JORNALIR (sem evidência de que devam ligar).
- **Telegram da agenda:** `AGENDA_TELEGRAM_BOT_TOKEN` REMOVIDO da Vercel (token exposto, sem rotação). `AGENDA_TELEGRAM_GROUP_CHAT_ID`
  mantido. A rota continua enviando push web/nativo; a parte Telegram responde 503 interno até o token rotacionado ser cadastrado.
- **Deploy:** `dpl_GWodCqwb7UXyZqY2egkPU9H6zLN8` (mesmo prebuilt, crons 0, `--skip-domain` + validação + promoção). Rollback: promover
  o deployment anterior `jornalir-sistema-qbc9o6iud`. Validado: edition-materias, push, native-push (`enabled:true`), agenda-telegram 200
  com segredo / 401 sem; live `controle.altnix.com.br` 401 / 200.
- **Não probado de propósito:** `credential-alerts` (pode enviar Telegram) e envio real de push (sem evento pendente: `push_work_pending()=false`).
- **Pendente:** rotação do token da agenda pelo proprietário (BotFather) e cadastro do novo valor; validação nas execuções naturais
  quando houver agenda/pauta/push pendente; `CREDENTIAL_ALERTS_TELEGRAM_ENABLED` é sensível/ilegível (não verificado);
  `FINANCE_TELEGRAM_*` vazios no local original (finanças Telegram desligado).

## 22. Jornal Online: ativação controlada (09/12/2026)

- **P0 no IR Controle publicado:** os fontes do container de build do IR (`ir-controle-prebuilt-20261208`) são idênticos (SHA-256) aos do
  worktree P0 (`editionDirectDelivery.ts`, rotas de PDF admin/portal, capa, lista, drive-file, finance-preview) e o `.next` compilado
  contém `EDITION_ADMIN_DELIVERY_SECRET` e `EDITION_ADMIN_VERCEL_PROXY_ENABLED`. Production: proxy admin `false` (entrega direta),
  `EDITION_ASSET_BASE_URL` = Worker. As alterações P0 seguem **sem commit** no worktree.
- **Worker** (`jornalir-edition-delivery.altnix.workers.dev`): estágio 1 `ADMIN_DELIVERY_ENABLED=true` (versão `8fcf19a2`), estágio 2
  `DELIVERY_ENABLED=true` (versão `75f86e8f`, atual). `wrangler.jsonc` atualizado com os dois `true` (backup do anterior no scratchpad).
  Health: `publicDelivery=true`, `adminDelivery=true`, `rateLimiter=true`. Rollback: `DELIVERY_ENABLED`/`ADMIN_DELIVERY_ENABLED` `false` e `wrangler deploy`.
- **Portal (`jornalir`):** `JORNAL_ONLINE_ENABLED=true` em Production (sensível); proxies `EDITION_VERCEL_PROXY_ENABLED` e
  `JORNAL_ONLINE_LEGACY_DRIVE_PROXY_ENABLED` continuam `false`. Mesmo prebuilt, crons 0, `--skip-domain` + validação + promoção:
  `dpl_H6gGQfVZJaFBspH6sqpA2nxEDu76` (rollback: deployment anterior do Portal; ou `JORNAL_ONLINE_ENABLED=false` + redeploy).
- **Verificação mínima (sem repetir os 48 testes):** API de edições 200 com URLs de capa/PDF no host do Worker; proxies legados do
  Portal (`/editions/<id>/pdf`, `/cover`, `drive-file`) respondem 503; capa 206 (`bytes 0-1023/227782`) e PDF 206
  (`bytes 0-1023/5852712`) direto do Worker, `Server: cloudflare`, `CF-RAY`, sem `x-vercel-*`, CORS eco de `jornalir.vercel.app`,
  `ETag`/`Accept-Ranges`; página `/jornal-online` 200. Rota admin do IR sem sessão: 403.
- **Pendente (exige pessoa):** login real de staff em `controle.altnix.com.br` abrindo o PDF de uma edição (não há credencial de teste no
  ambiente); sessão `wrangler` mantida até lá (`wrangler logout` depois); teste negativo de edição retirada/agendada com PDF no R2 (sem caso real).

## 23. Etapa final (2026-12-09): integrações, Analyzer e consolidação

### 23.1 Integrações (somente leitura, sem cobranças nem mensagens)
- Asaas (chave local do IR): `GET /v3/finance/balance` 200; webhooks registrados e ativos, sem interrupção, com token de autenticação: `controle.altnix.com.br/api/integrations/asaas/webhook` e `painel.altnix.com.br/api/webhooks/asaas`.
- WhatsApp Cloud (token e phone id locais do IR): consulta do número 200 (qualidade GREEN).
- Resend: as chaves locais do IR e do Informativo retornam 403 "API key is suspended". Suspensão no provedor; não é corrigível por restauração local. Depende do proprietário (painel do Resend / nova chave).
- Variáveis sensíveis do IR existem na Vercel (Asaas, WhatsApp, Resend webhook, bridge). Valores não são legíveis, então não foram sobrescritos às cegas. Flags de sincronização/escrita entre sistemas seguem `false`.
- Informativo não tem origem local para credenciais Asaas: não foram presumidas.

### 23.2 Analyzer
- Central publicada no Informativo (`dpl_3m74bZQA6nPSweWE8CXZ7Sim5XDC`), migration `20261209120000` aplicada, 4 segredos de ingestão cadastrados, coletores externos desligados, orçamento 10/min, 300/dia, 2 alertas/h, 8/dia.
- Clientes remotos (IR, Portal, Platform, Worker) ainda NÃO integrados: um por vez, após validar a central.

### 23.3 Commits locais (nenhum push)
- Informativo: `fix/manifest-auth-diag-20261209` (cd7d1692), `fix/moldura-fidelidade-20261209` (123a5a1a), `feat/altnix-analyzer-20261209` (27f4f3c5, contém as duas anteriores).
- IR: `incident/p0-fast-origin-transfer-20261208` (8bb1034a, Worker, entrega direta, docs). Restam ~95 arquivos modificados/novos de outros módulos (pré-cadastro, social, push, agenda) não commitados, deliberadamente fora deste commit.

### 23.4 Plano de sincronização com o GitHub (NÃO executado)
1. Informativo: `feat/altnix-analyzer-20261209` está 7 commits à frente de `origin/main`; o `dev/main-novastar-20261127` está ahead 3/behind 59. Enviar a branch do Analyzer como branch própria (`git push origin feat/altnix-analyzer-20261209`) e abrir PR; sem force push nem rebase.
2. IR: enviar `incident/p0-fast-origin-transfer-20261208` como branch própria e abrir PR; resolver os arquivos de outros módulos em commits separados antes.
3. Nenhum push dispara deploy (builds automáticos ignorados). Worktrees e demais branches preservados.

## 24. Integração do Analyzer aos demais sistemas e preparo do GitHub (2026-12-09)
- Branch local `feat/analyzer-clientes-ir-20261209` (commit e6fd8a6e) = P0 (8bb1034a) + docs (794742b0) + clientes remotos do Analyzer no IR Controle (cron/webhooks/integrações), Portal (Jornal Online/revalidar) e Worker (`src/analyzer.mjs`, hook em `index.mjs`). Os 5 arquivos que se sobrepunham ao P0 foram reenvolvidos sobre a versão P0. tsc de `apps/sistema` e `apps/site` sem erros; testes do Worker 12/12.
- Platform: wrappers (claim, sync, status) já estão na branch `feat/altnix-analyzer-20261209` do Informativo.
- NÃO publicado: nenhum deploy do IR, Portal, Platform ou Worker. Cada um exige o segredo `ANALYZER_INGEST_SECRET_*` correspondente no projeto de destino (central já tem os 4), um build/deploy e validação com a central. Ordem sugerida: IR Controle → Portal → Platform → Worker, junto com a próxima publicação necessária de cada um.
- Situação frente ao GitHub (após `git fetch`, sem push): Informativo `feat/altnix-analyzer-20261209` está 9 commits à frente e 0 atrás de `origin/main` (fast-forward). IR: `origin/main` está 2833 commits atrás da nossa linha e tem 1 commit próprio; é necessário decidir merge/PR (não forçar) antes de qualquer push do IR. Preservar `incident/p0-fast-origin-transfer-20261208` e `feat/analyzer-clientes-ir-20261209` como branches próprias.

## 25. Publicação do Analyzer no IR Controle e Portal (09/12/2026)
Aplicado por sobreposição sobre o código em produção (que contém trabalho fora das branches). IR Controle: `jornalir-sistema-pkvjmhow8-jornal-ir.vercel.app` (anterior `...ehxb76qv6...`). Portal: `jornalir-p11asdcpz-jornal-ir.vercel.app` (anterior `...ph7az74g5...`), com a consulta legada ao Drive oculta nas páginas (`NEXT_PUBLIC_JORNAL_LEGACY_DRIVE=1` religa; rota e acervo preservados). Clientes do Analyzer ativos nos dois (`ANALYZER_INGEST_URL`, `ANALYZER_SYSTEM`, `ANALYZER_INGEST_SECRET`). Platform e Worker não publicados. Ver `docs/PACOTE-FINAL-20261210.md` no repositório do Informativo.

## Etapa 10/12 — consolidação, Asaas, agenda (estado)
- GitHub: `origin/main` do Informativo (9a8427f5) e do IR (9a2ae7b0) são ancestrais das branches de consolidação; fast-forward sem force push. Sem workflows com gatilho em `main`; `deploymentEnabled=false` na Vercel. Push à main AGUARDA execução/confirmação do proprietário (bloqueado pelo classificador do Claude Code; varredura de segredos no diff do IR: nenhum segredo real).
- Asaas: credenciais do Informativo mantidas na Vercel; financeiro legado do tenant principal congelado (`jornalir_legacy_finance_allowed=false`). Não reativar.
- Agenda Telegram (IR Supabase iqnzrpdccecgalqboeyf): job pg_cron `agenda-telegram-reminders` ATIVO a cada minuto, mas a função `invoke_agenda_telegram_cron()` só aciona a Vercel se houver lembrete/despacho/push pendente (modo soneca). Última chamada ao worker em 09/12 11:05 UTC retornou 401. `AGENDA_TELEGRAM_BOT_TOKEN` no `.env.local` do IR foi esvaziado (backup local ignorado pelo Git) aguardando novo token do BotFather.
- Banco Informativo: disco 2 GB, banco 1.354 MB, backups diários (7), sem PITR; pg_repack NÃO instalado; compactação NÃO executada.

## 09/12/2026 — Token do Telegram da agenda renovado
- Token antigo revogado no BotFather (getMe = 401). Novo token validado (bot `jornal_ir_agenda_bot`, administrador no supergrupo "Jornal IR | Agenda e Pauta").
- Cofre DPAPI `sistema.env.dpapi` atualizado (backup `.bak`). `AGENDA_TELEGRAM_BOT_TOKEN` cadastrada como sensível em `jornalir-sistema` (produção); antes ausente, o que gerava 503 "Telegram não configurado".
- `CRON_SECRET` local == Vercel (rota responde 200 com o segredo local, 401 sem). Correspondência com o Vault do Supabase (`agenda_telegram_cron_secret`) NÃO verificável por leitura (permissão de decrypt); será confirmada na primeira execução real do cron (net._http_response deve mostrar 200).
- Deploy único `dpl_89vCJVFyMEkaDdBKTLCQnFdzcbnu` (jornalir-sistema-6wyrcg4f0) promovido. Smoke: agenda-telegram 200 com segredo, sem 503; push nativo `enabled:true`; 2 dispositivos. Gates e modo soneca inalterados (job pg_cron continua só chamando a Vercel com trabalho pendente). Bot dos painéis/Analyzer não alterado.
