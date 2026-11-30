-- Pauta TV: ativação manual com expiração automática à meia-noite seguinte (Brasília).
-- Sem cron: o estado "ativo" é derivado de active_until > now(). Desligada por padrão.
-- module_enabled=false desabilita o módulo de forma permanente (decisão administrativa futura).

create table public.tv_pauta_settings (
  singleton boolean primary key default true check (singleton),
  module_enabled boolean not null default true,
  active_until timestamptz,
  activated_at timestamptz,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
insert into public.tv_pauta_settings(singleton) values (true);
alter table public.tv_pauta_settings enable row level security;
revoke all on public.tv_pauta_settings from public,anon,authenticated;
grant all on public.tv_pauta_settings to service_role;

-- Estado público mínimo (sem dados da Pauta): usado pelo modal e pela página da TV.
create or replace function public.tv_pauta_activation_state()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
   'moduleEnabled',s.module_enabled,
   'active',(s.module_enabled and s.active_until is not null and s.active_until>now()),
   'activeUntil',case when s.module_enabled and s.active_until>now() then s.active_until end,
   'canManage',public.tv_pauta_is_manager())
 from public.tv_pauta_settings s where s.singleton
$$;
revoke all on function public.tv_pauta_activation_state() from public,anon;
grant execute on function public.tv_pauta_activation_state() to authenticated;

-- Liga/desliga. Somente owner/admin. Ao ligar, expira na próxima 00:00 de America/Sao_Paulo.
create or replace function public.tv_pauta_set_activation(p_active boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_until timestamptz;
begin
 if not public.tv_pauta_is_manager() then raise exception 'forbidden' using errcode='42501'; end if;
 if p_active then
   if not (select module_enabled from public.tv_pauta_settings where singleton) then
     raise exception 'module_disabled' using errcode='P0001';
   end if;
   v_until:=((date_trunc('day',now() at time zone 'America/Sao_Paulo')+interval '1 day')
             at time zone 'America/Sao_Paulo');
   update public.tv_pauta_settings
      set active_until=v_until,activated_at=now(),updated_by=auth.uid(),updated_at=now()
    where singleton;
 else
   update public.tv_pauta_settings
      set active_until=null,updated_by=auth.uid(),updated_at=now()
    where singleton;
 end if;
 return public.tv_pauta_activation_state();
end $$;
revoke all on function public.tv_pauta_set_activation(boolean) from public,anon;
grant execute on function public.tv_pauta_set_activation(boolean) to authenticated;

-- Consulta da TV autorizada: UMA ida ao banco. Desativada, devolve apenas {"inactive":true}
-- (sem dados da Pauta) e a TV interrompe as consultas periódicas. Ativa, devolve o
-- snapshot existente acrescido de activeUntil. Token inválido continua retornando null.
create or replace function public.tv_pauta_snapshot_gated(p_token_hash text,p_focus_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_until timestamptz;v_enabled boolean;v_snap jsonb;
begin
 if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then return null; end if;
 if not exists(select 1 from public.tv_pauta_devices where token_hash=p_token_hash and revoked_at is null)
   then return null; end if;
 select module_enabled,active_until into v_enabled,v_until
   from public.tv_pauta_settings where singleton;
 if not (v_enabled and v_until is not null and v_until>now()) then
   return jsonb_build_object('inactive',true);
 end if;
 v_snap:=public.tv_pauta_snapshot(p_token_hash,p_focus_date);
 if v_snap is null then return null; end if;
 return v_snap||jsonb_build_object('activeUntil',v_until);
end $$;
revoke all on function public.tv_pauta_snapshot_gated(text,date) from public,anon;
grant execute on function public.tv_pauta_snapshot_gated(text,date) to anon,authenticated;
