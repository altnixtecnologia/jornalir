-- Decisões comerciais de 30/11/2026 (financeiro, suspensão e notificações). PREPARADA LOCALMENTE; NÃO aplicada em produção.
-- Depende de 20261127110057, 20261127150000, 20261127170000, 20261127200000, 20261201100000, 20261201110000 e 20261201120000.
--
-- Reaproveita os mecanismos existentes, sem novo cron, webhook ou polling (tudo é lido pela rotina diária já existente):
--  1) Tolerância padrão das condições contratuais: 10 -> 3 dias corridos (suspensão automática no 4º dia). Só a linha de
--     padrões ainda nunca alterada por um administrador é atualizada; snapshots acordados e contratos não mudam.
--  2) Tolerância efetiva da suspensão automática (modo "herdar"): usa a tolerância ACORDADA na contratação (snapshot finalizado)
--     e, sem ela, o padrão operacional. O padrão operacional continua obrigatório para ligar (nenhuma ativação implícita).
--  3) WhatsApp ao cliente: aviso de suspensão no dia anterior (só serviços com suspensão automática ativa e débito ainda
--     vencido), lembrete de vencimento também para assinaturas e um único aviso de atraso por ocorrência de inadimplência da
--     assinatura. Mesma fila idempotente (customer_notification_dispatches); nada é enviado aqui.
--  4) Lembretes INTERNOS de saldo parcial vencido a cada 15 dias (sininho agrupado + Telegram financeiro), com registro
--     idempotente; a contagem reinicia a cada novo recebimento e para com a quitação/cancelamento. Sem WhatsApp ao cliente.
-- Nada aqui envia mensagem, cria cobrança, altera título, recibo, autorização operacional ou dado histórico.

-- 1. Tolerância padrão -------------------------------------------------------------------------------------------------
alter table public.commercial_contract_default_terms alter column suspension_grace_days set default 3;
update public.commercial_contract_default_terms
   set suspension_grace_days = 3
 where singleton and suspension_grace_days = 10 and updated_by is null;

-- 2. Tolerância efetiva: acordada na contratação > padrão operacional (modo herdar) --------------------------------------
create or replace function public.altnix_effective_grace(p_service uuid)
returns integer language sql stable security invoker set search_path = '' as $eff$
  select case
    when b.financial_grace_days is not null then b.financial_grace_days
    when b.financial_inherit_default
         and exists (select 1 from altnix_operational.finance_policy p where p.singleton and p.default_grace_days is not null) then
      coalesce(
        (select case when jsonb_typeof(t.terms -> 'suspensionGraceDays') = 'number'
                       and (t.terms ->> 'suspensionGraceDays') ~ '^[0-9]{1,2}$'
                       and (t.terms ->> 'suspensionGraceDays')::integer between 0 and 30
                     then (t.terms ->> 'suspensionGraceDays')::integer end
           from public.commercial_contract_package_terms t
          where t.package_id = b.package_id and t.confirmed_at is not null),
        (select p.default_grace_days from altnix_operational.finance_policy p where p.singleton))
  end
  from altnix_operational.service_binding b where b.service_id = p_service and b.enabled;
$eff$;
revoke all on function public.altnix_effective_grace(uuid) from public, anon, authenticated;
grant execute on function public.altnix_effective_grace(uuid) to service_role;

-- 3. WhatsApp ao cliente ------------------------------------------------------------------------------------------------
alter table public.customer_notification_dispatches drop constraint if exists customer_notification_dispatches_event_type_check;
alter table public.customer_notification_dispatches add constraint customer_notification_dispatches_event_type_check
  check (event_type in (
    'new_obligation','due_soon','overdue','suspension_notice','receipt_available','service_suspended','service_restored',
    'manual_billing','manual_confirmation','manual_receipt'));

-- Candidatos em lote (uma consulta por ciclo). Substitui o uso da v1 pela rotina; a v1 permanece (compatibilidade).
--  * new_obligation / overdue genérico: mesma regra da v1 (publicidade de clientes integrados), mas o atraso genérico NÃO vale
--    para título ligado a serviço com suspensão automática ativa (esse recebe somente o aviso da véspera, sem repetição);
--  * due_soon: publicidade (v1) + assinaturas, quando p_include_subscriptions;
--  * suspension_notice: véspera da suspensão automática (vencimento + tolerância efetiva = hoje), somente se a avaliação
--    financeira atual do serviço ainda indicar atraso em tolerância e o serviço não estiver suspenso;
--  * overdue de assinatura: 1º aviso por ocorrência de inadimplência (nenhum outro título vencido e não quitado da mesma
--    assinatura/cliente mais antigo). Janela de 7 dias a partir de p_subscription_overdue_after para não perder ciclo.
create function public.customer_notification_finance_candidates_v2(
  p_since date, p_today date, p_due_soon_days integer, p_overdue_offsets integer[],
  p_include_subscriptions boolean, p_subscription_overdue_after integer, p_limit integer)
