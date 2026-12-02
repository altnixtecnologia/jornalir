# Preparação para publicação — blocos A, B e C (01/12/2026)

> Somente organização. Nada foi publicado: sem push, deploy, GitHub Actions, migrations em produção, ativação de
> modelos, cobranças ou envios reais. A publicação depende de autorização expressa do proprietário.

## Referências

| O quê | Branch / commit |
| --- | --- |
| Produção atual do sistema (`jornalir-sistema`, `controle.altnix.com.br`) | `90318c13`, publicado em 29/11/2026 (registro em `49e3884b`, já no GitHub) |
| Consolidação local do Jornal IR (sistema + site + migrations) | `consolidacao/jornalir-auditoria-20261130`: último commit desta rodada (ver `git log -1`), 32 commits além da produção |
| Consolidação local do Informativo/Platform | `consolidacao/informativo-auditoria-20261130` @ `3491c2df` (14 commits além de `origin/main`) |
| Branches empilhadas de 29/11 (contratos/Voltar, Telegram, deep links, disponibilidade, contratos externos) | todas **já contidas** na consolidação do Jornal IR |
| App IR Controle (Android) | `feat/ir-controle-app-links-20261129` (worktree próprio, fora desta publicação, sem build) |

A branch `main` do repositório `jornalir` está parada em 26/09/2026 e **não** é a base de produção. A base real é a
cadeia publicada `solicitacoes-financeiro-contratos-irc-20261031` (até `49e3884b`), que a consolidação contém.

## Ponto importante: A e B saem no MESMO deploy

O sistema administrativo (`apps/sistema`) é um único projeto na Vercel. Editorial (A) e contratos/financeiro (B) não
podem ser publicados em deploys diferentes sem uma branch separada só com A. Isso foi testado numa worktree descartável:
o cherry-pick dos commits editoriais sobre `90318c13` gera conflitos em cadeia (`globals.css`, `ArticleMediaPicker.tsx`,
`mediaPointerSort.ts`, testes e docs). A worktree foi removida e nada foi criado.

**Recomendação:** um único deploy do sistema a partir da consolidação. O que é de B entra **desligado ou inativo**:
modelos inativos e sem aprovação, automações com flag desligada e notificações sem template aprovado. Assim, publicar o
código não ativa nada de B.

## A — Sistema administrativo e editorial

Pendente de publicação (não está em `90318c13`):

| Item | Commit | Situação |
| --- | --- | --- |
| Ordenar imagens da matéria arrastando o card (mouse e toque) | `23fd26e6` | pronto |
| Arraste pelo toque sobre a foto; capa preserva legenda e crédito | `c365687c` | pronto |
| Pauta TV: ativação manual com expiração à meia-noite e formatos | `29e3b85a` (+ testes `a6416e6a`) | pronto; requer a migration `20261201150000` |
| Voltar único no sistema (preserva "sair sem salvar" da matéria) | `82e6a3aa`, `4e0c05a2` | pronto |
| Barras de ações e contadores quebram linha em 390 px | `125e8ae1` | pronto |
| Avisos de solicitações do portal (grupo Agenda e Pauta + sininho) | `b0a95978` | código pronto; Telegram desligado (`SITE_REQUEST_TELEGRAM_ENABLED`); requer `20261201120000` |
| Dependências (`tar` ≥ 7.5.22; vulnerabilidades aplicáveis) | `606684f7`, `29e3b85a` | pronto |

Já em produção (não refazer): captura visual e importação/revisão de matérias a partir dos PDFs (07/11), edições do
jornal e leitor (o único ajuste novo é `isEvalSupported:false` no leitor do portal, ver C), editor de matérias, legendas
e créditos (a correção nova é só a da capa acima) e Agenda e Pauta (sem mudança nova além dos avisos).

## B — Cadastros, contratos, financeiro e integrações

