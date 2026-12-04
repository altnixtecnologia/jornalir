-- P0 (04/12/2026): pushes deixam de depender de coincidência com lembretes da Agenda/Telegram.
--
-- Problema: `/api/cron/agenda-telegram` executa, numa única chamada, Telegram + Web Push (portal, equipe, convites,
-- lembretes de cobertura e atrasos) + push nativo (FCM). A 20261128100000 (mantida pela 20261201120000) passou a chamar
-- a rota SÓ com lembrete de Agenda vencendo ou aviso de Telegram pendente — os pushes ficavam retidos até coincidir.
--
-- Correção (aditiva; mesma rota, mesmo cron.job, nenhum cron novo):
-- 1) `push_work_pending()`: condição barata que espelha o que a rota realmente processa (mesmos filtros das funções de
--    claim e das políticas de convite/cobertura/atraso), com deduplicação para não chamar a rota a cada minuto da janela
--    depois que o aviso já foi gerado. Tabelas pequenas; cada teste é um EXISTS com saída antecipada.
-- 2) `invoke_agenda_telegram_cron()` (job por minuto existente) = condições antigas OU `push_work_pending()`.
--    Continua sendo a RECUPERAÇÃO: horários programados, janelas de lembrete e qualquer aviso perdido.
-- 3) Campainha: criar notificação (`notification_events`) ou convite (`agenda_event_invitees`) desperta a rota na hora,
--    com no máximo 1 chamada por transação e intervalo mínimo de 20 s entre chamadas (trava sem espera: SKIP LOCKED).
--    Gravações feitas pela própria rota (service_role) não despertam — evita laço. Falha no despertar nunca desfaz a
--    gravação do usuário. Evento com horário futuro não desperta: o job por minuto o pega no horário.
--
-- Duplicidade: a rota já reserva cada envio de forma atômica (UNIQUE/claim com SKIP LOCKED; "uncertain" nunca é reenviado),
-- então uma chamada a mais não duplica nada. Lotes por execução inalterados (20 web push / até 50 nativos / 20 da equipe).
-- Rollback: supabase/rollback/20261209100000_push_worker_condition_and_event_kick.rollback.sql

-- ---------------------------------------------------------------------------------------------------------------
-- Estado do despertar (uma linha). Sem acesso por API.
create table if not exists public.push_worker_kicks (
  id smallint primary key default 1 check (id = 1),
  last_kick_at timestamptz not null default 'epoch',
  last_origin text
);
insert into public.push_worker_kicks (id) values (1) on conflict (id) do nothing;
alter table public.push_worker_kicks enable row level security;
revoke all on table public.push_worker_kicks from public, anon, authenticated;
comment on table public.push_worker_kicks is
  'Intervalo mínimo entre despertares da rota de push (campainha). Uma linha; só funções do banco escrevem.';

