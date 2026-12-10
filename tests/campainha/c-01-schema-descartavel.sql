-- Banco DESCARTÁVEL da campainha: espelho mínimo do que a migration 20261212100000 usa.
-- realtime.send e realtime.topic copiados da definição de produção (consulta de catálogo de 04/12/2026).
create extension if not exists pgcrypto;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
end $$;
create schema auth; create schema realtime; create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key, name text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table realtime.messages(
  topic text not null, extension text not null, payload jsonb, event text, private boolean default false,
  updated_at timestamp default now(), inserted_at timestamp default now(), id uuid default gen_random_uuid(),
  binary_payload bytea, skip_broadcast boolean default false, expires_at timestamp);
alter table realtime.messages enable row level security;
grant usage on schema realtime, auth to authenticated, anon;
grant select, insert, update, delete on realtime.messages to authenticated, anon;
CREATE OR REPLACE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE
AS $function$ select nullif(current_setting('realtime.topic', true), '')::text; $function$;
CREATE OR REPLACE FUNCTION realtime.send(payload jsonb, event text, topic text, private boolean DEFAULT true)
 RETURNS void LANGUAGE plpgsql AS $function$
DECLARE generated_id uuid; final_payload jsonb;
BEGIN
  BEGIN
    generated_id := gen_random_uuid();
    IF jsonb_typeof(payload) <> 'object' OR payload ? 'id' THEN final_payload := payload;
    ELSE final_payload := jsonb_set(payload, '{id}', to_jsonb(generated_id)); END IF;
    EXECUTE format('SET LOCAL realtime.topic TO %L', topic);
    INSERT INTO realtime.messages (id, payload, event, topic, private, extension)
    VALUES (generated_id, final_payload, event, topic, private, 'broadcast');
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'WarnSendingBroadcastMessage: %', SQLERRM;
  END;
END; $function$;

create table public.profiles(id uuid primary key default gen_random_uuid(), active boolean not null default true);
create table public.staff(profile_id uuid primary key references public.profiles(id));
create function public.is_active_staff() returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.staff s join public.profiles p on p.id=s.profile_id where s.profile_id=auth.uid() and p.active) $$;
grant execute on function public.is_active_staff() to authenticated;

create table public.admin_notifications(id uuid primary key default gen_random_uuid(), kind text not null default 'k', title text not null default 'Titulo privado',
  message text not null default 'Mensagem privada', href text, created_at timestamptz not null default now(), read_at timestamptz);
create table public.site_interest_requests(id uuid primary key default gen_random_uuid(), name text not null default 'Fulano', phone text not null default '48999990000',
  email text, attended_at timestamptz, created_at timestamptz not null default now());
create table public.agenda_events(id uuid primary key default gen_random_uuid(), title text default 'Reuniao', event_date date default current_date + 1,
  status text default 'scheduled', event_kind text default 'general');
create table public.agenda_event_invitees(event_id uuid not null references public.agenda_events(id) on delete cascade, profile_id uuid not null references public.profiles(id),
  status text not null default 'pending', invited_by uuid, invited_at timestamptz not null default now(), responded_at timestamptz, primary key(event_id, profile_id));
create index agenda_event_invitees_profile_idx on public.agenda_event_invitees(profile_id, status, invited_at desc);