returns table(event_type text, entity_type text, entity_id uuid, occurrence text, client_id uuid,
  client_name text, whatsapp text, reference text, amount numeric, due_date date, event_date date)
language plpgsql stable security invoker set search_path = '' as $cand$
#variable_conflict use_column
begin
  if p_since is null or p_today is null or p_limit is null or p_limit not between 1 and 1000 then return; end if;
  return query
  with base as (
    select v.id, v.client_id, v.status, v.balance, v.due_date, v.created_at, v.source_type, v.commercial_sale_id, v.subscription_id,
           coalesce(nullif(v.description, ''), v.internal_reference) as ref
    from public.receivables_with_balance v
    join public.receivables r on r.id = v.id
    where r.report_excluded_at is null and v.status in ('open','partially_paid') and v.balance > 0
  ), advertising as (
    select b.* from base b
    where b.source_type = 'advertising' and b.commercial_sale_id is not null
      and exists (select 1 from public.client_digital_export_permissions e where e.client_id = b.client_id and e.enabled)
  ), subscription as (
    select b.* from base b where coalesce(p_include_subscriptions, false) and b.source_type = 'subscription'
  ), auto_service as (
    select a.receivable_id, a.service_id, public.altnix_effective_grace(a.service_id) as grace
    from public.receivable_service_allocations a
    join altnix_operational.service_binding sb on sb.service_id = a.service_id and sb.enabled
    where public.altnix_effective_grace(a.service_id) is not null
  ), who as (
    select c.id, c.whatsapp,
      coalesce(case when c.kind = 'individual' then c.full_name else coalesce(c.trade_name, c.company_name) end, 'Cliente') as name
    from public.clients c where c.status = 'active'
  ), notice as (
    select distinct on (e.id) e.id, e.client_id, e.ref, e.balance, e.due_date
    from advertising e
    join auto_service s on s.receivable_id = e.id
    cross join lateral (select public.altnix_assess_service_finance(s.service_id, s.grace) as ev) x
    where e.due_date + s.grace = p_today and e.due_date >= p_since
      and x.ev ->> 'state' = 'grace' and (x.ev ->> 'oldestDue')::date = e.due_date
      and coalesce((select o.payload ->> 'status' from altnix_operational.service_outbox o
                     where o.service_id = s.service_id order by o.revision desc limit 1), '') <> 'suspended'
    order by e.id
  )
  select * from (
    select 'new_obligation'::text as event_type, 'receivable'::text as entity_type, e.id as entity_id, 'created'::text as occurrence,
           e.client_id as client_id, w.name as client_name, w.whatsapp as whatsapp, e.ref as reference,
           e.balance as amount, e.due_date as due_date, e.created_at::date as event_date
    from advertising e join who w on w.id = e.client_id
    where e.created_at::date >= p_since
      and not exists (select 1 from public.customer_notification_dispatches d where d.event_type = 'new_obligation' and d.entity_id = e.id and d.occurrence = 'created' and d.client_id = e.client_id)
    union all
    select 'due_soon', 'receivable', e.id, 'due_soon:' || p_due_soon_days, e.client_id, w.name, w.whatsapp, e.ref,
           e.balance, e.due_date, e.due_date
    from (select * from advertising union all select * from subscription) e join who w on w.id = e.client_id
    where p_due_soon_days between 1 and 15 and e.due_date = p_today + p_due_soon_days and e.due_date >= p_since
      and not exists (select 1 from public.customer_notification_dispatches d where d.event_type = 'due_soon' and d.entity_id = e.id and d.occurrence = 'due_soon:' || p_due_soon_days and d.client_id = e.client_id)
    union all
    select 'overdue', 'receivable', e.id, 'overdue:' || o.off, e.client_id, w.name, w.whatsapp, e.ref,
           e.balance, e.due_date, e.due_date
    from advertising e join who w on w.id = e.client_id
    cross join lateral unnest(coalesce(p_overdue_offsets, '{}'::integer[])) as o(off)
    where o.off between 1 and 60 and e.due_date = p_today - o.off and e.due_date >= p_since
      and not exists (select 1 from auto_service s where s.receivable_id = e.id)
      and not exists (select 1 from public.customer_notification_dispatches d where d.event_type = 'overdue' and d.entity_id = e.id and d.occurrence = 'overdue:' || o.off and d.client_id = e.client_id)
    union all
    select 'suspension_notice', 'receivable', n.id, 'suspension_notice:' || n.due_date, n.client_id, w.name, w.whatsapp, n.ref,
           n.balance, n.due_date, p_today + 1
    from notice n join who w on w.id = n.client_id
    where not exists (select 1 from public.customer_notification_dispatches d where d.event_type = 'suspension_notice' and d.entity_id = n.id and d.occurrence = 'suspension_notice:' || n.due_date and d.client_id = n.client_id)
    union all
    select 'overdue', 'receivable', e.id, 'overdue:first', e.client_id, w.name, w.whatsapp, e.ref,
           e.balance, e.due_date, e.due_date
    from subscription e join who w on w.id = e.client_id
    where p_subscription_overdue_after between 1 and 30
      and p_today - e.due_date between p_subscription_overdue_after and p_subscription_overdue_after + 6
      and e.due_date >= p_since
      and not exists (select 1 from subscription o
                       where o.client_id = e.client_id and o.subscription_id is not distinct from e.subscription_id
                         and o.due_date < e.due_date)
      and not exists (select 1 from public.customer_notification_dispatches d where d.event_type = 'overdue' and d.entity_id = e.id and d.client_id = e.client_id)
  ) q
  limit p_limit;
