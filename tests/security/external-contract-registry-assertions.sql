-- Registro central de contratos externos (migration 20261201140000). Schema completo; UMA transação; ROLLBACK ao final.
begin;

insert into auth.users(id,email,email_confirmed_at) values
 ('ee000000-0000-4000-8000-000000000001','dono-ext@example.invalid',now()),
 ('ee000000-0000-4000-8000-000000000002','operador-ext@example.invalid',now());
insert into public.profiles(id,name,role,active) values
 ('ee000000-0000-4000-8000-000000000001','Dono Teste','owner',true),
 ('ee000000-0000-4000-8000-000000000002','Operador Teste','operator',true)
on conflict (id) do update set name=excluded.name, role=excluded.role, active=true;
insert into public.staff_memberships(profile_id) values
 ('ee000000-0000-4000-8000-000000000001'),('ee000000-0000-4000-8000-000000000002')
on conflict do nothing;
insert into public.clients(id,kind,company_name,status) values
 ('ee000000-0000-4000-8000-0000000000c1','company','Cliente Externo A','active'),
 ('ee000000-0000-4000-8000-0000000000c2','company','Cliente Externo B','active');
select set_config('request.jwt.claim.sub','ee000000-0000-4000-8000-000000000001',true);
insert into public.commercial_sales(id,client_id,status,channel,description,start_date,amount,items_snapshot) values
 ('ee000000-0000-4000-8000-0000000000a1','ee000000-0000-4000-8000-0000000000c1','approved','advertising','Venda externa (teste)',current_date,600,
  '[{"productName":"Painel","serviceChannel":"led_panel","totalAmount":600,"quantity":1}]'::jsonb);

do $check$
declare
  v_owner uuid := 'ee000000-0000-4000-8000-000000000001'; v_op uuid := 'ee000000-0000-4000-8000-000000000002';
  c1 uuid := 'ee000000-0000-4000-8000-0000000000c1'; c2 uuid := 'ee000000-0000-4000-8000-0000000000c2';
  s1 uuid := 'ee000000-0000-4000-8000-0000000000a1';
  parties jsonb := '[{"name":"Padaria Sol Ltda","role":"contratante"},{"name":"Informativo Regional","role":"contratada"}]';
  sha text := repeat('ab', 32);
  v_id uuid; v_id2 uuid; v_n integer; v_rec record;
