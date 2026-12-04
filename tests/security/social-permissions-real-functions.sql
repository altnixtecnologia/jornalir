-- Complemento do harness das redes sociais (04/12/2026) — SOMENTE banco descartável.
-- O harness original simula staff_can_module_action/has_staff_module_access (tabela test_perms) e por isso NÃO
-- reproduz o defeito relatado. Este arquivo instala as tabelas de acesso e as FUNÇÕES REAIS de produção, copiadas de
-- 20261119100000 (is_active_staff) e 20261103100000 (staff_can_see_module, staff_can_module_action) e de
-- 20261020204050 (has_staff_module_access), e a CHECK vigente de 20261128090000.
-- Ordem: social-publications-harness.sql, 20261202200000, 20261203100000, 20261204100000, instagram-durable-prep.sql,
--        20261205100000, ESTE arquivo, social-permissions-assertions.sql (aplica 20261208100000 no meio).
\set ON_ERROR_STOP 1

create table if not exists auth.users (id uuid primary key, email_confirmed_at timestamptz);
create table if not exists public.staff_memberships (profile_id uuid primary key);
create table if not exists public.staff_module_visibility (profile_id uuid, module_key text, enabled boolean, primary key (profile_id, module_key));
create table if not exists public.staff_module_permissions (profile_id uuid, module_name text, can_read boolean, can_write boolean);
create table if not exists public.staff_module_action_permissions (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  module_key text not null, action_key text not null, allowed boolean not null default false,
  updated_at timestamptz not null default now(), primary key (profile_id, module_key, action_key)
);
alter table public.staff_module_action_permissions drop constraint if exists staff_module_actions_known_pair;
alter table public.staff_module_action_permissions add constraint staff_module_actions_known_pair check (
  (module_key = 'editorial' and action_key in ('materias_criar', 'materias_editar', 'materias_publicar', 'materias_arquivar', 'midias_gerenciar', 'edicoes_gerenciar'))
  or (module_key = 'clientes' and action_key in ('clientes_criar', 'clientes_editar'))
);

create or replace function public.is_active_staff()
returns boolean language sql stable security definer set search_path='' as $func$
 select exists(
  select 1 from public.staff_memberships m
  join public.profiles p on p.id=m.profile_id
  join auth.users u on u.id=p.id
  where p.id=(select auth.uid()) and p.active
    and p.role in ('owner','admin','operator')
    and u.email_confirmed_at is not null
 );
$func$;

create or replace function public.has_staff_module_access(p_module text, p_write boolean default false)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
      select 1 from public.profiles p where p.id = (select auth.uid()) and p.active
      and (p.role in ('owner','admin') or
           (p.role='operator' and exists (
             select 1 from public.staff_module_permissions m
             where m.profile_id=p.id and m.module_name=p_module
               and (case when p_write then m.can_write else m.can_read end)
           ))));
$$;

create or replace function public.staff_can_see_module(p_module text)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id=(select auth.uid()) and p.active and public.is_active_staff()
      and (p.role in ('owner','admin')
        or (p.role='operator' and exists(
              select 1 from public.staff_module_visibility m
              where m.profile_id=p.id and m.module_key=p_module and m.enabled))));
$$;

create or replace function public.staff_can_module_action(p_module text,p_action text)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from public.profiles p
    where p.id=(select auth.uid()) and p.active and public.is_active_staff()
      and (p.role in ('owner','admin')
        or (p.role='operator' and public.staff_can_see_module(p_module)
          and exists(
            select 1 from public.staff_module_action_permissions a
            where a.profile_id=p.id and a.module_key=p_module
              and a.action_key=p_action and a.allowed
          )))
  );
$$;
grant execute on function public.staff_can_see_module(text), public.staff_can_module_action(text, text),
  public.is_active_staff(), public.has_staff_module_access(text, boolean) to authenticated;

-- Perfis: proprietário, administrador, operador autorizado (como Silas/Elizeu: visibilidade + materias_publicar, SEM
-- linha na tabela antiga) e operador sem permissão de publicar (com Editorial visível).
insert into public.profiles values
  ('00000000-0000-0000-0000-00000000000f', 'Proprietário', 'owner', true),
  ('00000000-0000-0000-0000-00000000000d', 'Administrador', 'admin', true),
  ('00000000-0000-0000-0000-0000000000c1', 'Operador autorizado', 'operator', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Operador sem publicar', 'operator', true)
on conflict (id) do nothing;
insert into auth.users select id, now() from public.profiles on conflict do nothing;
insert into public.staff_memberships select id from public.profiles on conflict do nothing;
insert into public.staff_module_visibility values
  ('00000000-0000-0000-0000-0000000000c1', 'editorial', true),
  ('00000000-0000-0000-0000-0000000000c2', 'editorial', true);
insert into public.staff_module_action_permissions (profile_id, module_key, action_key, allowed) values
  ('00000000-0000-0000-0000-0000000000c1', 'editorial', 'materias_publicar', true),
  ('00000000-0000-0000-0000-0000000000c2', 'editorial', 'materias_editar', true);