end;$cand$;
revoke all on function public.customer_notification_finance_candidates_v2(date, date, integer, integer[], boolean, integer, integer) from public, anon, authenticated;
grant execute on function public.customer_notification_finance_candidates_v2(date, date, integer, integer[], boolean, integer, integer) to service_role;

-- 4. Lembretes internos de saldo parcial vencido ---------------------------------------------------------------------------
alter table public.admin_notifications drop constraint if exists admin_notifications_kind_check;
alter table public.admin_notifications add constraint admin_notifications_kind_check
  check (kind in ('payment_received','payment_cancelled','payment_overdue','whatsapp_failed','system','site_request','partial_balance'));

alter table public.finance_telegram_dispatches drop constraint if exists finance_telegram_dispatches_event_type_check;
alter table public.finance_telegram_dispatches add constraint finance_telegram_dispatches_event_type_check
  check (event_type in ('overdue','payment_partial','payment_paid','service_suspended','service_restored','partial_balance_reminder'));
alter table public.finance_telegram_dispatches drop constraint if exists finance_telegram_dispatches_entity_type_check;
alter table public.finance_telegram_dispatches add constraint finance_telegram_dispatches_entity_type_check
  check (entity_type in ('receivable','receipt','service_outbox','payment_charge','reminder_digest'));

-- Registro idempotente: um lembrete por título, último recebimento e ciclo de 15 dias. Novo recebimento => nova base.
create table public.finance_partial_balance_reminders (
  event_key text primary key check (char_length(event_key) between 10 and 200),
  receivable_id uuid not null references public.receivables (id) on delete restrict,
  reminder_date date not null,
  last_receipt_date date not null,
  cycle integer not null check (cycle >= 1),
  balance numeric(12,2) not null check (balance > 0),
  created_at timestamptz not null default now()
);
create index finance_partial_balance_reminders_receivable_idx on public.finance_partial_balance_reminders (receivable_id, created_at desc);
comment on table public.finance_partial_balance_reminders is
  'Lembretes internos (sininho + Telegram financeiro) de saldo parcial vencido, a cada 15 dias desde o último recebimento (ou do vencimento, se posterior). Nunca gera mensagem ao cliente.';
alter table public.finance_partial_balance_reminders enable row level security;
revoke all on public.finance_partial_balance_reminders from public, anon, authenticated;
grant select on public.finance_partial_balance_reminders to authenticated;
grant select, insert on public.finance_partial_balance_reminders to service_role;
create policy finance_partial_balance_reminders_select_finance on public.finance_partial_balance_reminders
  for select to authenticated using (public.staff_can_see_module('financeiro'));

create function public.finance_brl(p_value numeric)
returns text language sql immutable set search_path = '' as $brl$
  select 'R$ ' || replace(replace(replace(to_char(coalesce(p_value, 0), 'FM999G999G990D00'), ',', '#'), '.', ','), '#', '.');