-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.push_work_pending()
returns boolean language plpgsql stable security definer set search_path = ''
as $fn$
declare
  cur timestamp := now() at time zone 'America/Sao_Paulo';
  today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  -- (a) Portal: entrega Web Push pendente e no prazo (mesmo filtro de claim_site_push_deliveries).
  if exists (
    select 1 from public.site_push_deliveries d
      join public.notification_events e on e.id = d.event_id
     where d.status = 'pending' and e.app_kind = 'site' and e.scheduled_at <= now()
       and ((e.kind = 'urgent' and e.scheduled_at >= now() - interval '1 hour')
         or (e.kind in ('ordinary','administrative') and e.scheduled_at >= now() - interval '24 hours'))
  ) then return true; end if;

  -- (b) Aplicativos: entrega nativa pendente, ou evento do portal ainda sem entrega para aparelho elegível
  --     (mesma junção de claim_native_push_deliveries, que cria as entregas).
  if exists (select 1 from public.native_push_deliveries n where n.status = 'pending') then return true; end if;
  if exists (
    select 1
      from public.notification_events e
      join public.native_push_devices d
        on d.enabled and d.platform = 'android'
       and d.consented_at <= e.scheduled_at
       and d.last_seen_at >= now() - interval '60 days'
       and ((e.kind = 'ordinary' and d.ordinary_enabled) or (e.kind = 'urgent' and d.urgent_enabled))
       and (d.geo_mode = 'all'
         or e.geo_scope in ('general','country','region')
         or (e.geo_scope = 'city' and e.geo_locality_id = any(d.geo_city_ids))
         or (e.geo_scope = 'state' and exists (
              select 1 from public.localities s
               where s.id = any(d.geo_city_ids) and s.scope = 'city' and s.state_code = e.geo_state_code)))
     where e.app_kind = 'site' and e.kind in ('ordinary','urgent') and e.target_profile_id is null
       and e.scheduled_at between now() - interval '24 hours' and now()
       and not exists (select 1 from public.native_push_deliveries x where x.event_id = e.id and x.device_id = d.id)
  ) then return true; end if;

  -- (c) Equipe: notificação do sistema no prazo, para aparelho ativo, com preferência ligada, ainda sem entrega
  --     (mesmos filtros do laço de envio da rota: agenda 10 min, urgente 60 min, demais 24 h; perfil ativo da equipe).
  if exists (
    select 1
      from public.notification_events e
      join public.notification_devices nd
        on nd.app_kind = 'sistema' and nd.enabled and nd.profile_id = e.target_profile_id
      join public.notification_preferences p
        on p.app_kind = 'sistema' and p.profile_id = e.target_profile_id
      join public.profiles pr on pr.id = e.target_profile_id and pr.active
     where e.app_kind = 'sistema' and e.scheduled_at <= now()
       and e.scheduled_at >= now() - case e.kind when 'agenda' then interval '10 minutes'
                                                 when 'urgent' then interval '60 minutes'
                                                 else interval '24 hours' end
       and case e.kind when 'agenda' then p.agenda_enabled when 'urgent' then p.urgent_enabled else p.ordinary_enabled end
       and exists (select 1 from public.staff_memberships sm where sm.profile_id = e.target_profile_id)
       and not exists (select 1 from public.notification_deliveries x where x.event_id = e.id and x.device_id = nd.id)
  ) then return true; end if;

  -- (d) Convites pendentes (últimas 24 h) de reunião futura ainda sem aviso gerado (buildAgendaInvitationNotification).
  if exists (
    select 1
      from public.agenda_event_invitees i
      join public.agenda_events m on m.id = i.event_id
      join public.profiles pr on pr.id = i.profile_id and pr.active
     where i.status = 'pending'
       and i.invited_at between now() - interval '24 hours' and now() + interval '1 minute'
       and m.status = 'scheduled' and m.event_kind = 'general' and m.event_date >= today
       and (m.start_time is null or m.event_date + m.start_time > cur)
       and exists (select 1 from public.staff_memberships sm where sm.profile_id = i.profile_id)
       and not exists (
         select 1 from public.notification_events n
          where n.app_kind = 'sistema'
            and n.dedupe_key like 'agenda:invite:' || i.event_id || ':' || i.profile_id || ':%'
            and n.created_at >= i.invited_at)
  ) then return true; end if;

  -- (e) Lembretes de cobertura (sonoro e confirmação): janela de 10 min a partir de início - minutos, ainda sem aviso
  --     com a mesma revisão (coverageNotification).
  if exists (
    select 1
      from public.agenda_events a
      join public.event_coverages c on c.event_id = a.id
      cross join lateral (values ('reminder', c.audible_minutes), ('checkin', c.checkin_minutes)) k(kind, mins)
      cross join lateral (
        select c.attendance_owner_id as owner, c.revision as rev, c.attendance_status as status
         where not coalesce(c.team_mode, false)
        union all
        select m.profile_id, m.revision, m.attendance_response
          from public.event_coverage_members m
         where coalesce(c.team_mode, false) and m.event_id = a.id
           and m.field_task is not null and m.attendance_response = 'pending'
      ) r
     where a.status = 'scheduled' and a.start_time is not null
       and a.event_date between today - 1 and today + 1
       and r.owner is not null
       and r.status not in ('present','absent','not_required','unable')
       and (a.event_date + a.start_time) - make_interval(mins => k.mins) <= cur
       and (a.event_date + a.start_time) - make_interval(mins => k.mins) + interval '10 minutes' > cur
       and not exists (
         select 1 from public.notification_events n
          where n.app_kind = 'sistema'
            and n.dedupe_key like 'coverage:' || k.kind || ':' || a.id || ':%:' || r.owner || ':' || r.rev)
  ) then return true; end if;

  -- (f) Compromisso atrasado (60 min após o prazo), responsável sem concluir, ainda sem aviso de atraso.
  if exists (
    select 1
      from public.agenda_events a
      cross join lateral (
        select case
          when a.end_time is not null then a.event_date + a.end_time + interval '10 minutes'
          when a.start_time is not null then a.event_date + a.start_time + interval '15 minutes'
          else a.event_date + time '08:00' + interval '1 day' end as overdue_at
      ) o
     where a.status = 'scheduled'
       and a.event_date between today - 1 and today + 1
       and o.overdue_at <= cur and o.overdue_at + interval '60 minutes' > cur
       and not exists (select 1 from public.event_coverages c where c.event_id = a.id)
       and exists (select 1 from public.agenda_event_assignees s
                    where s.event_id = a.id and s.assignment_type = 'responsible' and s.completed_at is null)
       and not exists (
         select 1 from public.notification_events n
          where n.app_kind = 'sistema' and n.dedupe_key like 'agenda:overdue:' || a.id || ':%'
            and n.created_at >= now() - interval '75 minutes')
  ) then return true; end if;

  return false;
