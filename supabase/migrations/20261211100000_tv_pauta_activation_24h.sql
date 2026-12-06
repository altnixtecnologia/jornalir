-- Pauta TV (06/12/2026): ativação manual vale no máximo 24 horas a partir do momento em que foi ligada
-- (antes: até a meia-noite seguinte em Brasília). Continua sem cron: "ativa" = active_until > now().
-- - Desligada por padrão; só owner/admin liga ou desliga (tv_pauta_is_manager), como antes.
-- - Atualizar a página da TV NÃO renova o prazo: só esta função grava active_until, e só por ação manual.
-- - Desligar a qualquer momento continua igual (active_until = null).
-- Somente a função muda; tabela, estado, consulta da TV e permissões permanecem.
-- Rollback: supabase/rollback/20261211100000_tv_pauta_activation_24h.rollback.sql

create or replace function public.tv_pauta_set_activation(p_active boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_until timestamptz;
begin
 if not public.tv_pauta_is_manager() then raise exception 'forbidden' using errcode='42501'; end if;
 if p_active then
   if not (select module_enabled from public.tv_pauta_settings where singleton) then
     raise exception 'module_disabled' using errcode='P0001';
   end if;
   v_until:=now()+interval '24 hours';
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
