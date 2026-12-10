# Falhas preexistentes da suíte completa do sistema (registro de 04/12/2026)

Suíte `apps/sistema` (`tsx --test "test/**/*.test.ts"`): **949/973**. As 24 falhas abaixo se repetem **iguais** na linha de produção limpa (`5c9fb2fc`), ou seja, não têm relação com D1–D6 nem com a campainha. Não corrigir nesta etapa (módulos de contratos, PDF, NFS-e, Asaas e outros).

- test/client-completion-tokens.test.ts
- test/commercial-contract-templates-v2.test.ts
- test/commercial-contract-templates-v3.test.ts
- test/company-signature-pdf.test.ts
- test/company-signing.test.ts
- test/composition-document.test.ts
- test/contract-composition-security.test.ts
- test/contract-document-style.test.ts
- provedor Asaas: cartão pela fatura hospedada, sem dados de cartão, com callback só quando informado
- recuperação de PIX nunca adota cobrança de cartão; parcelas do mesmo parcelamento contam como uma só cobrança ativa
- test/danfse-pdf.test.ts
- test/edition-pdf-proxy.test.ts
- test/etapa2-pendencias.test.ts
- test/external-signature-placement.test.ts
- test/external-signed-pdf-smoke.test.ts
- test/financeiro-notificacoes-20261202.test.ts
- test/financial-overview-sao-paulo-date.test.ts
- test/google-signature-proof.test.ts
- test/nfse-danfse-release-gate.test.ts
- test/nfse-entrega-consolidacao.test.ts
- test/nfse-resend-simulated.test.ts
- test/nfse-resend-webhook.test.ts
- test/usuarios-modal-cadastro-compacto.test.ts
- test/visual-capture-draft.test.ts

Reproduzir só se necessário: rodar os arquivos acima na worktree da linha de produção e comparar.
