# Financeiro — finalização prioritária e homologação (02/12/2026)

Branch `fix/financeiro-finalizacao-20261202` (a partir de `6670ff6e`, oficial). Commits locais; nada publicado, nenhuma
migration aplicada, nenhuma cobrança, mensagem ou estorno real. Leituras de produção somente por `select` no catálogo e nos
contadores.

## 1. Falha `asaas-late-payment-reconciliation` — causa e correção

- **Causa comprovada (ambiente, não regra de negócio):** no repositório a rota do webhook é LF (`git ls-files --eol`: `i/lf`);
  no Windows, com `core.autocrlf=true`, o checkout grava CRLF (`w/crlf`, 661 CR). O teste procura um trecho literal com `\n`
  (`.from("payment_charges")\n          .select("status")`), que nunca aparece em CRLF. Com o texto normalizado, a ordem conferida
  (reconsulta do estado depois de falha na confirmação → revisão manual) está correta. No build Linux o teste passava.
- **Correção:** o teste normaliza o fim de linha ao ler o fonte (como os demais testes do repositório). Nenhuma asserção mudou;
  nenhuma regra financeira mudou. 6/6.
- **Cenários exigidos, executados sobre as definições EXATAS de produção** (`confirm_payment_charge`,
  `record_manual_receivable_payment`, gatilho `guard_receivable_economic_update`; catálogo lido em produção, executado em Postgres
  descartável): `tests/security/payment-late-scenarios-assertions.sql`, **11/11 OK**.

| Cenário | Resultado |
|---|---|
| Pagamento após o vencimento (Pix ainda pendente) | baixa normal, 1 recibo |
| Pix expirado (o `PAYMENT_OVERDUE` cancela a cobrança) e pago depois | RPC recusa → rota registra alerta idempotente de conciliação manual; nada baixado e nada perdido |
| Pix antigo pago depois de outro gerado | o banco só permite **um** Pix pendente por título: o antigo já está cancelado e cai no caso anterior; em teste defensivo com os dois pendentes, o 2º vira crédito integral |
| Pagamento após baixa manual parcial (Pix de 150 gerado antes de 80 em dinheiro) | aplica 70, **80 viram crédito** |
| Canais simultâneos (Pix confirmado e dinheiro lançado) | as duas rotinas travam o mesmo título; o segundo vira crédito |
| Recebimento superior ao saldo | excedente em crédito com a **mesma origem** (assinatura/contrato) do título |
| Webhook repetido | idempotente pelo status: sem 2º recibo nem 2º crédito (também `billing_webhook_events` com reserva atômica) |
| Fora de ordem (cancelamento depois do pagamento) | `OVERDUE`/`DELETED` só alteram cobrança `pending`; paga não regride |
| Cobrança cancelada com confirmação posterior | revisão manual (alerta por cobrança, sem duplicar) |
| Recibo sem duplicação (repetição do lançamento manual) | mesmo `operation_id` devolve o mesmo resultado |
| Cancelar título com Pix pendente | bloqueado pelo banco ("exige conciliação") |

## 2. Rotina automática `/api/cron/altnix-service-finance`

- **Nada a executa em produção.** Provas (02/12/2026): pg_cron do Jornal IR só tem 4 jobs (matérias/edições agendadas,
  Telegram da agenda, separação de matérias); pg_cron do Informativo (8 jobs) e Vault sem URL dessa rota; Platform sem pg_cron;
  `apps/sistema/vercel.json` sem `crons`; e o rastro objetivo: `altnix_operational.finance_daily_progress` está **vazio** (a 1ª
  chamada da RPC sempre grava a linha).
- **Impacto hoje: nenhum.** Produção tem 0 vínculos serviço↔venda (`service_binding`), nenhuma política de suspensão
  (`finance_policy`), 0 títulos em aberto e a fila de saída vazia. O único título é o de teste de R$ 5,00.
- **Dependem dela** (quando houver operação real): suspensão/restabelecimento automático do LED, WhatsApp de vencimento,
  atraso e véspera da suspensão, Telegram de vencidos/suspensão/restabelecimento e lembretes de saldo parcial a cada 15 dias.
  Não dependem: confirmação de pagamento (webhook do Asaas, inclusive Telegram e WhatsApp de confirmação).
