# Homologação — contratos e assinaturas eletrônicas (modelo de painel LED v4)

Data: 16/12/2026 · Branch `feat/brevo-migracao-20261212` · **Tudo local: sem push, deploy ou alteração do banco de produção** (as duas migrations abaixo estão preparadas, NÃO aplicadas).
Referência de teste: contratação do Maiquiu Cardoso (proposta `IR-PROP-2026-000006`, ainda em rascunho; nada enviado, cobrado ou ativado).

## 1. O que foi feito

| Item | Resultado |
|---|---|
| Modelo v4 (arquivo do proprietário, `docs/modelos-contrato/Modelo_Contrato_Publicidade_Painel_LED_v4.txt`) | Migration `20261216100000_contract_template_led_v4.sql`: nova versão (4) na **mesma família** (v1/v2/v3 intactas), **inativa**, sem aprovação jurídica, sem modo de teste. Texto idêntico ao arquivo, **18 variáveis** declaradas e resolvidas pelo sistema. Reversão em `supabase/rollback/`. |
| Renovação automática por prazo indeterminado + aviso de 0 dia | Migration `20261216110000_contract_terms_auto_renewal_indefinite.sql`: retira `not auto_renewal` da política dos **padrões** (multa ≤ 2% e juros ≤ 1% a.m. continuam) e ajusta o padrão futuro (renovação ligada, aviso 0). Código: a trava deixou de existir, `renewalRuleText` passou a dizer "por prazo indeterminado… na data solicitada". Snapshots e contratos existentes não mudam. Atenção: o padrão vale para **toda** nova contratação (qualquer canal); por contratação ainda dá para escolher "Desativada". |
| Assinaturas | Dois blocos **verticais em largura total**: CONTRATADA e, abaixo, CONTRATANTE, cada um com assinatura, carimbo eletrônico (nome, CPF, condição, e-mail, ID de autenticação, data/hora, IP quando autorizado, código) e QR. Sem testemunhas, sem linha manuscrita, sem carimbos lado a lado. Âncora do PDF ganhou `layout: "stacked"`; **documentos anteriores (âncora sem layout) continuam no layout antigo**. |
| Defeito corrigido | Negrito **no meio da linha** (`**9.5 Direito de arrependimento:** …`) saía com os asteriscos impressos; o gerador agora entende `**…**` em qualquer ponto. |
| Fonte | Corpo em 12 pt (mínimo); carimbos técnicos continuam em 8 pt (padrão anterior). |

## 2. Fluxo de homologação (10 etapas)

