-- Bot financeiro do Telegram: registro durável de despacho (idempotência) e candidatos de vencimento,
-- suspensão e restabelecimento. Preparada localmente, NÃO aplicada em produção.
-- Depende de 20261127150000 (report_excluded_at), 20261127110057 (altnix_operational) e 20261127200000 (alocações).
--
-- Não cria cron, webhook nem polling: as funções são lidas pela rotina diária existente
-- (/api/cron/altnix-service-finance) e o pagamento confirmado vem do webhook oficial do Asaas.
-- Nada aqui envia mensagem, cria cobrança, altera título, recibo ou autorização operacional.

create table public.finance_telegram_dispatches (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique check (char_length(event_key) between 3 and 200),
  event_type text not null check (event_type in ('overdue','payment_partial','payment_paid','service_suspended','service_restored')),
  entity_type text not null check (entity_type in ('receivable','receipt','service_outbox','payment_charge')),
  entity_id uuid not null,
  status text not null default 'sending' check (status in ('sending','sent','failed','uncertain')),
  attempts integer not null default 1 check (attempts between 1 and 3),
  provider_message_id text,
  error_message text check (error_message is null or char_length(error_message) <= 300),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
comment on table public.finance_telegram_dispatches is
  'Reserva idempotente dos avisos do bot financeiro. A reserva vem ANTES do envio; "uncertain" nunca é reenviado automaticamente, "failed" (definitivo) pode ser retomado até 3 tentativas.';
create index finance_telegram_dispatches_entity_idx on public.finance_telegram_dispatches (entity_type, entity_id);

alter table public.finance_telegram_dispatches enable row level security;
revoke all on public.finance_telegram_dispatches from public, anon, authenticated;
grant select, insert, update on public.finance_telegram_dispatches to service_role;

-- Reserva atômica: 1ª tentativa insere; "failed" definitivo pode ser retomado (até 3). Retorna true se este chamador deve enviar.
create function public.finance_telegram_claim(p_event_key text, p_event_type text, p_entity_type text, p_entity_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $claim$
declare v_rows integer;
begin
  insert into public.finance_telegram_dispatches(event_key, event_type, entity_type, entity_id)
  values (p_event_key, p_event_type, p_entity_type, p_entity_id)
  on conflict (event_key) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then return true; end if;
  update public.finance_telegram_dispatches
     set status = 'sending', attempts = attempts + 1, error_message = null, finished_at = null
   where event_key = p_event_key and status = 'failed' and attempts < 3;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;$claim$;
revoke all on function public.finance_telegram_claim(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.finance_telegram_claim(text, text, text, uuid) to service_role;

-- Títulos vencidos há 1 a 3 dias (janela curta: nunca inunda com histórico). Teste classificado fica de fora.
create function public.finance_telegram_overdue_candidates(p_today date, p_limit integer)
returns table(receivable_id uuid, client_name text, competency_date date, due_date date, amount numeric, services text[])
language plpgsql stable security invoker set search_path = '' as $ov$
#variable_conflict use_column
begin
  if p_today is null or p_limit is null or p_limit not between 1 and 200 then return; end if;
  return query
  select v.id,
         coalesce(case when c.kind = 'individual' then c.full_name else coalesce(c.trade_name, c.company_name) end, 'Cliente'),
         r.competency_date, v.due_date, v.balance,
         coalesce((select array_agg(distinct s.service_title order by s.service_title)
                     from public.receivable_service_allocations a
                     join public.commercial_contract_services s on s.id = a.service_id
                    where a.receivable_id = v.id), '{}'::text[])
  from public.receivables_with_balance v
  join public.receivables r on r.id = v.id
  join public.clients c on c.id = v.client_id
  where r.report_excluded_at is null
    and v.status in ('open','partially_paid') and v.balance > 0
    and v.due_date < p_today and v.due_date >= p_today - 3
    and not exists (select 1 from public.finance_telegram_dispatches d where d.event_key = 'overdue:' || v.id::text and (d.status <> 'failed' or d.attempts >= 3))
  order by v.due_date, v.id
  limit p_limit;
end;$ov$;
revoke all on function public.finance_telegram_overdue_candidates(date, integer) from public, anon, authenticated;
grant execute on function public.finance_telegram_overdue_candidates(date, integer) to service_role;

-- Suspensão/restabelecimento EFETIVOS (confirmados pelo Informativo), só o serviço do débito.
-- Mesma regra dos avisos ao cliente, mas com deduplicação própria (independe do WhatsApp).
create function public.finance_telegram_service_candidates(p_since timestamptz, p_limit integer)
returns table(event_type text, event_id uuid, client_name text, service_title text, event_at timestamptz)
language plpgsql stable security invoker set search_path = '' as $svc$
#variable_conflict use_column
begin
  if p_since is null or p_limit is null or p_limit not between 1 and 200 then return; end if;
  return query
  select case when o.payload->>'status' = 'suspended' then 'service_suspended' else 'service_restored' end,
         o.event_id,
         coalesce(case when c.kind = 'individual' then c.full_name else coalesce(c.trade_name, c.company_name) end, 'Cliente'),
         coalesce(s.service_title, 'Serviço'),
         o.delivered_at
  from altnix_operational.service_outbox o
  join altnix_operational.service_binding b on b.service_id = o.service_id and b.enabled
  join public.commercial_contract_services s on s.id = b.service_id
  join public.clients c on c.id = b.client_id and c.status = 'active'
  where o.delivered_at is not null and o.delivered_at >= p_since and o.decision_origin = 'finance'
    and o.revision = (select max(t.revision) from altnix_operational.service_outbox t where t.service_id = o.service_id)
    and not exists (select 1 from public.finance_telegram_dispatches d
                     where d.event_key = 'service:' || o.event_id::text and (d.status <> 'failed' or d.attempts >= 3))
    and (o.payload->>'status' = 'suspended'
         or (o.payload->>'status' = 'authorized' and exists (
              select 1 from altnix_operational.service_outbox p
              where p.service_id = o.service_id and p.revision = o.revision - 1 and p.payload->>'status' = 'suspended')))
  order by o.delivered_at
  limit p_limit;
end;$svc$;
revoke all on function public.finance_telegram_service_candidates(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.finance_telegram_service_candidates(timestamptz, integer) to service_role;