| Item | Commits | Ativação depende de |
| --- | --- | --- |
| Dispensa de formalização do contrato | `05810b0d`, `4e0c05a2` | migration `20261130100000` |
| Modelos comerciais v2 + genérico; preenchimento automático único | `81c96620` | migration `20261130110000`; aprovação jurídica |
| Condições comerciais configuráveis e etapa de revisão | `074fbf30`, `b417b430` | migration `20261201100000` |
| Bot financeiro do Telegram | `b0a95978` | migration `20261201110000`; `FINANCE_TELEGRAM_ENABLED` (desligado) |
| Disponibilidade cadastral por sistema (Informativo/Platform) | `2d69e67a` | migration `20261201130000`; `ALTNIX_PLATFORM_CLIENT_SYNC_ENABLED` (desligado) |
| Contratos externos (registro central, PDF original preservado com SHA-256, nada inserido no arquivo) | `73399900` | migration `20261201140000` |
| Deep links do IR Controle (`assetlinks`) | `69262be5` | `IR_CONTROLE_ANDROID_CERT_SHA256` (vazio, sem fingerprint fictício) |
| Modelos v3 (revisão jurídica, simplificação e encerramento) e versão oficial | `a28dc24f`, `2b02cd26`, `605dd606`, `9f3bc9f1` e o commit desta rodada | migration `20261202100000`; **aprovação jurídica e ativação** |
| Tolerância de 3 dias (só LED), avisos de WhatsApp, Pix desatualizado bloqueado, lembretes de saldo parcial | `30e7801f` | migration `20261202110000`; templates da Meta; `FINANCE_PARTIAL_REMINDERS_ENABLED` (desligado) |
| Padrão documental e assinaturas sem testemunhas | `605dd606`, `9f3bc9f1` e o commit desta rodada | `SIGNATURE_STAMP_IP_ENABLED` (desligado até aprovação); `SIGNATURE_TRUSTED_IP_HEADER` só fora da Vercel |
| Assinador: PDF em tela cheia no celular | `ae16c732` | nenhuma |

**Fora desta publicação (aguardando):** NFS-e (certificado), teste financeiro real pelo Asaas (autorização), consulta
pública por digitação do código de verificação (não implementada; o QR continua), aprovação e ativação dos modelos.

### Migrations pendentes (ordem estrita; nenhuma aplicada em produção)

1. `20261130100000_commercial_contract_waiver.sql`
2. `20261130110000_commercial_contract_templates_v2.sql`
3. `20261201100000_commercial_contract_terms.sql`
4. `20261201110000_finance_telegram_bot.sql`
5. `20261201120000_site_request_notifications.sql`
6. `20261201130000_client_platform_availability.sql`
7. `20261201140000_external_contract_registry.sql`
8. `20261201150000_tv_pauta_activation.sql`
9. `20261202100000_contract_templates_v3_legal_review.sql`
10. `20261202110000_finance_notifications_tolerance_partial_reminders.sql`

A migration `20261203100000` (função de testemunha nos convites institucionais) foi **descartada** nesta rodada, antes
de qualquer aplicação, porque os contratos do sistema não têm mais testemunhas. Nenhum código depende dela.

Observação herdada: `20261117193000` (já aplicada em produção) tem bloco `do $` inválido no arquivo. Isso só atrapalha
uma instalação nova do zero, não a produção.

### Configurações (todas permanecem desligadas na publicação)

`FINANCE_TELEGRAM_ENABLED`, `SITE_REQUEST_TELEGRAM_ENABLED`, `ALTNIX_PLATFORM_CLIENT_SYNC_ENABLED`,
`FINANCE_PARTIAL_REMINDERS_ENABLED`, `SIGNATURE_STAMP_IP_ENABLED`, `IR_CONTROLE_ANDROID_CERT_SHA256` (vazio),
`SIGNATURE_TRUSTED_IP_HEADER` (só se houver proxy diferente da Vercel).

## C — Portal público (`apps/site`)

