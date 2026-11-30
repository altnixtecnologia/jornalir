-- Notificações de solicitações comerciais do portal público (assinatura, publicidade, contratação combinada).
-- Preparada localmente, NÃO aplicada em produção.
--
-- Reaproveita o que existe:
--  * sininho do IR Controle = public.admin_notifications (contador de não lidas, marcação individual/geral, histórico,
--    RLS de equipe ativa, event_key UNIQUE contra duplicidade); só acrescenta o tipo 'site_request';
--  * grupo "Agenda e Pauta" = bot e grupo da agenda, enviado pela rota que o pg_cron EXISTENTE
--    (invoke_agenda_telegram_cron) já chama; a função apenas passa a considerar "há aviso de solicitação pendente".
-- Nenhum novo cron, webhook ou polling. O aviso nasce de um INSERT real em site_interest_requests (gatilho), então
-- só existe para solicitação efetivamente gravada. Falha do aviso NUNCA impede nem desfaz a solicitação do visitante.

-- 1. Tipo de aviso no sininho ----------------------------------------------------------------------------
alter table public.admin_notifications drop constraint if exists admin_notifications_kind_check;
alter table public.admin_notifications add constraint admin_notifications_kind_check
  check (kind in ('payment_received','payment_cancelled','payment_overdue','whatsapp_failed','system','site_request'));

-- 2. Fila idempotente do envio ao grupo (uma linha por solicitação) -------------------------------------
create table public.site_request_telegram_dispatches (
  request_id uuid primary key references public.site_interest_requests (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','sending','sent','failed','uncertain')),
  attempts integer not null default 0 check (attempts between 0 and 3),
  provider_message_id text,
  error_message text check (error_message is null or char_length(error_message) <= 300),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
comment on table public.site_request_telegram_dispatches is
  'Aviso ao grupo Agenda e Pauta por solicitação do portal. pending -> sending (reivindicado) -> sent/failed/uncertain; uncertain nunca é reenviado.';
create index site_request_telegram_dispatches_pending_idx on public.site_request_telegram_dispatches (created_at) where status in ('pending','failed');
alter table public.site_request_telegram_dispatches enable row level security;
revoke all on public.site_request_telegram_dispatches from public, anon, authenticated;
grant select, insert, update on public.site_request_telegram_dispatches to service_role;

-- 3. Gatilho: solicitação gravada -> sininho + fila do grupo -------------------------------------------
create function public.notify_site_interest_request()
returns trigger language plpgsql security definer set search_path = '' as $trg$
declare v_label text;
begin
  v_label := case new.request_type
    when 'subscription' then 'Assinatura do jornal'
    when 'advertising' then 'Interesse em publicidade'
    when 'mixed' then 'Contratação combinada'
    else 'Solicitação do site' end;
  begin
    insert into public.admin_notifications(kind, title, message, href, entity_type, entity_id, event_key)
    values ('site_request', 'Nova solicitação: ' || v_label,
            new.name || coalesce(' • ' || new.company, '') || coalesce(' • ' || new.city, ''),
            '/sistema/publicidade/solicitacoes', 'site_interest_request', new.id, 'site_request:' || new.id::text)
    on conflict (event_key) do nothing;
    insert into public.site_request_telegram_dispatches(request_id) values (new.id) on conflict do nothing;
  exception when others then
    -- O aviso é secundário: a solicitação do visitante já foi aceita e não pode ser perdida.
    raise warning 'notify_site_interest_request: aviso não registrado (%).', sqlerrm;
  end;
  return new;
end;$trg$;
revoke all on function public.notify_site_interest_request() from public, anon, authenticated;

create trigger site_interest_requests_notify
  after insert on public.site_interest_requests
  for each row execute function public.notify_site_interest_request();

-- 4. Reivindicação atômica do lote e conclusão ------------------------------------------------------------
create function public.claim_site_request_telegram(p_limit integer)
returns table(request_id uuid, request_type text, name text, company text, city text, source text, created_at timestamptz)
language plpgsql security invoker set search_path = '' as $claim$
begin
  if p_limit is null or p_limit not between 1 and 20 then return; end if;
  return query
  with picked as (
    select d.request_id from public.site_request_telegram_dispatches d
     where d.status in ('pending','failed') and d.attempts < 3
     order by d.created_at limit p_limit for update skip locked
  ), upd as (
    update public.site_request_telegram_dispatches d
       set status = 'sending', attempts = d.attempts + 1
      from picked where d.request_id = picked.request_id
    returning d.request_id
  )
  select r.id, r.request_type, r.name, r.company, r.city, r.source, r.created_at
    from upd join public.site_interest_requests r on r.id = upd.request_id
   order by r.created_at;
end;$claim$;
revoke all on function public.claim_site_request_telegram(integer) from public, anon, authenticated;
grant execute on function public.claim_site_request_telegram(integer) to service_role;

create function public.finish_site_request_telegram(p_request_id uuid, p_status text, p_provider_id text, p_error text)
returns void language plpgsql security invoker set search_path = '' as $fin$
begin
  if p_status not in ('sent','failed','uncertain') then raise exception 'status inválido'; end if;
  update public.site_request_telegram_dispatches
     set status = p_status, provider_message_id = p_provider_id, error_message = left(p_error, 300), finished_at = now()
   where request_id = p_request_id and status = 'sending';
end;$fin$;
revoke all on function public.finish_site_request_telegram(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.finish_site_request_telegram(uuid, text, text, text) to service_role;

-- 5. O pg_cron EXISTENTE também considera aviso de solicitação pendente (mesma função, mesma assinatura) --
create or replace function public.invoke_agenda_telegram_cron()
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
  bearer text;
  cur timestamp := date_trunc('minute', now() at time zone 'America/Sao_Paulo');
begin
  if not exists (
    select 1 from public.agenda_events e
     where e.status = 'scheduled'
       and e.reminder_minutes is not null
       and e.start_time is not null
       and e.event_date between cur::date and cur::date + 1
       and (e.event_date + e.start_time) - make_interval(mins => e.reminder_minutes) <= cur + interval '1 minute'
       and (e.event_date + e.start_time) - make_interval(mins => e.reminder_minutes) + interval '11 minutes' > cur
  ) and not exists (
    select 1 from public.site_request_telegram_dispatches d where d.status in ('pending','failed') and d.attempts < 3
  ) then
    return;
  end if;
  select decrypted_secret into bearer from vault.decrypted_secrets
   where name = 'agenda_telegram_cron_secret' limit 1;
  if bearer is null or length(bearer) < 32 then
    raise exception 'Agenda cron nao configurado no Vault.';
  end if;
  perform net.http_get(
    url := 'https://controle.altnix.com.br/api/cron/agenda-telegram',
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer),
    timeout_milliseconds := 15000
  );
end;
$fn$;
revoke all on function public.invoke_agenda_telegram_cron() from public, anon, authenticated;
