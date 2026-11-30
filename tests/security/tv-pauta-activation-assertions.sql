-- Afirmações da ativação da Pauta TV. Executa em transação e desfaz tudo.
begin;
do $$
declare v jsonb;v_dev text:=repeat('a',64);v_uid uuid:=gen_random_uuid();
begin
 -- padrão: desligada
 select public.tv_pauta_activation_state() into v;
 -- sem sessão, canManage=false (auth.uid() nulo)
 if (v->>'active')::boolean then raise exception 'padrão deveria ser desligado'; end if;
 if (v->>'canManage')::boolean then raise exception 'anon não pode gerenciar'; end if;
 -- sem sessão não liga
 begin perform public.tv_pauta_set_activation(true); raise exception 'ligou sem permissão';
 exception when sqlstate '42501' then null; end;
 -- tabelas fechadas
 if has_table_privilege('anon','public.tv_pauta_settings','select')
    or has_table_privilege('authenticated','public.tv_pauta_settings','update') then
   raise exception 'tv_pauta_settings exposta'; end if;
 -- token inexistente: null, mesmo desligada
 if public.tv_pauta_snapshot_gated(v_dev,current_date) is not null then
   raise exception 'token inválido deveria retornar null'; end if;
 -- expiração: simula ativação e valida cálculo da meia-noite de Brasília
 update public.tv_pauta_settings set active_until=((date_trunc('day',now() at time zone 'America/Sao_Paulo')+interval '1 day') at time zone 'America/Sao_Paulo');
 if not (public.tv_pauta_activation_state()->>'active')::boolean then raise exception 'deveria estar ativo'; end if;
 if (select (active_until at time zone 'America/Sao_Paulo')::time from public.tv_pauta_settings)<>time '00:00' then
   raise exception 'expiração não é meia-noite de Brasília'; end if;
 update public.tv_pauta_settings set active_until=now()-interval '1 second';
 if (public.tv_pauta_activation_state()->>'active')::boolean then raise exception 'deveria ter expirado'; end if;
 -- módulo desabilitado impede estado ativo
 update public.tv_pauta_settings set active_until=now()+interval '1 hour',module_enabled=false;
 if (public.tv_pauta_activation_state()->>'active')::boolean then raise exception 'módulo desabilitado ficou ativo'; end if;
end $$;
-- Sessão autenticada sem perfil de administração não liga; owner/admin liga e desliga.
update public.tv_pauta_settings set module_enabled=true,active_until=null;
do $$
declare v_owner uuid;v jsonb;
begin
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 set local role authenticated;
 begin perform public.tv_pauta_set_activation(true); raise exception 'usuário comum ligou';
 exception when sqlstate '42501' then null; end;
 reset role;
 select id into v_owner from public.profiles where role='owner' and active limit 1;
 if v_owner is not null then
   perform set_config('request.jwt.claim.sub',v_owner::text,true);
   set local role authenticated;
   v:=public.tv_pauta_set_activation(true);
   if not (v->>'active')::boolean then raise exception 'owner não conseguiu ligar'; end if;
   v:=public.tv_pauta_set_activation(false);
   if (v->>'active')::boolean then raise exception 'owner não conseguiu desligar'; end if;
   reset role;
 end if;
end $$;
rollback;