- **Solução mínima proposta (NÃO aplicada; decisão do proprietário):** reaproveitar o padrão já usado no Jornal IR
  (`invoke_edition_materias_cron`: pg_cron → `net.http_get` → rota, segredo no Vault, sem serviço novo):

  ```sql
  -- 1) Vault (proprietário): segredo igual ao CRON_SECRET do projeto jornalir-sistema
  --    select vault.create_secret('<CRON_SECRET>', 'altnix_service_finance_cron_secret');
  create or replace function public.invoke_altnix_service_finance_cron() returns void
  language plpgsql security definer set search_path = '' as $$
  declare bearer text;
  begin
    -- Sem trabalho possível, não chama a Vercel.
    if not exists (select 1 from altnix_operational.service_binding where enabled)
       and not exists (select 1 from public.receivables where status in ('open','partially_paid')) then
      return;
    end if;
    select decrypted_secret into bearer from vault.decrypted_secrets where name = 'altnix_service_finance_cron_secret' limit 1;
    if bearer is null or length(bearer) < 32 then raise exception 'Segredo da rotina financeira ausente no Vault.'; end if;
    perform net.http_get(url := 'https://controle.altnix.com.br/api/cron/altnix-service-finance',
      headers := jsonb_build_object('Authorization', 'Bearer ' || bearer), timeout_milliseconds := 60000);
  end $$;
  revoke all on function public.invoke_altnix_service_finance_cron() from public, anon, authenticated;
  -- 06:05 e 06:35 (Brasília): a 2ª chamada só continua o lote do dia (25 serviços por chamada) ou retorna "complete".
  select cron.schedule('altnix-service-finance', '5,35 9 * * *', $$select public.invoke_altnix_service_finance_cron();$$);
  ```

  Consumo: no máximo 2 invocações/dia (≈60/mês, 0 enquanto não houver serviço nem título aberto), contra 40 mil/mês atuais.
- **Recuperação de avisos perdidos:** por desenho, lembretes e véspera usam a data exata (sem reenvio tardio): um dia sem a rotina
  perde o aviso daquele dia, sem acumular disparos. O 1º atraso da assinatura tem janela de 7 dias. Suspensão, restabelecimento
  e lembretes de saldo são reavaliados pelo estado atual a cada execução (não acumulam).
- **Consequências de ligar:** a rotina só suspende LED com política configurada (`altnix_configure_finance_default`) e serviço
  no modo herdar com aviso prévio comprovado; WhatsApp, Telegram e lembretes continuam desligados pelas próprias chaves.

## 3. Financeiro integrado, recebimentos e recibos

- Travas do banco conferidas em produção: 1 Pix pendente por título; 1 título por parcela de venda
  (`commercial_sale_id, installment_number`) e por competência de assinatura; crédito único por cobrança de origem; despacho
  de WhatsApp único por evento/entidade/ocorrência/cliente; Telegram único por `event_key`.
- Cobrança só nasce de ação explícita (`createPixChargeAction` pelo botão "Gerar Pix"); nenhuma página cria cobrança ao abrir.
- Pix desatualizado após recebimento parcial: regra `staleChargeState` (envio e prévia recusados, QR oculto no link público,
  alerta para gerar novo Pix com o saldo ou valor escolhido ≤ saldo) — já existente, conferida.
- Informativo: tenant principal não carrega faturas legadas (início, `/finance` e portal); as 13 faturas legadas preservadas.
- Portal do cliente: uma consulta por abertura da aba (sem polling); falha = "indisponível" (sem valores falsos); isolamento
  sessão → membro ativo do anunciante → tenant principal → cliente canônico do Jornal.

## 4. Registros de teste

- Jornal IR: único título é o teste de R$ 5,00 (`adc14e35…`), ainda nos totais. Script pronto e conferido nesta data
  (`docs/operacao/classificar-teste-5-reais-20261129.sql`: título, valor, status, cliente com 1 título, 1 proprietário ativo):
  **aguarda autorização** para executar. Não exclui nada; recibo e referências do Asaas preservados.
