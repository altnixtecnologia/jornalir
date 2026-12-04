-- P0 dos pushes: esquema SIMULADO para banco DESCARTÁVEL (nunca produção). Uso: psql -f p0-01-schema-descartavel.sql
-- Banco DESCARTÁVEL: mesmas colunas/índices das migrations; vault e pg_net simulados (sem rede).
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema vault; create schema net;
create table vault.decrypted_secrets(name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets values ('agenda_telegram_cron_secret', repeat('s',40));
create table net.calls(id bigserial primary key, url text, at timestamptz default clock_timestamp(), origin text);
create function net.http_get(url text, headers jsonb, timeout_milliseconds int) returns bigint language sql as
$$ insert into net.calls(url) values (url) returning id $$;
create table public.profiles(id uuid primary key default gen_random_uuid(), active boolean not null default true);
create table public.staff_memberships(profile_id uuid primary key);
create table public.localities(id uuid primary key default gen_random_uuid(), scope text, state_code text);
create table public.agenda_events(id uuid primary key default gen_random_uuid(), title text default 't', event_date date, start_time time, end_time time,
  reminder_minutes int, status text default 'scheduled', event_kind text default 'general', show_in_agenda boolean default true);
create table public.agenda_event_assignees(event_id uuid, profile_id uuid, assignment_type text, completed_at timestamptz, created_at timestamptz default now(), primary key(event_id,profile_id,assignment_type));
create table public.agenda_event_invitees(event_id uuid, profile_id uuid, status text default 'pending', invited_at timestamptz default now(), responded_at timestamptz, primary key(event_id,profile_id));
create table public.event_coverages(event_id uuid primary key, attendance_owner_id uuid, attendance_status text default 'pending', audible_minutes int default 60, checkin_minutes int default 5, revision int default 1, team_mode boolean default false);
create table public.event_coverage_members(event_id uuid, profile_id uuid, field_task text, attendance_response text default 'pending', revision int default 1, primary key(event_id,profile_id));
create table public.notification_events(id uuid primary key default gen_random_uuid(), app_kind text, kind text, title text default 't', body text default 'b', href text,
  target_profile_id uuid, scheduled_at timestamptz default now(), dedupe_key text unique, created_at timestamptz default now(),
  geo_scope text not null default 'general', geo_locality_id uuid, geo_state_code text);
create table public.notification_devices(id uuid primary key default gen_random_uuid(), profile_id uuid, app_kind text, enabled boolean default true);
create index notification_devices_profile on public.notification_devices(profile_id,enabled);
create table public.notification_preferences(profile_id uuid, app_kind text, ordinary_enabled boolean default true, urgent_enabled boolean default true, agenda_enabled boolean default true, primary key(profile_id,app_kind));
create table public.notification_deliveries(id uuid primary key default gen_random_uuid(), event_id uuid, device_id uuid, status text, unique(event_id,device_id));
create table public.site_push_deliveries(id uuid primary key default gen_random_uuid(), event_id uuid, subscription_id uuid default gen_random_uuid(), status text default 'pending', attempted_at timestamptz, unique(event_id,subscription_id));
create table public.native_push_devices(id uuid primary key default gen_random_uuid(), platform text default 'android', enabled boolean default true, ordinary_enabled boolean default true, urgent_enabled boolean default true,
  consented_at timestamptz default now()-interval '30 days', last_seen_at timestamptz default now(), geo_mode text not null default 'all', geo_city_ids uuid[] not null default '{}');
create table public.native_push_deliveries(id uuid primary key default gen_random_uuid(), event_id uuid, device_id uuid, status text default 'pending', created_at timestamptz default now(), unique(event_id,device_id));
create table public.site_request_telegram_dispatches(id uuid primary key default gen_random_uuid(), status text, attempts int default 0);