| # | Etapa | Situação |
|---|---|---|
| 1 | Geração com preenchimento automático | **Funciona** (testado com dados fictícios: sem pendência, 7 páginas). |
| 2 | Identidade visual, paginação, código | **Funciona**: logotipo, "Página X de Y" e código em todas as páginas. A **marca d'água** só entra no documento **concluído** (decisão de 03/12/2026), não na emissão. |
| 3 | Assinatura autenticada do representante | **Funciona** (nome digitado + declaração + senha reconfirmada; testes). Em produção já existe 1 representante ativo com PNG. |
| 4 | Link para o cliente | **Funciona** (convite por WhatsApp, válido 7 dias; modelo `convite_assinatura_ir` aprovado). Não enviado nesta homologação. |
| 5 | Código por e-mail | Código implementado (validade 20 min, bloqueio de 5). O e-mail depende do SMTP Brevo no Supabase Auth, **ainda em análise do suporte** (ticket 5729471): não foi enviado nada. |
| 6 | Assinaturas, rubricas e carimbos com evidências | **Funciona** (testado: dados reais de identificação, data/hora Brasília, IP só quando autorizado). Nada é inventado; campo ausente não é impresso. |
| 7 | PDF definitivo com QR e hash | **Funciona**; só é "concluído" quando **todas** as vagas assinam (registro de conclusão e marca d'água aparecem apenas nesse momento). |
| 8 | Envio do PDF assinado por e-mail, sem duplicidade | Código pronto (fila `contract_signature_delivery_outbox`, estados sent/failed/uncertain, sem reenvio automático de incerto), mas **DESLIGADO**: falta `SIGNATURE_DELIVERY_ENABLED=true` e **não existe job pg_cron** que chame `/api/cron/contract-signatures`. Sem isso o PDF fica só no sistema (cópia pode ser reenviada manualmente). Não foi ligado (exige decisão e cron novo). |
| 9 | Armazenamento protegido | Bucket privado; hash SHA-256 conferido antes de qualquer envio; sem link público ao PDF. |
| 10 | Verificação pública | **Funciona** sem dados pessoais: mostra só hash, data e se a rodada está **completa** ou ainda tem assinaturas pendentes (nunca apresenta parcial como completo). |

## 3. Cláusula 2 (parâmetros operacionais e comerciais)
Recebe automaticamente: serviço e modalidade, **descrição/escopo**, quantidade, valores unitário e total (com desconto/acréscimo quando houver), periodicidade, **vigência**, **local**, **condições adicionais**, renovação e encerramento. **Lacuna:** duração da inserção, frequência (inserções por hora/dia), faixa de horário e formato do material **não são campos estruturados**; só entram se o operador os escrever em "Descrição" ou "Condições adicionais" (a cláusula 1.1 e a 6.1 do modelo remetem à cláusula 2 para isso). Sugestão: campos próprios no serviço de painel LED (decisão do proprietário).

## 4. Situação para o teste do Maiquiu (consulta somente leitura)
Representante legal ativo com assinatura PNG: **sim**. Modelos ativos: **0** (v4 ainda não existe em produção). Proposta: **rascunho**. Para seguir, após autorização: aplicar as 2 migrations, aprovar juridicamente e ativar/liberar a v4 pelo fluxo oficial, aprovar a proposta, converter em venda, emitir, assinar a empresa e enviar o convite (primeiro teste com e-mail/WhatsApp do próprio proprietário).

## 5. Testes
`tsc` limpo; testes novos (modelo v4: 5; layout empilhado/compatibilidade: 2; condições: atualizados); suíte completa 1.362 testes, 1.356 aprovados; as 4 falhas são anteriores e alheias (recebíveis, `window.confirm`, diálogo, modal de usuários). Conferência visual do PDF (emitido e concluído) feita nas páginas 1, 4 e 7.

## 6. Pendências de decisão
Revisão e aprovação jurídica da v4 · aceite expresso da renovação automática (a cláusula 8.1 é condicional: avaliar se o contrato precisa de destaque/aceite próprio) · campos estruturados do painel LED · ligar entrega final por e-mail (variável + cron) · aplicar as migrations e publicar.

---

## Complemento de 17/12/2026 (antes de qualquer publicação)

Tudo abaixo está **somente no repositório local**. Nenhum push, deploy ou alteração no banco de produção foi feito.

### 1. Parâmetros estruturados do painel LED
- Migration `20261217100000_led_panel_service_parameters.sql` (+ rollback): coluna `commercial_contract_services.service_parameters` (jsonb objeto) e gatilho no banco que **bloqueia o envio à revisão jurídica** se algum serviço `led_panel` não tiver todos os parâmetros válidos.
- Campos: duração da inserção (s), frequência (qtd por hora/dia), horário de funcionamento (início/término, dias opcional), dimensões (largura × altura em m), artes incluídas, trocas incluídas, máximo de anunciantes no ciclo. A **localização** continua em `service_location` (obrigatória no LED).
- Módulo `ledPanelParameters.ts` (validação e texto determinístico). Os dados entram automaticamente na cláusula 2 (e no Anexo, quando existir) e na conferência (`missing` bloqueia a emissão). Sem parâmetros, a cláusula mostra "PENDENTE" e a emissão é bloqueada.
- Imutabilidade: o serviço só é editável com o pacote em rascunho (gatilho existente); depois, parâmetros e texto emitido (hash) ficam congelados.
- Atenção: pacotes LED **já em rascunho** passam a exigir o preenchimento antes de ir à revisão.

### 2. Renovação automática só para serviço recorrente
- `isRecurringService`: periodicidade mensal/trimestral/semestral/anual no snapshot; sem periodicidade informada, só painel LED e redes sociais. Locação, jornal, site, pacote e outros **não renovam automaticamente** (linha "Renovação: Sem renovação automática…").
- `regra_renovacao` do documento: todos recorrentes → regra integral; nenhum → sem renovação; misto → regra limitada aos serviços recorrentes. Para serviço recorrente com renovação, "Encerramento" passa a ser "mediante solicitação do CONTRATANTE".
- O padrão `auto_renewal=true` e aviso 0 (migration `20261216110000`) permanece como padrão do pacote, mas o efeito é por serviço.
- Regra de recorrência inferida por canal/periodicidade: o cadastro de produtos ainda não tem campo "recorrente". Se o proprietário quiser classificação explícita por produto, é evolução futura.

### 3. Aceite expresso de continuidade
- Na página de assinatura, o CONTRATANTE vê item separado e obrigatório (texto gerado no servidor) quando há serviço recorrente com renovação. A ação revalida no servidor, grava em `audit_metadata.continuityAcceptance` (data/hora, texto, SHA-256, aviso) e imprime no comprovante. `consent_version` permanece `commercial-v1` (convites antigos intactos).

### 4. Entrega automática do PDF assinado (preparada, DESLIGADA)
- Migration `20261217110000_signature_delivery_schedule_prepared.sql` (+ rollback): reenfileira só falhas **definitivas** (máx. 3, espera crescente); `uncertain` nunca volta; função de "há trabalho?"; job pg_cron `contract-signature-delivery` criado **inativo**; segredo no Vault `contract_signature_cron_secret` (a cadastrar pelo proprietário, mesmo valor de `CRON_SECRET`).
- Duplicidade: índice único (modalidade, canal, convite) + claim `skip locked`. Rota `/api/cron/contract-signatures` continua atrás de `SIGNATURE_DELIVERY_ENABLED`.
- Checklist (nomes): `CRON_SECRET`, `BREVO_API_KEY`, `SIGNATURE_EMAIL_FROM`, `SIGNATURE_VERIFICATION_SECRET`, `SIGNATURE_VERIFICATION_BASE_URL`, `SIGNATURE_DELIVERY_ENABLED=true`. Ativação (decisão do proprietário): cadastrar segredo no Vault → definir variáveis → `select cron.alter_job(<jobid>, active := true)`. Antes disso, filas já criadas por conclusões ficam `pending`.

### 5. Suíte completa
`1375 testes: 1369 passam, 4 falham (pré-existentes e sem relação), 2 ignorados (skipped)`. Os 2 que faltavam na conta anterior são testes DANFSe de fontkit, ignorados por falta de fonte TTF livre no ambiente. As 4 falhas: rota de recebíveis, `window.confirm`, diálogo de confirmação, `usuarios-modal-cadastro-compacto`.

### 6. PDF de exemplo
Gerado por `test/sample-led-v4-complete-pdf.test.ts` (`SAMPLE_PDF_DIR=<pasta>` grava os arquivos). Também é teste de regressão.

### Ordem de publicação futura (só com autorização)
Migrations `20261216100000`, `20261216110000`, `20261217100000`, `20261217110000` **antes** do deploy → deploy padrão. A v4 do modelo segue inativa até a aprovação jurídica.

---

## Complemento de 18/12/2026 — natureza explícita, ordem das migrations, compatibilidade e rollback

### Natureza explícita por serviço
- `commercial_contract_services.service_recurrence` (`recurring` | `single`, nulo = anterior à classificação) e `auto_renewal_enabled` (padrão **true**). A classificação explícita **prevalece** sobre a inferência por canal/periodicidade (que só vale para dados sem classificação).
- Painel: campo obrigatório "Natureza do serviço" e caixa "Renovação automática ativa" (padrão ligada para recorrentes; desmarcar desativa só aquele serviço). Banco e conferência **bloqueiam a revisão jurídica** se algum serviço estiver sem natureza.
- Cláusula 2 traz a linha "Natureza do serviço: recorrente | veiculação única". Renovação automática, `regra_renovacao` e aceite de continuidade só consideram serviços recorrentes com renovação ativa.

### Ordem de aplicação (todas aditivas e independentes entre si; aplicar ANTES do deploy)
1. `20261216100000_contract_template_led_v4` — insere o modelo v4 inativo e sem aprovação (nada alterado nos modelos existentes).
2. `20261216110000_contract_terms_auto_renewal_indefinite` — política de condições e padrão (renovação ligada, aviso 0).
3. `20261217100000_led_panel_service_parameters` — colunas `service_parameters`, `service_recurrence`, `auto_renewal_enabled`, funções e gatilho de revisão.
4. `20261217110000_signature_delivery_schedule_prepared` — funções de reenfileiramento e job pg_cron **inativo**.

### Compatibilidade com a produção atual (consulta somente leitura, 18/12/2026)
- Nenhuma das quatro está no histórico de migrations; nenhuma coluna nova existe.
- `commercial_contract_services` e `commercial_contract_packages`: **0 linhas** — nenhum rascunho existente é afetado pelas novas exigências.
- Job `contract-%` no pg_cron: nenhum; fila de entrega (`contract_signature_delivery_outbox`): 0 linhas.
- Código novo consulta as colunas novas: o deploy **só** depois da migration 3 (senão a conferência de contratos falha). A migration 3 é compatível com o código atual (colunas com default).
- Validação: execução em Postgres descartável (aplicação, reaplicação idempotente, gatilhos, rollback). As migrations antigas ausentes do histórico (`20261210100000`, `20261212100000`, `20261213100000`, `20261214100000`) não têm relação com estas.

### Rollback (arquivos em `supabase/rollback/`, executar na ordem inversa 4 → 1)
- 4: `…110000…rollback.sql` — remove job e funções (não apaga fila nem auditoria).
- 3: `…100000_led_panel…rollback.sql` — **recusa** se houver parâmetros/natureza em pacote já fora de rascunho; senão remove colunas, funções e gatilho.
- 2: `…20261216110000…rollback.sql` — restaura política e padrão anteriores.
- 1: `…20261216100000…rollback.sql` — remove a v4 **só** se nunca aprovada/ativada/referenciada.
- Código: o deploy anterior (`dpl_2YSf9r33…`) segue como ponto de retorno via `vercel promote`.

### Estado mantido
v4 inativa e sem aprovação jurídica; entrega automática do PDF desligada (sem variável de ativação, job inativo); nenhuma migration aplicada, nenhum deploy.