begin
  -- 1) sem permissão
  perform set_config('request.jwt.claim.sub', v_op::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.register_external_contract('commercial', c1, s1, null, 'govbr', current_date, null, null, parties, 'external/c1/doc-1.pdf', sha, 1000, 'contrato.pdf', 'jornalir', null, null, null);
    raise exception 'operador sem permissão não pode registrar';
  exception when sqlstate '42501' then null; end;

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  -- 2) validações: data futura, venda de outro cliente, partes inválidas, escopo inválido
  begin
    perform public.register_external_contract('commercial', c1, s1, null, 'govbr', current_date + 1, null, null, parties, 'external/c1/doc-2.pdf', sha, 1000, null, 'jornalir', null, null, null);
    raise exception 'data futura deveria ser recusada';
  exception when sqlstate '23514' then null; end;
  begin
    perform public.register_external_contract('commercial', c2, s1, null, 'govbr', current_date, null, null, parties, 'external/c2/doc-3.pdf', sha, 1000, null, 'jornalir', null, null, null);
    raise exception 'venda de outro cliente deveria ser recusada';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.register_external_contract('commercial', c1, s1, null, 'govbr', current_date, null, null, '[{"name":"X","role":"y"}]', 'external/c1/doc-4.pdf', sha, 1000, null, 'jornalir', null, null, null);
    raise exception 'parte inválida deveria ser recusada';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.register_external_contract('commercial', c1, s1, null, 'whatsapp', current_date, null, null, parties, 'external/c1/doc-5.pdf', sha, 1000, null, 'jornalir', null, null, null);
    raise exception 'método inválido deveria ser recusado';
  exception when sqlstate '23514' then null; end;

  -- 3) registro válido (cartório) e aditivo/correção que substitui, preservando o histórico
  v_id := public.register_external_contract('commercial', c1, s1, null, 'notary', current_date - 3, current_date - 3, current_date + 360, parties,
            'external/c1/doc-ok.pdf', sha, 2048, 'contrato-cartorio.pdf', 'jornalir', null, 'Assinado em cartório', null);
  v_id2 := public.register_external_contract('commercial', c1, s1, null, 'notary', current_date - 3, current_date - 3, current_date + 720, parties,
            'external/c1/doc-ok-v2.pdf', repeat('cd', 32), 2100, 'contrato-cartorio-v2.pdf', 'jornalir', null, 'Vigência corrigida', v_id);
  select count(*) into v_n from public.external_contract_records where client_id = c1;
  if v_n <> 2 then raise exception 'histórico deveria ter 2 registros, tem %', v_n; end if;
  select * into v_rec from public.external_contract_records where id = v_id;
  if v_rec.superseded_by <> v_id2 or v_rec.superseded_at is null then raise exception 'anterior deveria constar como substituído'; end if;
  begin  -- não se substitui duas vezes o mesmo registro
    perform public.register_external_contract('commercial', c1, s1, null, 'notary', current_date, null, null, parties, 'external/c1/doc-ok-v3.pdf', sha, 10, null, 'jornalir', null, null, v_id);
    raise exception 'registro já substituído não pode ser substituído de novo';
  exception when sqlstate '22023' then null; end;

  -- 4) imutabilidade: nem UPDATE de conteúdo nem DELETE, mesmo como superusuário
  perform set_config('role', 'postgres', true);
  begin update public.external_contract_records set signed_on = current_date where id = v_id2; raise exception 'update deveria falhar';
  exception when sqlstate '42501' then null; end;
  begin update public.external_contract_records set notes = 'adulterado' where id = v_id; raise exception 'update em substituído deveria falhar';
  exception when sqlstate '42501' then null; end;
  begin delete from public.external_contract_records where id = v_id2; raise exception 'delete deveria falhar';
  exception when sqlstate '42501' then null; end;

  -- 5) vínculo com contrato manual do Platform: exige referência; única entre ativos; nada é copiado
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.register_external_contract('commercial', c1, s1, null, 'external_document', current_date, null, null, parties, 'external/c1/plat-0.pdf', sha, 10, null, 'altnix_platform', null, null, null);
    raise exception 'origem Platform sem referência deveria ser recusada';
  exception when sqlstate '23514' then null; end;
  perform public.register_external_contract('commercial', c1, s1, null, 'external_document', current_date, null, null, parties, 'external/c1/plat-1.pdf', sha, 10, null, 'altnix_platform', 'PLAT-CONTRATO-77', null, null);
  begin
    perform public.register_external_contract('commercial', c1, s1, null, 'external_document', current_date, null, null, parties, 'external/c1/plat-2.pdf', sha, 10, null, 'altnix_platform', 'PLAT-CONTRATO-77', null, null);
    raise exception 'mesma referência do Platform duplicada deveria ser recusada';
  exception when unique_violation then null; end;

  -- 6) consulta por sistema: só quem foi disponibilizado para o sistema enxerga; PDF/caminho nunca sai
  perform set_config('role', 'postgres', true);
  select count(*) into v_n from public.external_contracts_for_system(c1, 'altnix_informativo');
  if v_n <> 0 then raise exception 'cliente não disponibilizado ao Informativo não pode aparecer'; end if;
  insert into public.client_digital_export_permissions(client_id, enabled) values (c1, true);
  select count(*) into v_n from public.external_contracts_for_system(c1, 'altnix_informativo');
  if v_n <> 3 then raise exception 'Informativo deveria ver 3 registros do cliente disponibilizado, viu %', v_n; end if;
  select count(*) into v_n from public.external_contracts_for_system(c1, 'altnix_platform');
  if v_n <> 0 then raise exception 'Platform não pode ver cliente que não foi disponibilizado a ele'; end if;
  insert into public.client_platform_export_permissions(client_id, enabled) values (c1, true);
  select count(*) into v_n from public.external_contracts_for_system(c1, 'altnix_platform');
  if v_n <> 3 then raise exception 'Platform deveria ver os registros após a disponibilização'; end if;
  select count(*) into v_n from public.external_contracts_for_system(c1, 'outro');
  if v_n <> 0 then raise exception 'sistema desconhecido não retorna nada'; end if;
  if exists (select 1 from information_schema.columns where table_name = 'external_contracts_for_system') then null; end if;
  if (select count(*) from pg_proc p where p.proname = 'external_contracts_for_system' and pg_get_function_result(p.oid) like '%document_path%') > 0 then
    raise exception 'a consulta não pode expor o caminho do PDF';
  end if;
  if has_function_privilege('authenticated', 'public.external_contracts_for_system(uuid,text)', 'execute') then
    raise exception 'consulta por sistema não pode ser executável por authenticated';
  end if;
end;
$check$;

rollback;
