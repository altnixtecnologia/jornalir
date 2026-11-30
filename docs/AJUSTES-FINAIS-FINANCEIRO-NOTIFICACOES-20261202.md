# Ajustes finais — contratos, financeiro, assinaturas e notificações (rodada de 30/11/2026)

**Estado: PREPARADO LOCALMENTE.** Nenhum push, deploy, GitHub Actions, migration em produção, modelo ativado, flag ligada,
mensagem real, cobrança real ou alteração de dado histórico. Branch `consolidacao/jornalir-auditoria-20261130`.
O Informativo (`consolidacao/informativo-auditoria-20261130`) **não precisou de alteração** (ver seção 7).

## 1. O que já existia e foi reaproveitado (sem reconstruir)

| Pedido | Mecanismo existente |
|---|---|
| Venda como origem; cobrança de todos os serviços; contrato não é requisito; dispensa não elimina cobrança; contratos individuais/combinados sem duplicar cobrança | Plano de cobrança da venda → títulos; contrato só **lê** os títulos (`commercialTemplateContext`); a dispensa não toca em títulos |
| Independência dos serviços e suspensão pelo vínculo serviço↔débito; análise manual se não houver prova | Alocação por serviço (`receivable_service_allocations`) + `altnix_assess_service_finance` (estado `review` quando a alocação não é provada; cancelado/indevido/teste fora) |
| Cortesias sem cobrança e sem suspensão | Venda em cortesia não gera cobrança; item de valor zero nunca fica inadimplente; patrocinadores do site (biblioteca e rotação) são separados e não viram publicidade paga |
| Suspensão só do serviço, painel nunca inteiro, restabelecimento automático, Brasília, situação financeira atual | Outbox por serviço (só LED), avaliação no dia civil de Brasília, reavaliação a cada baixa/estorno, suspensão manual nunca desfeita por pagamento |
| Assinatura: suspensão/reativação só manual | Ação `assinaturas_suspender` (operador autorizado); nenhuma automação suspende assinatura |
| Recebimentos parciais e mistos | `record_manual_receivable_payment` (dinheiro, Pix direto conferido, vários parciais, histórico individual, forma, data, responsável e quem lançou, saldo, crédito do excedente, idempotência) e Pix gerado pelo sistema com valor informado pelo operador (≤ saldo) |
| Disparo manual, copiar link, lembretes internos | "Enviar ao cliente", link `wa.me` e cópia do Pix/link no painel do título; sininho; bot financeiro do Telegram |
| Idempotência, reenvio, templates Meta, registro de entrega | `customer_notification_dispatches` (único por evento+entidade+ocorrência+cliente; incerto nunca reenviado), `whatsapp_delivery_events`, templates só por nome aprovado em variável de ambiente |

## 2. O que precisou ser corrigido/criado

1. **Tolerância 10 → 3 dias** (migration nova `20261202110000`): padrão das condições (só se a linha nunca foi alterada por administrador) e `OWNER_DEFAULT_TERMS`. Contratos já formalizados não mudam.
2. **Tolerância efetiva = tolerância ACORDADA** na contratação (snapshot finalizado) no modo "herdar"; sem ela, o padrão operacional. Antes, o contrato dizia uma tolerância e a suspensão podia usar outra. O padrão operacional continua obrigatório para ligar (nada é ativado implicitamente).
3. **WhatsApp ao cliente** (`customer_notification_finance_candidates_v2`; a v1 permanece):
   - lembrete **2 dias antes** do vencimento (publicidade e, com chave própria, assinaturas);
   - **aviso da véspera da suspensão** (`suspension_notice`): vencimento + tolerância efetiva = hoje, só se a avaliação atual ainda indicar atraso em tolerância e o serviço não estiver suspenso; data prevista da suspensão no texto;
   - título ligado a serviço com suspensão automática **não** recebe o atraso genérico (sem repetição);
   - **assinatura**: só o **1º aviso de atraso por ocorrência de inadimplência** (nenhum outro título vencido e não quitado mais antigo da mesma assinatura/cliente), janela de 7 dias para não perder ciclo; cobranças adicionais seguem manuais;
   - frase obrigatória **"Caso já tenha efetuado o pagamento, por favor, desconsidere esta mensagem."** em todo texto de atraso (templates `overdue`, `suspension_notice`) e na mensagem manual quando o título está vencido.
