-- Resumo financeiro em lote (somente leitura) para o Altnix Informativo.
-- Justificativa: totais de carteira e resumos por cliente exigem agregação
-- por conjunto (GROUP BY); o PostgREST não agrega, e somar cliente a cliente
-- reproduziria o N+1. A função NÃO altera dados, NÃO cria motor financeiro
-- paralelo e usa as mesmas definições do contas a receber:
--  * saldo = original_amount - recebimentos sem estorno (reversed_at is null);
--  * vencido = saldo > 0, status open/partially_paid e due_date < p_today;
--  * títulos classificados como teste (report_excluded_at) ficam fora;
--  * escopo = clientes ativos com exportação digital habilitada E presentes
--    em p_client_ids (allowlist definida pelo servidor, nunca pelo navegador).
create or replace function public.altnix_finance_portfolio_summary(
  p_client_ids uuid[],
  p_subset uuid[],
  p_period_start date,
  p_period_end date,
  p_status text,
  p_offset integer,
  p_limit integer,
  p_today date
) returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_client_ids is null or coalesce(array_length(p_client_ids, 1), 0) > 500
     or p_period_start is null or p_period_end is null or p_period_end < p_period_start
     or p_period_end - p_period_start > 366 or p_today is null
     or p_offset is null or p_offset < 0 or p_limit is null or p_limit < 1 or p_limit > 50
     or (p_subset is not null and array_length(p_subset, 1) > 50)
     or (p_status is not null and p_status not in ('overdue','upcoming','settled','none')) then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;

  with scope as (
    select c.id
    from public.clients c
    join public.client_digital_export_permissions p on p.client_id = c.id and p.enabled
    where c.status = 'active' and c.id = any (p_client_ids)
  ),
  open_titles as (
    select r.client_id, r.id, r.due_date,
           r.original_amount - coalesce(paid.total, 0) as balance
    from public.receivables r
    join scope s on s.id = r.client_id
    left join lateral (
      select sum(x.amount) as total from public.receivable_receipts x
      where x.receivable_id = r.id and x.reversed_at is null
    ) paid on true
    where r.report_excluded_at is null and r.status in ('open','partially_paid')
  ),
  per_title as (
    select * from open_titles where balance > 0
  ),
  per_client_open as (
    select client_id,
           sum(balance) as outstanding,
           coalesce(sum(balance) filter (where due_date < p_today), 0) as overdue,
           count(*) as open_count,
           count(*) filter (where due_date < p_today) as overdue_count,
           min(due_date) filter (where due_date >= p_today) as next_due
    from per_title group by client_id
  ),
  per_client_receipts as (
    select r.client_id,
           max(x.received_at) as last_receipt,
           coalesce(sum(x.amount) filter (where x.received_at between p_period_start and p_period_end), 0) as received_period
    from public.receivables r
    join scope s on s.id = r.client_id
    join public.receivable_receipts x on x.receivable_id = r.id and x.reversed_at is null
    where r.report_excluded_at is null
    group by r.client_id
  ),
  per_client_titles as (
    select r.client_id, count(*) as title_count
    from public.receivables r join scope s on s.id = r.client_id
    where r.report_excluded_at is null and r.status <> 'cancelled'
    group by r.client_id
  ),
  summary as (
    select s.id as client_id,
           coalesce(o.outstanding, 0) as outstanding,
           coalesce(o.overdue, 0) as overdue,
           coalesce(o.outstanding, 0) - coalesce(o.overdue, 0) as not_due,
           coalesce(o.open_count, 0) as open_count,
           coalesce(o.overdue_count, 0) as overdue_count,
           o.next_due,
           rc.last_receipt,
           coalesce(rc.received_period, 0) as received_period,
           case when coalesce(o.overdue_count, 0) > 0 then 'overdue'
                when coalesce(o.open_count, 0) > 0 then 'upcoming'
                when coalesce(t.title_count, 0) > 0 then 'settled'
                else 'none' end as status
    from scope s
    left join per_client_open o on o.client_id = s.id
    left join per_client_receipts rc on rc.client_id = s.id
    left join per_client_titles t on t.client_id = s.id
  ),
  filtered as (
    select * from summary
    where (p_subset is null or client_id = any (p_subset))
      and (p_status is null or status = p_status)
  ),
  page as (
    select f.*,
           (select count(*) from public.commercial_contract_packages k where k.client_id = f.client_id) as contracts,
           (select count(*) from public.commercial_contract_services v
              join public.commercial_contract_packages k on k.id = v.package_id where k.client_id = f.client_id) as services
    from filtered f
    order by f.overdue desc, f.next_due asc nulls last, f.client_id
    offset p_offset limit p_limit
  ),
  upcoming as (
    select due_date, sum(balance) as amount, count(*) as titles
    from per_title where due_date >= p_today
    group by due_date order by due_date limit 5
  )
  select jsonb_build_object(
    'asOf', now(),
    'periodStart', p_period_start,
    'periodEnd', p_period_end,
    'today', p_today,
    'portfolio', jsonb_build_object(
      'customers', (select count(*) from summary),
      'outstanding', coalesce((select sum(outstanding) from summary), 0),
      'overdue', coalesce((select sum(overdue) from summary), 0),
      'notDue', coalesce((select sum(not_due) from summary), 0),
      'receivedInPeriod', coalesce((select sum(received_period) from summary), 0),
      'counts', jsonb_build_object(
        'overdue', (select count(*) from summary where status = 'overdue'),
        'upcoming', (select count(*) from summary where status = 'upcoming'),
        'settled', (select count(*) from summary where status = 'settled'),
        'none', (select count(*) from summary where status = 'none')),
      'upcomingDueDates', coalesce((select jsonb_agg(jsonb_build_object('dueDate', due_date, 'amount', amount, 'titles', titles) order by due_date) from upcoming), '[]'::jsonb)
    ),
    'total', (select count(*) from filtered),
    'offset', p_offset,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'canonicalClientId', client_id, 'outstanding', outstanding, 'overdue', overdue,
        'notDue', not_due, 'openCount', open_count, 'overdueCount', overdue_count,
        'nextDueDate', next_due, 'lastReceiptDate', last_receipt,
        'receivedInPeriod', received_period, 'status', status,
        'contracts', contracts, 'services', services)
      order by overdue desc, next_due asc nulls last, client_id) from page), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.altnix_finance_portfolio_summary(uuid[], uuid[], date, date, text, integer, integer, date) from public, anon, authenticated;
grant execute on function public.altnix_finance_portfolio_summary(uuid[], uuid[], date, date, text, integer, integer, date) to service_role;