- Informativo: 13 faturas legadas do tenant principal (financeiro congelado), fora de qualquer tela ativa.

## 5. WhatsApp e Telegram

- Catálogo em código é a fonte da verdade; `docs/operacao/whatsapp-templates-meta-20261127.md` corrigido (frase obrigatória
  de atraso, ordem das variáveis do recibo e `aviso_suspensao_ir`). Aprovados e em uso: `fatura_disponivel`,
  `confirmacao_pagamento_ir`. A submeter (UTILITY, pt_BR): `nova_cobranca_ir`, `lembrete_vencimento_ir`,
  `cobranca_em_atraso_ir`, `aviso_suspensao_ir`, `recibo_disponivel_ir`, `servico_suspenso_ir`, `servico_restabelecido_ir`.
- Destinatário: só o campo WhatsApp do cadastro do Jornal (sem fallback). Fila com reserva, "chamada iniciada" antes do envio,
  resultado incerto registrado como `uncertain` e nunca reenviado.
- Telegram financeiro: `FINANCE_TELEGRAM_ENABLED`, `FINANCE_TELEGRAM_BOT_TOKEN`, `FINANCE_TELEGRAM_CHAT_ID`,
  `FINANCE_TELEGRAM_EVENTS`, `FINANCE_TELEGRAM_BASE_URL`; lembretes `FINANCE_PARTIAL_REMINDERS_ENABLED`. Bots de Agenda/Pauta
  (`AGENDA_TELEGRAM_*`) e de contratos (`CONTRACTS_TELEGRAM_*`) são independentes.

## 6. Roteiro único de homologação real (Asaas oficial) — ações do proprietário marcadas com ▶

Pré-requisitos: rotina da seção 2 decidida; templates desejados aprovados; sem repetir teste de conexão/autenticação.
1. ▶ Classificar o teste de R$ 5,00 (script da seção 4).
2. ▶ Criar uma venda real de baixo valor para um cliente de teste com WhatsApp do proprietário (cadastro do Jornal).
3. Conferir o título gerado pela venda (1 por parcela) e que nenhuma cobrança nasceu sozinha.
4. ▶ Lançar R$ 1,00 em dinheiro (recebimento parcial) → saldo e histórico; o título fica "parcialmente pago".
5. ▶ "Gerar Pix" com o saldo → ▶ pagar pelo app do banco → conferir: baixa pelo webhook, recibo único, saldo zero,
   sininho e (se ligado) Telegram/WhatsApp de confirmação.
6. ▶ Repetir o pagamento do mesmo QR (se o banco permitir) ou pagar Pix já cancelado → conferir alerta de conciliação manual
   e crédito, sem recibo duplicado.
7. Portal do cliente: ver serviço, histórico, recibo e saldo; isolamento com outro login de cliente.
8. LED (somente após decisão de ativar a suspensão): serviço vinculado, tolerância 3 dias, aviso da véspera, suspensão no 4º dia
   só do serviço, regularização → restabelecimento automático.

## 7. Consumo

- Jornal IR: pg_cron já só chama a Vercel com trabalho (correções de 28/11); sininho só com aba visível; nenhum polling
  financeiro.
- Informativo: `media-expiry` chamava a Vercel 288×/dia sem trabalho (≈8,6 mil/mês, ~21% das 40 mil invocações informadas).
  Migration preparada no Informativo (`20261202150000_media_expiry_skip_when_idle.sql`, não aplicada; número escolhido para não coincidir com o `20261202100000` do Jornal IR). `equipment-master-sync`
  (96×/dia) **mantido**: a fila reversa fica no banco da Platform e um filtro no Informativo não a enxerga.
- Medição por rota na Vercel (Observability) depende do login na conta oficial.

## 8. Portal público (`jornalir.vercel.app`)