4. **Pix desatualizado após recebimento parcial** (falha real): um Pix de R$ 150 gerado antes de R$ 80 recebidos em dinheiro/Pix direto continuava sendo enviado e exibido. Agora (regra única `staleChargeState`) o envio manual e a prévia são recusados, o painel alerta para cancelar e gerar novo Pix com o saldo, e a página pública deixa de mostrar o QR (orienta o cliente). Pagamento concorrente/excedente segue a conciliação e o crédito existentes.
5. **Lembretes internos de saldo parcial vencido a cada 15 dias** (`finance_partial_balance_reminders_claim` + `runPartialBalanceReminderCycle`): contagem desde o último recebimento (ou do vencimento, se posterior), reinicia a cada novo recebimento, para na quitação/cancelamento; **um aviso agrupado** no sininho e **uma mensagem agrupada** no Telegram financeiro (cliente, referência, valor original, total recebido, saldo, link). Sem WhatsApp ao cliente. Na mesma rotina diária existente (sem cron novo). Chave `FINANCE_PARTIAL_REMINDERS_ENABLED`, desligada.
6. **Modelos** (v3, ainda não aplicada em nenhum banco compartilhado, ajustada no lugar como a v2 foi antes; v1/v2 preservadas): tolerância "dias corridos" e suspensão "precedida de aviso"; LED com suspensão automática no dia seguinte à tolerância e restabelecimento automático; cobrança cancelada/indevida/sem vínculo não autoriza suspensão; assinatura com **suspensão só manual**, continuidade em negociação/pagamentos parciais, sem prorrogação decidida; **reajuste facultativo** em todos; **caução em até 10 dias úteis** após devolução e vistoria; cancelamento de veiculação avulsa **sem prazo nem penalidade** unilateral. Renovação automática continua desativada e bloqueada.
7. **Assinador** (homologação local): link "Abrir o PDF em tela cheia (recomendado no celular)" com os MESMOS bytes conferidos (navegadores de celular não exibem PDF em iframe); registro técnico do erro de finalização (sem dado pessoal), antes engolido. CEP com máscara na qualificação dos contratos institucionais.

## 3. Assinatura eletrônica — homologação LOCAL (não é homologação em produção)

Pilha Supabase **descartável** (projeto e portas próprios, removida ao final), servidor local, dados e e-mails **fictícios**
(códigos lidos do Mailpit local; nenhum envio externo). Fluxo institucional pela interface:

- Upload do PDF (3 páginas) → **empresa** prepara (posicionamento automático, hash exibido) e assina com nome digitado, aceite e
  reconfirmação de senha → "Versão assinada pela empresa" (rubricas aplicadas; aviso "não é ICP-Brasil").
- Convite único e **rodada com 2 signatários**; o token só aparece na criação (não é persistido em claro).
- **Celular** (390×844, toque real): link abre sem app nem cadastro; sem rolagem horizontal; código por e-mail obrigatório; PDF
  protegido só após o código; assinatura desenhada a dedo; aceite; "Assinatura recebida"; reabrir link usado → "Documento já assinado".
- Evidências conferidas: SHA-256 do PDF assinado e do comprovante batem com os arquivos; encadeamento (1º assinante parte da versão
  da empresa; 2º, do PDF assinado pelo 1º); auditoria com método `verified-email-otp-and-graphical-acceptance`, consentimento,
  horário de Brasília, navegador e hash do IP; folha "Registro de aceite" com QR; página pública de verificação sem e-mail, CPF ou
  download; fila de entrega final criada e **não enviada** (envio desligado).
- Bloqueios: convite **expirado** e **revogado** (pela interface) → "Convite indisponível"; **PDF alterado depois da leitura** →
  "O documento mudou desde sua conferência", nada registrado.
- **Não testados no navegador:** fluxo comercial (mesmos componentes; exige modelo oficial aprovado), Google, WhatsApp/Meta,
  aparelho físico. Preparado para o proprietário homologar pelo celular após publicação autorizada.

**Achados que dependem de decisão** (não corrigidos — seriam reconstrução):
1. Em rodada com vários signatários, a **caixa "CONTRATANTE" e as rubricas** ficam com **quem assinar primeiro**; os demais recebem só
   a folha de registro de aceite. No teste, a testemunha assinou antes e foi rotulada CONTRATANTE. Opções: impor a ordem (contratante
   primeiro) ou caixas/rubricas por signatário.
2. Não há ordem obrigatória entre os clientes da rodada (só empresa antes do cliente).
3. Código de verificação adulterado leva à tela de login da equipe (sem expor dados).

## 4. Testes efetivamente realizados (somente os desta rodada)

- TypeScript: novo `financeiro-notificacoes-20261202.test.ts` (10) + suítes afetadas (condições, WhatsApp, Telegram, modelos v2/v3,
  cartão, reestruturação, contratos, assinador): **todas passam**; `packages/core` **282/282**; `tsc` limpo.