end;
$fn$;
revoke all on function public.push_work_pending() from public, anon, authenticated;
comment on function public.push_work_pending() is
  'Há trabalho de push para /api/cron/agenda-telegram? Espelha os filtros da rota (portal, nativo, equipe, convites, '
  'cobertura, atraso) com deduplicação. Só leitura.';

-- ---------------------------------------------------------------------------------------------------------------
-- Chamada HTTP única (mesma URL, segredo e timeout de antes).
create or replace function public.call_agenda_push_worker(p_origin text)
returns void language plpgsql security definer set search_path = ''
as $fn$
declare bearer text;
begin
  select decrypted_secret into bearer from vault.decrypted_secrets
   where name = 'agenda_telegram_cron_secret' limit 1;
  if bearer is null or length(bearer) < 32 then
    raise exception 'Agenda cron nao configurado no Vault.';
  end if;
  -- Registro informativo; nunca espera por outra transação (SKIP LOCKED).
  update public.push_worker_kicks set last_kick_at = now(), last_origin = left(p_origin, 40)
   where id = (select id from public.push_worker_kicks where id = 1 for update skip locked);
  perform net.http_get(
    url := 'https://controle.altnix.com.br/api/cron/agenda-telegram',
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer),
    timeout_milliseconds := 15000
  );
end;
$fn$;
revoke all on function public.call_agenda_push_worker(text) from public, anon, authenticated;

-- Job por minuto existente (mesmo nome e assinatura): condições antigas OU trabalho de push.
create or replace function public.invoke_agenda_telegram_cron()
returns void language plpgsql security definer set search_path = ''
as $fn$
declare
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
  ) and not public.push_work_pending() then
    return;
  end if;
  perform public.call_agenda_push_worker('cron');
end;
$fn$;
revoke all on function public.invoke_agenda_telegram_cron() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Campainha: desperta a rota assim que surge trabalho de push.
create or replace function public.kick_agenda_push_worker()
returns trigger language plpgsql security definer set search_path = ''
as $fn$
declare
  jwt_role text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
  granted boolean;
begin
  -- A própria rota (service_role) grava avisos e os envia na mesma execução: não desperta de novo (sem laço).
  if jwt_role = 'service_role' then return null; end if;
  -- Uma chamada por transação.
  if coalesce(current_setting('ir.push_kick_sent', true), '') = '1' then return null; end if;
  -- Só quando há algo para agora (horário futuro fica para o job por minuto).
  if tg_table_name = 'notification_events' then
    if not exists (select 1 from new_rows r where r.app_kind in ('site','sistema') and r.scheduled_at <= now() + interval '1 minute') then
      return null;
    end if;
  elsif not exists (select 1 from new_rows r where r.status = 'pending') then
    return null;
  end if;
  begin
    -- Intervalo mínimo de 20 s entre chamadas; SKIP LOCKED: nunca espera outra transação.
    with slot as (
      select id from public.push_worker_kicks
       where id = 1 and last_kick_at < now() - interval '20 seconds'
       for update skip locked
    )
    update public.push_worker_kicks k set last_kick_at = now(), last_origin = 'evento:' || tg_table_name
      from slot where k.id = slot.id
    returning true into granted;
    if granted then
      perform set_config('ir.push_kick_sent', '1', true);
      perform public.call_agenda_push_worker('evento:' || tg_table_name);
    end if;
  exception when others then
    raise warning 'kick_agenda_push_worker: despertar não enfileirado (%)', sqlstate;
  end;
  return null;
end;
$fn$;
revoke all on function public.kick_agenda_push_worker() from public, anon, authenticated;

drop trigger if exists notification_events_kick_push_worker on public.notification_events;
create trigger notification_events_kick_push_worker
  after insert on public.notification_events
  referencing new table as new_rows
  for each statement execute function public.kick_agenda_push_worker();

drop trigger if exists agenda_event_invitees_kick_push_worker on public.agenda_event_invitees;
create trigger agenda_event_invitees_kick_push_worker
  after insert on public.agenda_event_invitees
  referencing new table as new_rows
  for each statement execute function public.kick_agenda_push_worker();

drop trigger if exists agenda_event_invitees_kick_push_worker_upd on public.agenda_event_invitees;
create trigger agenda_event_invitees_kick_push_worker_upd
  after update on public.agenda_event_invitees
  referencing new table as new_rows
  for each statement execute function public.kick_agenda_push_worker();
