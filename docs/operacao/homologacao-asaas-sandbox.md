# Homologação Asaas Sandbox — preparação (28/11/2026)

Documento de preparo. **Nada aqui foi executado.** Pré-requisitos do proprietário: chave de sandbox do Asaas e um banco de testes.

## Isolamento (já imposto pelo código)
- `getAsaasApiKey("production")` só devolve chave com `VERCEL_ENV=production` e `NODE_ENV=production`: a chave real não autentica fora da produção.
- O webhook só é processado fora da produção com `ASAAS_ENV=sandbox` **e** identidade de homologação isolada (`IR_HOMOLOGATION_ENABLED=true` + `IR_HOMOLOGATION_SUPABASE_REF` igual ao projeto de testes, ver `previewIsolationPolicy`).
- O ambiente do provedor é **global** no Jornal (`billing_provider_settings.environment`, linha única): **não** trocar para sandbox no banco de produção. A produção está em `production`, Pix e dinheiro habilitados, cartão desligado.
- Portanto o sandbox roda **fora** da produção: `apps/sistema` local (ou uma cópia) + Supabase de testes (Docker local ou projeto de homologação) + `apps/sistema/.env.sandbox.local` (modelo local, ignorado pelo Git).
- Informativo: `lib/asaas.ts` trata qualquer valor diferente de `production` como sandbox, mas a conta/webhook do Informativo na produção segue `production`; testar o portal contra o banco de testes, não o de produção.

## Cenários (um por vez; nenhum com cliente real)
1. **Pix:** gerar cobrança de R$ 5,00 para cliente de teste, pagar no sandbox, webhook `PAYMENT_RECEIVED`, baixa, recibo.
2. **Idempotência:** reenviar o mesmo evento do webhook; sem segunda baixa nem segundo recibo.
3. **Cartão à vista e parcelado** (fatura hospedada): retorno do cliente nunca prova pagamento; só o webhook confirma; parcelas respeitam o mínimo de R$ 5,00 por parcela.
4. **Compra com 2+ serviços:** alocação por serviço, composição no portal, baixa parcial.
5. **Atraso e suspensão por serviço:** vencer um serviço, tolerância individual, suspensão só desse serviço, restauração ao pagar.
6. **Cliente independente:** tenant sem vínculo continua no fluxo local sem alteração.
7. **Cancelamento/expiração:** Pix expirado cancela só o pendente e nunca toca em registro congelado.

## Sequência de execução (após autorização)
chave de sandbox → subir Supabase de testes e aplicar as migrations → preencher `.env.sandbox.local` → ligar uma flag → cenário → registrar evidência → desligar.
