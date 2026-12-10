-- Rotina financeira diária: só chama a Vercel quando houver trabalho (06/12/2026). Preparada localmente, NÃO aplicada.
--
-- Contexto: 20261202170000 criou o job 'altnix-service-finance-daily' (pg_cron → net.http_get → /api/cron/altnix-service-finance).
-- A função chamava a rota todos os dias, mesmo sem nada a processar. Aqui ela passa a sair cedo (retorna null, sem
-- requisição HTTP) quando não existe:
--   * vínculo serviço↔venda habilitado (suspensão/restabelecimento automático);
--   * título em aberto ou parcialmente pago (WhatsApp/Telegram de vencimento, atraso, véspera e saldo parcial);
--   * evento na fila de saída ainda não entregue (retentativas ao Informativo);
--   * recibo dos últimos 3 dias ainda sem aviso "recibo disponível" (título já quitado não fica em aberto);
--   * aviso ao cliente pendente na fila durável (nova tentativa programada);
--   * aviso do Telegram financeiro com falha ainda dentro do limite de tentativas.
-- Qualquer um desses basta para chamar a rota, que mantém todas as suas travas e chaves (nada é ligado aqui).
-- NÃO altera o job (agenda, estado ativo/inativo), o segredo do Vault, a URL, nem regras comerciais ou financeiras.
create or replace function public.altnix_service_finance_has_work()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from altnix_operational.service_binding where enabled)
      or exists (select 1 from public.receivables where status in ('open', 'partially_paid'))
      or exists (select 1 from altnix_operational.service_outbox where delivered_at is null)
      or exists (select 1 from public.receivable_receipts rr
                  where rr.reversed_at is null and rr.received_at >= now() - interval '3 days'
                    and not exists (select 1 from public.customer_notification_dispatches d
                                     where d.event_type = 'receipt_available' and d.entity_id = rr.id))
      or exists (select 1 from public.customer_notification_dispatches where status = 'pending' and attempts < max_attempts)
      or exists (select 1 from public.finance_telegram_dispatches where status = 'failed' and attempts < 3);
$$;
revoke all on function public.altnix_service_finance_has_work() from public, anon, authenticated;

create or replace function public.invoke_altnix_service_finance_cron()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  bearer text;
  request_id bigint;
begin
  -- Sem trabalho possível: nenhuma chamada HTTP (0 invocações na Vercel).
  if not public.altnix_service_finance_has_work() then
    return null;
  end if;
  select decrypted_secret into bearer from vault.decrypted_secrets
   where name = 'edition_materias_cron_secret' limit 1;
  if bearer is null or length(bearer) < 32 then
    raise exception 'Rotina financeira diária sem segredo no Vault (edition_materias_cron_secret).';
  end if;
  select net.http_get(
    url := 'https://controle.altnix.com.br/api/cron/altnix-service-finance',
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer),
    timeout_milliseconds := 60000
  ) into request_id;
  return request_id;
end;
$$;
revoke all on function public.invoke_altnix_service_finance_cron() from public, anon, authenticated;
