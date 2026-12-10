-- Rollback da campainha experimental (20261212100000). Remove apenas o que a migration criou.
-- Desligamento emergencial SEM rollback e SEM deploy (mantém tudo instalado):
--   update public.bell_signal_control set enabled = false where id = 1;
-- (gatilhos param, entradas recusadas, navegadores conectados voltam ao modo D1/D2 na hora).
begin;
drop trigger if exists admin_notifications_bell_signal_ins on public.admin_notifications;
drop trigger if exists admin_notifications_bell_signal_upd on public.admin_notifications;
drop trigger if exists admin_notifications_bell_signal_del on public.admin_notifications;
drop trigger if exists site_interest_requests_bell_signal_ins on public.site_interest_requests;
drop trigger if exists site_interest_requests_bell_signal_upd on public.site_interest_requests;
drop trigger if exists site_interest_requests_bell_signal_del on public.site_interest_requests;
drop trigger if exists agenda_event_invitees_bell_signal_ins on public.agenda_event_invitees;
drop trigger if exists agenda_event_invitees_bell_signal_upd on public.agenda_event_invitees;
drop trigger if exists agenda_event_invitees_bell_signal_del on public.agenda_event_invitees;
drop trigger if exists agenda_events_bell_signal_upd on public.agenda_events;
drop function if exists public.bell_signal_admin_notifications();
drop function if exists public.bell_signal_site_requests();
drop function if exists public.bell_signal_invitees();
drop function if exists public.bell_signal_invite_events();
drop function if exists public.bell_signal_invite_pairs(jsonb);
drop function if exists public.bell_signal_send(text, text, jsonb);
drop function if exists public.bell_signal_batch_limit();
drop trigger if exists bell_signal_control_changed on public.bell_signal_control;
drop function if exists public.bell_signal_control_changed();
drop policy if exists bell_signals_staff_bell_read on realtime.messages;
drop policy if exists bell_signals_staff_user_read on realtime.messages;
drop function if exists public.bell_signals_enabled();
drop table if exists public.bell_signal_control;
delete from supabase_migrations.schema_migrations where version = '20261212100000';
commit;
