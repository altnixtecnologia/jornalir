-- Rollback de 20261214100000_agenda_tv_broadcast_signals.sql (Agenda/Pauta TV por Broadcast privado).
-- Remove gatilhos, funções, política e a tabela de controle. Não toca nas tabelas da Agenda nem na campainha.
-- Navegadores no piloto perdem a entrada no canal e voltam sozinhos ao `postgres_changes` (3 recusas).
-- Preferir antes o desligamento sem deploy: update public.agenda_signal_control set enabled = false where id = 1;
do $$
declare
  v_table text;
begin
  foreach v_table in array array['agenda_events', 'agenda_event_assignees', 'weekly_pauta_items', 'pauta_week_overrides',
    'event_coverages', 'event_coverage_members', 'event_coverage_member_transfers', 'event_coverage_transfers']
  loop
    if to_regclass('public.' || v_table) is not null then
      execute format('drop trigger if exists %I on public.%I', v_table || '_agenda_signal_ins', v_table);
      execute format('drop trigger if exists %I on public.%I', v_table || '_agenda_signal_upd', v_table);
      execute format('drop trigger if exists %I on public.%I', v_table || '_agenda_signal_del', v_table);
    end if;
  end loop;
end $$;
drop policy if exists agenda_signals_staff_read on realtime.messages;
drop function if exists public.agenda_signal_statement();
drop function if exists public.agenda_signal_send(text);
drop trigger if exists agenda_signal_control_changed on public.agenda_signal_control;
drop function if exists public.agenda_signal_control_changed();
drop function if exists public.agenda_signals_enabled();
drop table if exists public.agenda_signal_control;