$brl$;
revoke all on function public.finance_brl(numeric) from public, anon;
grant execute on function public.finance_brl(numeric) to authenticated, service_role;

-- Reserva atômica dos lembretes do dia + UM aviso agrupado no sininho. Retorna os títulos reservados (para o Telegram).
create function public.finance_partial_balance_reminders_claim(p_today date, p_interval integer, p_limit integer)
returns table(receivable_id uuid, client_name text, reference text, original_amount numeric, received_total numeric,
  balance numeric, due_date date, last_receipt_date date, cycle integer)
language plpgsql security invoker set search_path = '' as $claim$
#variable_conflict use_column
declare v_count integer; v_first uuid; v_lines text;
begin
  if p_today is null or p_interval is null or p_interval not between 7 and 60 or p_limit is null or p_limit not between 1 and 200 then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('finance-partial-balance-reminders', 0));
  create temporary table if not exists pg_temp.partial_claimed (
    receivable_id uuid, client_name text, reference text, original_amount numeric, received_total numeric,
    balance numeric, due_date date, last_receipt_date date, cycle integer) on commit drop;
  truncate pg_temp.partial_claimed;
  with x as (
    select v.id, v.client_id, v.original_amount, v.total_received, v.balance, v.due_date,
           coalesce(nullif(v.description, ''), v.internal_reference) as ref,
           (select max(rr.received_at) from public.receivable_receipts rr where rr.receivable_id = v.id and rr.reversed_at is null) as last_receipt
    from public.receivables_with_balance v
    join public.receivables r on r.id = v.id
    where r.report_excluded_at is null and v.status = 'partially_paid' and v.balance > 0 and v.total_received > 0
      and v.due_date < p_today
  ), y as (
    select x.*, ((p_today - greatest(x.last_receipt, x.due_date)) / p_interval) as cyc
    from x where x.last_receipt is not null
  ), picked as (
    select y.*, 'partial_balance:' || y.id::text || ':' || y.last_receipt::text || ':' || y.cyc::text as k
    from y
    where y.cyc >= 1
      and not exists (select 1 from public.finance_partial_balance_reminders f
                       where f.event_key = 'partial_balance:' || y.id::text || ':' || y.last_receipt::text || ':' || y.cyc::text)
    order by y.due_date, y.id
    limit p_limit
  ), ins as (
    insert into public.finance_partial_balance_reminders(event_key, receivable_id, reminder_date, last_receipt_date, cycle, balance)
    select p.k, p.id, p_today, p.last_receipt, p.cyc, p.balance from picked p
    on conflict (event_key) do nothing
    returning receivable_id
  )
  insert into pg_temp.partial_claimed
  select p.id,
         coalesce(case when c.kind = 'individual' then c.full_name else coalesce(c.trade_name, c.company_name) end, 'Cliente'),
         p.ref, p.original_amount, p.total_received, p.balance, p.due_date, p.last_receipt, p.cyc
  from picked p join ins on ins.receivable_id = p.id
  join public.clients c on c.id = p.client_id;

  select count(*), min(receivable_id::text)::uuid into v_count, v_first from pg_temp.partial_claimed;
  if v_count > 0 then
    select string_agg(t.client_name || ' — ' || t.reference || ': original ' || public.finance_brl(t.original_amount)
                      || ', recebido ' || public.finance_brl(t.received_total) || ', saldo ' || public.finance_brl(t.balance),
                      '; ' order by t.due_date, t.receivable_id)
      into v_lines from pg_temp.partial_claimed t;
    insert into public.admin_notifications(kind, title, message, href, entity_type, entity_id, event_key)
    values ('partial_balance',
            case when v_count = 1 then 'Saldo parcial vencido sem quitação' else v_count || ' cobranças com saldo parcial vencido' end,
            left(v_lines, 1500),
            case when v_count = 1 then '/sistema/financeiro/contas-a-receber/' || v_first::text else '/sistema/financeiro/contas-a-receber' end,
            case when v_count = 1 then 'receivable' else null end,
            case when v_count = 1 then v_first else null end,
            'partial_balance_digest:' || p_today::text || ':' || md5(v_lines))
    on conflict (event_key) do nothing;
  end if;
  return query select * from pg_temp.partial_claimed order by due_date, receivable_id;
end;$claim$;
revoke all on function public.finance_partial_balance_reminders_claim(date, integer, integer) from public, anon, authenticated;
grant execute on function public.finance_partial_balance_reminders_claim(date, integer, integer) to service_role;
