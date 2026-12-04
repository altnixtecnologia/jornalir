-- Rollback de 20261209100000 (P0 dos pushes). Volta exatamente ao comportamento de 20261201120000:
-- remove a campainha e a condição de push; o job por minuto (mesmo nome) volta a olhar só Agenda/Telegram.
-- Não toca em dados de notificações, entregas, convites ou na Agenda.
begin;
drop trigger if exists notification_events_kick_push_worker on public.notification_events;
drop trigger if exists agenda_event_invitees_kick_push_worker on public.agenda_event_invitees;
drop trigger if exists agenda_event_invitees_kick_push_worker_upd on public.agenda_event_invitees;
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
drop function if exists public.kick_agenda_push_worker();
drop function if exists public.call_agenda_push_worker(text);
drop function if exists public.push_work_pending();
drop table if exists public.push_worker_kicks;
delete from supabase_migrations.schema_migrations where version = '20261209100000';
commit;
