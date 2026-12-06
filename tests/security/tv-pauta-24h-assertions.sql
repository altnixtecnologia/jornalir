-- Pauta TV 24 h (migration 20261211100000) — teste em banco DESCARTÁVEL. Nunca rodar em produção.
-- Uso (na raiz do repositório): psql -v ON_ERROR_STOP=1 -f tests/security/tv-pauta-24h-assertions.sql
-- Cobre: desligada por padrão; só administração liga; 24 h a partir da ativação; atualizar não renova; expiração
-- interrompe a consulta da TV; reativar; desligar; módulo desabilitado; permissões; rollback (meia-noite) e reaplicação.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Ambiente mínimo (equivalente ao do Supabase para estas funções).
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.profiles (id uuid primary key);
insert into public.profiles values ('00000000-0000-0000-0000-000000000001');
create or replace function public.tv_pauta_is_manager() returns boolean language sql stable as $$ select coalesce(current_setting('test.manager', true), '') = 'on' $$;
create table public.tv_pauta_devices (token_hash text primary key, revoked_at timestamptz);
insert into public.tv_pauta_devices values (repeat('a', 64), null);
create or replace function public.tv_pauta_snapshot(p_token_hash text, p_focus_date date) returns jsonb language sql as $$ select '{"cards":[]}'::jsonb $$;

create table public.t_result (n serial, label text, ok boolean);
create or replace function public.t_check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  insert into public.t_result(label, ok) values (p_label, coalesce(p_ok, false));
  if not coalesce(p_ok, false) then raise exception 'FALHOU: %', p_label; end if;
end $$;

\i supabase/migrations/20261201150000_tv_pauta_activation.sql
\i supabase/migrations/20261211100000_tv_pauta_activation_24h.sql

select set_config('test.uid', '00000000-0000-0000-0000-000000000001', false);

-- T1: desligada por padrão.
select public.t_check((public.tv_pauta_activation_state()->>'active')::boolean = false, 'T1 desligada por padrão');

-- T2: quem não é administração não liga.
select set_config('test.manager', 'off', false);
do $$ begin
  perform public.tv_pauta_set_activation(true);
  perform public.t_check(false, 'T2 não-administração deveria ser recusada');
exception when insufficient_privilege then
  perform public.t_check(true, 'T2 não-administração recusada (42501)');
end $$;

-- T3: administração liga -> exatamente 24 h a partir da ativação.
select set_config('test.manager', 'on', false);
do $$ declare r jsonb; v timestamptz; begin
  r := public.tv_pauta_set_activation(true);
  select active_until into v from public.tv_pauta_settings;
  perform public.t_check(v = now() + interval '24 hours', 'T3 active_until = ativação + 24 h');
  perform public.t_check((r->>'active')::boolean, 'T3 estado ligado');
  perform public.t_check((select activated_at from public.tv_pauta_settings) = now(), 'T3 activated_at gravado');
end $$;

-- T4: consultar/atualizar a página (estado e consulta da TV) NÃO renova o prazo.
create temp table t_until as select active_until from public.tv_pauta_settings;
select pg_sleep(0.05);
select public.tv_pauta_activation_state();
select public.tv_pauta_snapshot_gated(repeat('a', 64), current_date);
select public.t_check((select active_until from public.tv_pauta_settings) = (select active_until from t_until), 'T4 leitura não renova o prazo');
select public.t_check(public.tv_pauta_snapshot_gated(repeat('a', 64), current_date) ? 'cards', 'T4 TV ligada recebe a pauta');

-- T5: 24 h depois (simulado): desligada por expiração, sem cron; a TV recebe só {inactive:true}.
update public.tv_pauta_settings set active_until = now() - interval '1 second';
select public.t_check((public.tv_pauta_activation_state()->>'active')::boolean = false, 'T5 expirada = desligada');
select public.t_check(public.tv_pauta_activation_state()->>'activeUntil' is null, 'T5 expirada não expõe prazo');
select public.t_check(public.tv_pauta_snapshot_gated(repeat('a', 64), current_date) = '{"inactive": true}'::jsonb, 'T5 TV expirada recebe só inactive (sem dados)');
select public.t_check(public.tv_pauta_snapshot_gated(repeat('b', 64), current_date) is null, 'T5 token desconhecido continua nulo');

-- T6: reativação manual concede novo período de 24 h.
do $$ begin
  perform public.tv_pauta_set_activation(true);
  perform public.t_check((select active_until from public.tv_pauta_settings) = now() + interval '24 hours', 'T6 reativar = novas 24 h');
end $$;

-- T7: desligar a qualquer momento.
select public.tv_pauta_set_activation(false);
select public.t_check((select active_until from public.tv_pauta_settings) is null, 'T7 desligar zera o prazo');
select public.t_check((public.tv_pauta_activation_state()->>'active')::boolean = false, 'T7 desligada');
select public.t_check(public.tv_pauta_snapshot_gated(repeat('a', 64), current_date) = '{"inactive": true}'::jsonb, 'T7 TV desligada para');

-- T8: módulo desabilitado impede ligar.
update public.tv_pauta_settings set module_enabled = false;
do $$ begin
  perform public.tv_pauta_set_activation(true);
  perform public.t_check(false, 'T8 módulo desabilitado deveria recusar');
exception when raise_exception then
  perform public.t_check(sqlerrm = 'module_disabled', 'T8 módulo desabilitado recusa (module_disabled)');
end $$;
update public.tv_pauta_settings set module_enabled = true;

-- T9: permissões preservadas.
select public.t_check(not has_function_privilege('anon', 'public.tv_pauta_set_activation(boolean)', 'execute'), 'T9 anon não executa');
select public.t_check(has_function_privilege('authenticated', 'public.tv_pauta_set_activation(boolean)', 'execute'), 'T9 authenticated executa (função valida administração)');
select public.t_check((select prosecdef from pg_proc where oid = 'public.tv_pauta_set_activation(boolean)'::regprocedure), 'T9 security definer mantido');

-- T10: rollback volta à meia-noite seguinte (Brasília); reaplicar volta às 24 h.
\i supabase/rollback/20261211100000_tv_pauta_activation_24h.rollback.sql
do $$ begin
  perform public.tv_pauta_set_activation(true);
  perform public.t_check((select active_until from public.tv_pauta_settings)
    = ((date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day') at time zone 'America/Sao_Paulo'),
    'T10 rollback: expira à meia-noite seguinte');
end $$;
select public.t_check(not has_function_privilege('anon', 'public.tv_pauta_set_activation(boolean)', 'execute'), 'T10 rollback mantém permissões');
\i supabase/migrations/20261211100000_tv_pauta_activation_24h.sql
do $$ begin
  perform public.tv_pauta_set_activation(true);
  perform public.t_check((select active_until from public.tv_pauta_settings) = now() + interval '24 hours', 'T10 reaplicação: 24 h');
end $$;

select count(*) filter (where ok) || '/' || count(*) || ' OK' as resultado from public.t_result;
