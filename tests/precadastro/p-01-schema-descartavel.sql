-- Banco DESCARTÁVEL (PostgreSQL 18 local) para o pré-cadastro e o contrato antigo. Nunca rodar em produção.
-- Stubs mínimos do Supabase (auth, papéis, pgcrypto em extensions) e das tabelas tocadas. `public.clients`
-- reproduz as restrições reais lidas do catálogo de produção em 06/12/2026 (somente leitura).
-- Em seguida aplicam-se as migrations REAIS: tokens de complementação (20261120300000), dispensa (20261130100000),
-- pré-cadastro (20261215100000) e contrato antigo (20261215110000).
-- Uso (raiz do repositório, banco vazio): psql -v ON_ERROR_STOP=1 -f tests/precadastro/p-01-schema-descartavel.sql -f tests/precadastro/p-02-cenarios.sql -f tests/precadastro/p-03-whatsapp.sql
set client_min_messages = warning;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
create schema auth;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
grant usage on schema auth, extensions to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

create table public.profiles(id uuid primary key, name text, role text, active boolean default true);
-- Permissões de teste: (perfil, módulo, ação). Ação '*' = vê o módulo.
create table public.t_grants(profile_id uuid, module text, action text);
create function public.is_active_staff() returns boolean language sql stable security definer set search_path='' as
  $$ select exists(select 1 from public.profiles p where p.id = auth.uid() and p.active) $$;
create function public.staff_can_module_action(p_module text, p_action text) returns boolean language sql stable security definer set search_path='' as
  $$ select exists(select 1 from public.t_grants g where g.profile_id = auth.uid() and g.module = p_module and g.action = p_action) $$;
create function public.staff_can_see_module(p_module text) returns boolean language sql stable security definer set search_path='' as
  $$ select exists(select 1 from public.t_grants g where g.profile_id = auth.uid() and g.module = p_module) $$;
create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

create table public.clients(
  id uuid primary key default gen_random_uuid(),
  internal_reference text not null default ('CLI-' || substr(md5(random()::text), 1, 8)) unique,
  kind text not null, status text not null default 'active',
  full_name text, cpf text, birth_date date, company_name text, trade_name text, cnpj text,
  state_registration text, responsible_name text, responsible_cpf text,
  phone_primary text, phone_secondary text, whatsapp text, email text,
  address_zip text, address_street text, address_number text, address_complement text, address_neighborhood text,
  address_city text, address_state text, notes text, created_by uuid, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), founding_date date, family_members_confirmed_empty boolean not null default false,
  fiscal_email text, municipal_registration text, address_ibge_code text, icms_status text,
  constraint clients_cnpj_format check ((cnpj is null) or (cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$')),
  constraint clients_cpf_digits check ((cpf is null) or (cpf ~ '^[0-9]{11}$')),
  constraint clients_address_ibge_code_digits check (address_ibge_code is null or address_ibge_code ~ '^[0-9]{7}$'),
  constraint clients_icms_status_values check (icms_status is null or icms_status in ('contribuinte', 'isento', 'nao_contribuinte')),
  constraint clients_founding_date_only_company check ((founding_date is null) or (kind = 'company')),
  constraint clients_identity_by_kind check ((((kind = 'individual') and (full_name is not null) and (company_name is null) and (trade_name is null) and (cnpj is null)) or ((kind = 'company') and (company_name is not null) and (full_name is null) and (cpf is null) and (birth_date is null)))),
  constraint clients_kind_check check (kind in ('individual', 'company')),
  constraint clients_status_check check (status in ('active', 'inactive'))
);
create unique index clients_cnpj_unique on public.clients(cnpj) where cnpj is not null;
create unique index clients_cpf_unique on public.clients(cpf) where cpf is not null;
create trigger clients_set_updated_at before update on public.clients for each row execute function public.set_updated_at();

create table public.audit_events(id uuid primary key default gen_random_uuid(), user_id uuid references public.profiles(id), entity_type text not null,
  entity_id uuid not null, action text not null, metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());
create table public.admin_notifications(id uuid primary key default gen_random_uuid(), kind text not null, title text not null, message text not null,
  href text, entity_type text, entity_id uuid, event_key text unique, created_at timestamptz not null default now(), read_at timestamptz,
  check (kind in ('payment_received','payment_cancelled','payment_overdue','whatsapp_failed','system','site_request','partial_balance')));

-- Tabelas protegidas pela guarda (somente as colunas usadas).
create table public.commercial_sales(id uuid primary key default gen_random_uuid(), client_id uuid not null references public.clients(id));
create table public.subscriptions(id uuid primary key default gen_random_uuid(), client_id uuid references public.clients(id));
create table public.receivables(id uuid primary key default gen_random_uuid(), client_id uuid references public.clients(id), amount numeric);
create table public.payment_charges(id uuid primary key default gen_random_uuid(), client_id uuid references public.clients(id));
create table public.client_digital_export_permissions(client_id uuid primary key references public.clients(id), enabled boolean not null default false);
create table public.client_platform_export_permissions(client_id uuid primary key references public.clients(id), enabled boolean not null default false);

-- Contratação (mínimo para a dispensa real e o contrato antigo).
create table public.commercial_contract_packages(id uuid primary key default gen_random_uuid(),
  commercial_sale_id uuid not null unique references public.commercial_sales(id), client_id uuid not null references public.clients(id),
  document_mode text not null default 'combined', status text not null default 'draft' check (status in ('draft','pending_legal_review','legal_approved')),
  updated_at timestamptz not null default now());
create table public.commercial_contract_services(id uuid primary key default gen_random_uuid(), package_id uuid not null references public.commercial_contract_packages(id),
  service_channel text not null, service_title text not null, starts_on date, ends_on date, service_location text, service_scope text);
create table public.commercial_contract_addenda(id uuid primary key default gen_random_uuid(), package_id uuid not null references public.commercial_contract_packages(id));
create table public.commercial_contract_documents(id uuid primary key default gen_random_uuid(), package_id uuid not null references public.commercial_contract_packages(id),
  addendum_id uuid references public.commercial_contract_addenda(id));

\i supabase/migrations/20261120300000_client_completion_tokens.sql
\i supabase/migrations/20261130100000_commercial_contract_waiver.sql
\i supabase/migrations/20261215100000_client_pre_registration.sql
\i supabase/migrations/20261215101000_client_pre_registration_whatsapp.sql
\i supabase/migrations/20261215110000_commercial_legacy_contract.sql
\i supabase/migrations/20261215130000_pre_registration_related_people.sql