- SQL (rollback) em esquema completo construído do zero: novo `finance-notifications-20261202-assertions.sql` (tolerância 3/acordada,
  fronteira dia 13/14, véspera, sem repetição no LED, atraso genérico preservado, 1º aviso por ocorrência, assinaturas desligadas,
  idempotência, recebimentos parciais pela RPC real, lembrete agrupado, reinício por novo recebimento, quitação, grants) **OK**;
  reexecutados `commercial-contract-terms`, `contract-templates-v3`, `commercial-contract-waiver`, `telegram-notifications`,
  `purchase-allocation-sandbox` **OK**.
- Navegador: seção 3. Modelos: 7 documentos de teste gerados e conferidos (assinatura e LED renderizados).

## 5. Migrations — validação em ambiente isolado e descartável

Pilha Supabase separada (sem tocar nos bancos locais existentes), histórico aplicado até ponto fixo e, depois, as pendentes
**em ordem estrita, uma transação cada, primeira tentativa**: `20261130100000` → `20261130110000` → `20261201100000` →
`20261201110000` → `20261201120000` → `20261201130000` → `20261201140000` → `20261201150000` → `20261202100000` →
**`20261202110000` (nova)** — **todas OK**.

**`20261117193000` (erro histórico):** a versão original (`a2c5f049`, 17/11 16:19) foi aplicada remotamente; dois minutos depois
(`197c7e7e`) o arquivo foi reescrito como idempotente e o `$$` virou `$` (`do $ begin … end $`). Reproduzido no ambiente descartável:
- **bancos existentes (produção):** sem impacto — receberam a versão original e o histórico já registra a versão;
- **instalação nova / `db reset`:** para nessa migration e arrasta `20261119002405` (precisa de `source_url`);
- aplicar a versão original e depois `20261119002405` funciona; reaplicar a versão corrigida **fora de ordem** sobre um banco existente
  falha ("cannot drop columns from view") — por isso **não** se deve "consertar e reaplicar" em banco existente.
- Não alterada (regra). Recomendação: para ambientes novos, decisão do proprietário entre corrigir o `$`→`$$` só no arquivo (sem
  efeito em produção) ou procedimento documentado de criação de ambiente. Outros bloqueios conhecidos do histórico: `20261031120000`
  (ordem) e `20261122340300` (pré-condição).

## 6. Configurações pendentes (nenhuma feita)

- **Supabase Auth (produção):** template de e-mail "magic link"/OTP com `{{ .Token }}` e cadastro por e-mail permitido para o código do
  signatário (`signInWithOtp` com criação de usuário) — sem isso o assinante **não recebe código**.
- **`SIGNATURE_VERIFICATION_BASE_URL` HTTPS** e `SIGNATURE_VERIFICATION_SECRET` (≥ 32): sem eles **toda assinatura falha** na finalização.
- Templates Meta a aprovar: `lembrete_vencimento_ir`, `cobranca_em_atraso_ir`, **`aviso_suspensao_ir` (novo)** e demais propostos;
  variáveis `WHATSAPP_TEMPLATE_*`, `WHATSAPP_DUE_SOON_DAYS` (padrão 2), `WHATSAPP_SUBSCRIPTION_NOTIFICATIONS_ENABLED`,
  `WHATSAPP_SUBSCRIPTION_OVERDUE_DAYS` (padrão 1), chave mestra e data de início já existentes.
- `FINANCE_PARTIAL_REMINDERS_ENABLED` (sininho + Telegram) e `FINANCE_TELEGRAM_*`.
- Ativação da suspensão automática do LED: `altnix_configure_finance_default(<ator>, 3)` e modo "herdar" por serviço (passos já documentados).
- Gatilho da rotina diária `/api/cron/altnix-service-finance` ainda **não localizado** no repositório (registrado na auditoria): confirmar quem a aciona.

## 7. Informativo / Platform

Nenhuma alteração necessária: a suspensão e o restabelecimento chegam pelo outbox do Jornal IR. O financeiro **legado** do Informativo
tem tolerância própria por contrato (padrão 2 dias), congelado e não usado pela suspensão integrada — não alterado.

## 8. Riscos remanescentes

1. Rodadas com vários signatários (seção 3, achados 1-2).
2. Avisos ao cliente dependem de aprovação Meta e ativação; até lá, "precedida de aviso" exige aviso manual.
3. Lembrete automático de 2 dias e aviso da véspera usam a data exata (com janela só no 1º atraso da assinatura): um dia sem a
   rotina diária perde o lembrete daquele dia (por desenho, sem reenvio tardio).
4. Pix antigo já entregue ao cliente pode ser pago fora do link (ex.: Pix copiado antes): tratado como excedente/crédito pela conciliação.
5. Histórico de migrations não reproduzível do zero (seção 5).
