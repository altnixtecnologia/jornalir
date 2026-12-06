-- Rollback de 20261211100000: volta a expirar à meia-noite seguinte (America/Sao_Paulo), exatamente como em
-- 20261201150000_tv_pauta_activation.sql. Uma ativação já em vigor mantém o active_until gravado (até 24 h).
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