Única alteração desde a produção: `isEvalSupported: false` no `FlipbookReader.tsx` e no `MobilePdfReader.tsx`
(endurecimento do pdf.js, commit `29e3b85a`). Os avisos de solicitações do portal são do lado do sistema (A/B), não do
site. O proprietário verifica o portal depois. Nenhuma auditoria ou mudança nova foi feita no portal.

## Ordem recomendada

1. Backup e conferência do ledger de migrations do Jornal IR (somente leitura), como em 29/11.
2. Aplicar as 10 migrations acima, em ordem, em transação por arquivo.
3. Deploy do sistema (`jornalir-sistema`) a partir da consolidação, com flags desligadas; conferir as telas editoriais e,
   depois, o financeiro.
4. Deploy do portal (`apps/site`): mudança mínima e independente; pode ir junto ou depois.
5. Publicar o Informativo e depois o Platform (`consolidacao/informativo-auditoria-20261130`), que apenas consultam o
   Jornal IR.
6. Somente depois, cada ativação com autorização própria: aprovação jurídica dos modelos v3, flags, templates da Meta e
   impressão de IP.

## Bloqueios reais

- Aprovação jurídica dos 7 modelos v3, sem a qual não há emissão comercial formal.
- Templates de WhatsApp aprovados pela Meta, necessários para os avisos automáticos.
- Certificado da NFS-e e autorização do teste real do Asaas.
- Conferência autenticada das telas após o deploy. A verificação visual desta rodada foi só por PDFs de exemplo e testes.

## Resultado da publicação (01/12/2026, autorizada pelo proprietário)

- **Código publicado:**
  - Jornal IR: `3a3f1d01` em `solicitacoes-financeiro-contratos-irc-20261031`.
  - Informativo/Platform: `3491c2df` em `main`.
- **Migrations:** as 10 da lista foram aplicadas em ordem, cada uma em transação própria com o registro no ledger,
  depois de um ensaio completo com ROLLBACK no próprio banco de produção. O ledger tem 286 versões, com a última em
  `20261202110000`. `20261203100000` não foi aplicada.
- **Deploys:** pré-compilados em contêiner Linux, smoke no URL do deployment e depois promoção. Os IDs e os rollbacks
  estão em `STATUS-E-HANDOFF.md` (21/22).
  - Etapa A, `jornalir-sistema`: `dpl_2TxMCu9HUbpmnRkWHQG7D7L5wjoN` em `controle.altnix.com.br`.
  - Etapa B, `jornalir`: `dpl_sRYHvWMzF3nrN31Xp3dKaxbpq2Ji`, somente nos domínios `*.vercel.app`. O portal público
    `informativoregional.net` continua na hospedagem externa; a troca de hospedagem ou DNS exige decisão própria.
  - Etapa C, `altnix-informativo`: `dpl_ApzZ1ACfC1xz6iiutiCnmP6WkCUB` em `painel` e `cliente`.
  - Etapa D, `altnix-platform`: `dpl_5nEGi3ck9NFFiSPvsZceMw9Lnax6` em `app.altnix.com.br`.
- **Flag nova:** `SITE_REQUEST_TELEGRAM_ENABLED=true` no sistema (avisos de solicitações do portal). As demais flags
  continuam ausentes ou desligadas.
- **Pendente de conferência autenticada pelo proprietário:**
  - IR Controle: editor, fotos, capa, legenda e crédito, Voltar, edições, Agenda e Pauta, Pauta TV, 390 px;
  - Informativo: ficha, financeiro, portal do cliente e mídias;
  - Platform.

## Publicação da correção editorial (01/12/2026, autorizada)

- **GitHub:** `solicitacoes-financeiro-contratos-irc-20261031` foi de `98c6a93a` para `385c4dd7` (fast-forward, sem
  force, sem Actions); a branch `fix/navegacao-editorial-20261201` também foi enviada.
  - O código publicado é a correção de navegação `45701739`; os demais commits são ferramentas de migração e
    documentação, fora do app.