Conferido em 390 e 1.280 px: início, matéria, editoria, Jornal Online (visualizador de 24 páginas, abrir/baixar/tela cheia),
contato e anúncios — sem rolagem lateral, imagem quebrada ou erro de console; galeria abre o visualizador; PWA (manifest e
service worker); metadados Open Graph/Twitter completos. **Corrigido:** editorias do cabeçalho passavam por baixo da busca em
1.024/1.100/1.280 px (commit `0ecec630`). Observação: `robots.txt`/`sitemap.xml` não existem (nunca existiram) — decidir na
troca do domínio.

## 9. Vercel (conta oficial, consulta de 02/12/2026; somente nomes de variáveis, nenhum valor lido)

- Crons: `jornalir-sistema` e `jornalir` **nenhum** (confirma a seção 2); `altnix-informativo`: `/api/internal/billing/reconcile`
  (03:15 UTC) e `/api/internal/media/expire` (03:20 UTC, garantia diária além do pg_cron); `altnix-platform`:
  `/api/internal/media/purge` (03:30 UTC).
- `jornalir-sistema` (produção) já tem: `CRON_SECRET`, `ASAAS_*`, `WHATSAPP_TOKEN` (aceito pelo código como alternativa a
  `WHATSAPP_ACCESS_TOKEN`), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_PAYMENT_CONFIRMED_TEMPLATE`, `AGENDA_TELEGRAM_*`,
  `SITE_REQUEST_TELEGRAM_ENABLED`, `JORNALIR_FINANCE_BRIDGE_*`, `JORNALIR_SERVICE_FINANCE_WORKER_ENABLED`.
- **Ausentes (ativação depende do proprietário):** `WHATSAPP_AUTOMATIC_FINANCE_ENABLED`, `JORNALIR_NOTIFICATION_TEST_CLASSIFICATION_DONE`,
  `WHATSAPP_FINANCE_NOTIFICATIONS_SINCE`, `WHATSAPP_TEMPLATE_*` (7, após aprovação na Meta), `WHATSAPP_RECEIPT_PORTAL_READY`,
  `WHATSAPP_WEBHOOK_ENABLED`/`WHATSAPP_WEBHOOK_VERIFY_TOKEN`/`WHATSAPP_APP_SECRET` (status de entrega), `FINANCE_TELEGRAM_*`
  (5) e `FINANCE_PARTIAL_REMINDERS_ENABLED`. `WHATSAPP_BILLING_TEMPLATE` usa o padrão `fatura_disponivel` quando ausente.

## 10. Conferência definitiva (02/12/2026, estado real da produção)

- **Quem aciona `/api/cron/altnix-service-finance`: ninguém.** pg_cron do Jornal IR (4 jobs: matérias agendadas, edições, agenda
  Telegram e separação de matérias, 1.440 execuções/24 h cada, 0 falhas) e do Informativo (8 jobs; destinos no Vault:
  monitoramento de telas, feriados, expiração de mídia, patrimônio, clima/câmbio, leituras de apresentação); Platform sem pg_cron;
  nenhuma função SQL dos três bancos contém a URL da rota (só a RPC `altnix_run_daily_service_finance`, que usa o texto como
  nome de trava); nenhum job cita `service-finance`; crons da Vercel: `jornalir-sistema` e `jornalir` vazios; n8n local
  (`altnix-n8n`, Botnix): 1 workflow, "01 - WhatsApp Inbound (MVP)", gatilho webhook do bridge, sem agenda e sem URL do
  Jornal IR; `finance_daily_progress` vazio (a RPC nunca executou).
- **`media-expiry` (Informativo):** a mesma rota é chamada pelo pg_cron (288/24 h, 0 falhas) e pelo cron diário da Vercel
  (03:20 UTC). O processamento é idempotente; o cron diário da Vercel permanece como garantia (1/dia). A migration
  (`20261202150000`) só filtra o pg_cron: as condições são as mesmas seleções da rota (expiração, troca programada e aviso a
  retentar em toda execução; manutenção física na 1ª execução de cada hora). Não toca `equipment-master-sync-retry`,
  `screen-connectivity-monitor` nem dados de exibição/comprovação.
- **Portal:** produção `dpl_sRYHvWMzF3nrN31Xp3dKaxbpq2Ji` (01/12 11:51 UTC); a correção do menu (`0ecec630`) não está em
  nenhuma branch remota, logo não está publicada.
