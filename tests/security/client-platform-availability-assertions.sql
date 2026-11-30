-- Disponibilidade cadastral por sistema (migration 20261201130000). Schema completo; UMA transação; ROLLBACK ao final.
begin;

insert into auth.users(id,email,email_confirmed_at) values
 ('dd000000-0000-4000-8000-000000000001','dono-plat@example.invalid',now()),
 ('dd000000-0000-4000-8000-000000000002','operador-plat@example.invalid',now());
insert into public.profiles(id,name,role,active) values
 ('dd000000-0000-4000-8000-000000000001','Dono Teste','owner',true),
 ('dd000000-0000-4000-8000-000000000002','Operador Teste','operator',true)
on conflict (id) do update set name=excluded.name, role=excluded.role, active=true;
insert into public.staff_memberships(profile_id) values
 ('dd000000-0000-4000-8000-000000000001'),('dd000000-0000-4000-8000-000000000002')
on conflict do nothing;
insert into public.clients(id,kind,company_name,status) values
 ('dd000000-0000-4000-8000-0000000000c1','company','Cliente Dois Sistemas','active'),
 ('dd000000-0000-4000-8000-0000000000c2','company','Cliente Inativo','inactive');

-- contagens de referência: habilitar/desabilitar não pode criar nem apagar nada além da própria permissão
create temp table before_counts as select
  (select count(*) from public.commercial_sales) sales, (select count(*) from public.receivables) rec,
  (select count(*) from public.commercial_contract_packages) pkgs, (select count(*) from public.institutional_contracts) inst,
  (select count(*) from public.clients) clients;

do $check$
declare v_owner uuid := 'dd000000-0000-4000-8000-000000000001'; v_op uuid := 'dd000000-0000-4000-8000-000000000002';
        c1 uuid := 'dd000000-0000-4000-8000-0000000000c1'; c2 uuid := 'dd000000-0000-4000-8000-0000000000c2';
        v_ok boolean; v_n integer; v_before record;
begin
  perform set_config('request.jwt.claim.sub', v_op::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.set_client_platform_export_permission(c1, true);
    raise exception 'operador não pode liberar o Platform';
  exception when sqlstate '42501' then null; end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if public.set_client_platform_export_permission(c1, true) is distinct from true then raise exception 'dono deveria liberar'; end if;

  -- independência: Platform ligado não liga o Informativo
  select count(*) into v_n from public.client_digital_export_permissions where client_id=c1 and enabled;
  if v_n <> 0 then raise exception 'Platform não pode habilitar o Informativo'; end if;
  perform public.set_client_digital_export_permission(c1, true);
  -- mesmo cliente nos dois
  select count(*) into v_n from public.client_digital_export_permissions d join public.client_platform_export_permissions p using (client_id)
   where client_id=c1 and d.enabled and p.enabled;
  if v_n <> 1 then raise exception 'mesmo cliente deveria participar dos dois sistemas'; end if;
  -- desligar o Informativo não desliga o Platform
  perform public.set_client_digital_export_permission(c1, false);
  select count(*) into v_n from public.client_platform_export_permissions where client_id=c1 and enabled;
  if v_n <> 1 then raise exception 'desabilitar o Informativo não pode afetar o Platform'; end if;

  -- cliente inativo não pode ser liberado
  begin
    perform public.set_client_platform_export_permission(c2, true);
    raise exception 'cliente inativo não pode ser liberado';
  exception when sqlstate '22023' then null; end;

  -- desabilitar preserva tudo (somente enabled=false)
  perform public.set_client_platform_export_permission(c1, false);
  select count(*) into v_n from public.clients where id=c1;
  if v_n <> 1 then raise exception 'cliente foi apagado'; end if;
  select count(*) into v_n from public.client_platform_export_permissions where client_id=c1 and enabled=false;
  if v_n <> 1 then raise exception 'linha de permissão deveria permanecer com enabled=false'; end if;

  perform set_config('role', 'postgres', true);
  select * into v_before from before_counts;
  if (select count(*) from public.commercial_sales) <> v_before.sales or (select count(*) from public.receivables) <> v_before.rec
     or (select count(*) from public.commercial_contract_packages) <> v_before.pkgs or (select count(*) from public.institutional_contracts) <> v_before.inst
     or (select count(*) from public.clients) <> v_before.clients then
    raise exception 'habilitar/desabilitar não pode criar contrato, venda, cobrança ou cliente';
  end if;

  -- leitura direta: só admin/owner; anon sem acesso
  select has_table_privilege('anon','public.client_platform_export_permissions','select') into v_ok;
  if v_ok then raise exception 'anon não pode ler a autorização do Platform'; end if;
  select has_function_privilege('anon','public.set_client_platform_export_permission(uuid,boolean)','execute') into v_ok;
  if v_ok then raise exception 'anon não pode executar o RPC do Platform'; end if;
end;
$check$;

rollback;