- **`jornalir-sistema`** (`prj_feFmo15MHIg709l6QFW27LLnJhpU`, conta `suportealtnix@gmail.com`, com o
  `VERCEL_TOKEN` antigo removido do ambiente): `dpl_8zdBrnN6UALb4AQGPLCnaTvFfE7k` (commit `385c4dd7`), READY e
  promovido em `controle.altnix.com.br`.
  - Rollback: `dpl_2TxMCu9HUbpmnRkWHQG7D7L5wjoN`.
  - Build pré-compilado em contêiner Linux a partir do commit exato; contêiner removido em seguida.
- **Verificação não destrutiva:**
  - rotas iguais às da produção anterior;
  - correção presente no build (chaves de retorno da listagem nos chunks do editor e da listagem);
  - 0 erros e 0 respostas 5xx no novo deployment.
- **Não publicados nesta etapa:** portal, Informativo e Platform. Nenhuma migration, flag ou funcionalidade nova.
- **Pendente (proprietário):** homologação autenticada do editor, incluindo:
  - saída sem salvar;
  - retorno à página, filtros e rolagem da listagem;
  - arraste das fotos;
  - salvamento real de uma matéria.

## Publicação da finalização editorial (01/12/2026, autorizada)

- **GitHub:** `solicitacoes-financeiro-contratos-irc-20261031` foi de `57689b95` para `bf91354b` (fast-forward, sem
  force, sem Actions). A branch `fix/listagem-materias-20261201` também foi enviada.
  - O código publicado é só CSS do `apps/sistema`:
    - `195c0aed`: listagem de matérias;
    - `bf91354b`: cabeçalho global entre 881 e 1.599 px.
  - O restante é documentação e testes.
- **`jornalir-sistema`** (`prj_feFmo15MHIg709l6QFW27LLnJhpU`, conta `suportealtnix@gmail.com`, sem o `VERCEL_TOKEN`
  antigo): `dpl_9NwunPpC1CNiYHvg3Qwoy5qmAeg8` (commit `bf91354b`), READY e promovido em `controle.altnix.com.br`.
  - Rollback: `dpl_8zdBrnN6UALb4AQGPLCnaTvFfE7k`.
  - Build Linux pré-compilado em contêiner a partir do commit exato; contêiner removido em seguida.
- **Verificação:**
  - antes da promoção, `/login` respondeu 200 com o CSS novo e `/sistema` sem sessão redirecionou para o login;
  - depois da promoção, `controle.altnix.com.br/login` respondeu 200 e serve o CSS `4a2468aca9ca4ac3.css`, que
    contém as duas faixas novas do cabeçalho.
- **Não publicados:** portal, Informativo e Platform. Nenhuma migration.
  - As alterações de dados editoriais (status (28)) foram feitas diretamente no banco, com auditoria, e já aparecem no
    portal sem deploy.
- **Pendente (proprietário):** conferência autenticada do cabeçalho e da listagem em 1.280 px, com o usuário real.

## Publicação da finalização financeira (02/12/2026, autorizada)

- **GitHub:** `solicitacoes-financeiro-contratos-irc-20261031` `6670ff6e → a9866476` (fast-forward, sem force, sem Actions) e
  depois os documentos e a migration da rotina diária. Branch `fix/financeiro-finalizacao-20261202` enviada.
- **`jornalir` (portal, `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV`, conta Suporte Altnix):** `dpl_F2mQ1ameMvEp8jo3XVn5EZ9vSBAG`
  (commit `a9866476`), build Linux pré-compilado, smoke (/, /noticias, /jornal-online, /editoria, manifest = 200), promovido.
  Rollback: `dpl_sRYHvWMzF3nrN31Xp3dKaxbpq2Ji`. Menu conferido em 1.024/1.100/1.280 px. DNS e domínio inalterados.
- **Não republicados:** `jornalir-sistema` (só teste mudou), Informativo e Platform.
- **Banco do Jornal IR:** migration `20261202170000_altnix_service_finance_daily_cron` (job diário 08:05 Brasília, validado
  desligado e depois ativado; ver status (30)). **Banco do Informativo:** `20261202150000_media_expiry_skip_when_idle`.
