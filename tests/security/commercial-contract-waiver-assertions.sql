-- Dispensa de formalização contratual (migration 20261130100000). PostgreSQL com o schema completo das migrations.
-- Tudo roda em UMA transação e termina em ROLLBACK: nenhum dado persiste.
begin;

insert into auth.users(id,email,email_confirmed_at) values
 ('aa000000-0000-4000-8000-000000000001','dono-teste@example.invalid',now()),
 ('aa000000-0000-4000-8000-000000000002','operador-teste@example.invalid',now());
-- O perfil é criado pelo trigger de auth.users; aqui apenas define papel/atividade (ou cria se o trigger não existir).
insert into public.profiles(id,name,role,active) values
 ('aa000000-0000-4000-8000-000000000001','Dono Teste','owner',true),
 ('aa000000-0000-4000-8000-000000000002','Operador Teste','operator',true)
on conflict (id) do update set name=excluded.name, role=excluded.role, active=true;
insert into public.staff_memberships(profile_id) values
 ('aa000000-0000-4000-8000-000000000001'),('aa000000-0000-4000-8000-000000000002')
on conflict do nothing;
insert into public.clients(id,kind,company_name,status) values
 ('aa000000-0000-4000-8000-0000000000c1','company','Cliente Teste Dispensa','active');

select set_config('request.jwt.claim.sub','aa000000-0000-4000-8000-000000000001',true);
insert into public.commercial_sales(id,client_id,status,channel,description,start_date,amount,items_snapshot) values
 ('aa000000-0000-4000-8000-0000000000a1','aa000000-0000-4000-8000-0000000000c1','approved','advertising','Impresso + painel (teste)',current_date,1000,
  '[{"productName":"Painel","serviceChannel":"led_panel","totalAmount":600,"quantity":1},
    {"productName":"Jornal","serviceChannel":"newspaper","totalAmount":400,"quantity":1}]'::jsonb);

do $check$
declare
  v_pkg uuid; v_n integer; v_state text; v_led uuid; v_assess jsonb;
  v_owner uuid := 'aa000000-0000-4000-8000-000000000001';
  v_operator uuid := 'aa000000-0000-4000-8000-000000000002';
  v_reason text := 'Contrato dispensado: cliente antigo com acordo verbal registrado pela diretoria.';
begin
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id='aa000000-0000-4000-8000-0000000000a1';
  if v_pkg is null then raise exception 'rascunho da contratação não foi criado'; end if;
  if (select formalization from public.commercial_contract_packages where id=v_pkg)<>'formal' then
    raise exception 'padrão deve ser formal (nenhum contrato existente é dispensado automaticamente)';
  end if;
  if (select count(*) from public.commercial_contract_services where package_id=v_pkg)<>2 then
    raise exception 'deveria haver dois serviços na contratação combinada';
  end if;

  -- Sem permissão (operador sem ação de revisão): negado
  perform set_config('request.jwt.claim.sub',v_operator::text,true);
  begin
    perform public.commercial_waive_contract(v_pkg,v_reason,true);
    raise exception 'operador sem permissão conseguiu dispensar';
  exception when sqlstate '42501' then null; end;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  -- Confirmação obrigatória
  begin
    perform public.commercial_waive_contract(v_pkg,v_reason,false);
    raise exception 'dispensou sem confirmação';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.commercial_waive_contract(v_pkg,v_reason,null);
    raise exception 'dispensou com confirmação nula';
  exception when sqlstate '22023' then null; end;
  -- Justificativa obrigatória (20 a 1000)
  begin
    perform public.commercial_waive_contract(v_pkg,'curta',true);
    raise exception 'dispensou com justificativa curta';
  exception when sqlstate '23514' then null; end;
  begin
    perform public.commercial_waive_contract(v_pkg,repeat('x',1001),true);
    raise exception 'dispensou com justificativa longa demais';
  exception when sqlstate '23514' then null; end;
  begin
    perform public.commercial_waive_contract(v_pkg,repeat(' ',30),true);
    raise exception 'dispensou com justificativa só de espaços';
  exception when sqlstate '23514' then null; end;
  -- Serviços sem condições completas: precisa preencher antes
  begin
    perform public.commercial_waive_contract(v_pkg,v_reason,true);
    raise exception 'dispensou com serviços incompletos';
  exception when sqlstate '23514' then null; end;

  update public.commercial_contract_services set starts_on=current_date, ends_on=current_date+90,
    service_scope='Publicação conforme condições da venda', service_location='Praça central'
   where package_id=v_pkg;

  -- Avaliação financeira/operacional do serviço ANTES da dispensa (a dispensa não pode alterá-la)
  select id into v_led from public.commercial_contract_services where package_id=v_pkg and service_channel='led_panel';
  v_assess := public.altnix_assess_service_finance(v_led,0);
  if v_assess is null then raise exception 'serviço LED deveria ser avaliável pelo financeiro'; end if;

  -- Dispensa válida
  perform public.commercial_waive_contract(v_pkg,v_reason,true);
  if public.altnix_assess_service_finance(v_led,0) is distinct from v_assess then
    raise exception 'a dispensa alterou a avaliação financeira/operacional do serviço';
  end if;
  select formalization into v_state from public.commercial_contract_packages where id=v_pkg;
  if v_state<>'waived' then raise exception 'estado não mudou para waived'; end if;
  if not exists(select 1 from public.commercial_contract_packages where id=v_pkg and waived_by=v_owner
      and waived_at is not null and waiver_reason=v_reason and status='draft') then
    raise exception 'responsável, data/hora e motivo não foram registrados';
  end if;
  if (select count(*) from public.commercial_contract_waiver_events where package_id=v_pkg and event_type='waived' and actor_id=v_owner)<>1 then
    raise exception 'evento de dispensa não registrado';
  end if;
  -- Venda, serviços e financeiro intactos
  if (select status from public.commercial_sales where id='aa000000-0000-4000-8000-0000000000a1')<>'approved'
     or (select count(*) from public.commercial_contract_services where package_id=v_pkg)<>2 then
    raise exception 'dispensa alterou venda ou serviços';
  end if;
  -- Repetir é recusado
  begin
    perform public.commercial_waive_contract(v_pkg,v_reason,true);
    raise exception 'dispensou duas vezes';
  exception when sqlstate '23505' then null; end;
  -- Visão de formalização identifica os serviços dispensados
  select count(*) into v_n from public.commercial_contract_service_formalization where package_id=v_pkg and formalization_status='waived';
  if v_n<>2 then raise exception 'visão não identificou os dois serviços dispensados (%)',v_n; end if;

  -- Guardas (como superusuário: triggers continuam valendo)
  reset role;
  begin
    update public.commercial_contract_packages set waiver_reason='alteração direta sem a ação própria, tentativa' where id=v_pkg;
    raise exception 'UPDATE direto alterou a dispensa';
  exception when sqlstate '42501' then null; end;
  begin
    update public.commercial_contract_packages set status='pending_legal_review' where id=v_pkg;
    raise exception 'contratação dispensada foi para revisão jurídica';
  exception when sqlstate '23514' then null; end;
  begin
    insert into public.commercial_contract_documents(id,package_id,template_id,template_version,file_reference,sha256,size_bytes,title,issued_by)
      values(gen_random_uuid(),v_pkg,gen_random_uuid(),1,'x/y.pdf',repeat('a',64),10,'Doc',v_owner);
    raise exception 'emitiu documento com formalização dispensada';
  exception when sqlstate '23514' then null; end;
  -- Histórico imutável
  begin
    update public.commercial_contract_waiver_events set reason='reescrita do histórico de dispensa de contrato' where package_id=v_pkg;
    raise exception 'histórico foi alterado';
  exception when sqlstate '42501' then null; end;
  begin
    delete from public.commercial_contract_waiver_events where package_id=v_pkg;
    raise exception 'histórico foi apagado';
  exception when sqlstate '42501' then null; end;

  -- Restauração exige permissão, confirmação e justificativa
  perform set_config('request.jwt.claim.sub',v_operator::text,true);
  begin
    perform public.commercial_restore_contract_formalization(v_pkg,v_reason,true);
    raise exception 'operador sem permissão restaurou';
  exception when sqlstate '42501' then null; end;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  begin
    perform public.commercial_restore_contract_formalization(v_pkg,v_reason,false);
    raise exception 'restaurou sem confirmação';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.commercial_restore_contract_formalization(v_pkg,'curta',true);
    raise exception 'restaurou sem justificativa';
  exception when sqlstate '23514' then null; end;
  perform public.commercial_restore_contract_formalization(v_pkg,'Cliente pediu contrato formal; retomando o fluxo jurídico normal.',true);
  if not exists(select 1 from public.commercial_contract_packages where id=v_pkg and formalization='formal'
      and waived_by is null and waived_at is null and waiver_reason is null) then
    raise exception 'restauração não limpou os campos';
  end if;
  if public.altnix_assess_service_finance(v_led,0) is distinct from v_assess then
    raise exception 'a restauração alterou a avaliação financeira/operacional do serviço';
  end if;
  if (select count(*) from public.commercial_contract_waiver_events where package_id=v_pkg)<>2 then
    raise exception 'histórico deve manter dispensa e restauração';
  end if;
  begin
    perform public.commercial_restore_contract_formalization(v_pkg,v_reason,true);
    raise exception 'restaurou contratação que não estava dispensada';
  exception when sqlstate '23514' then null; end;
  select count(*) into v_n from public.commercial_contract_service_formalization where package_id=v_pkg and formalization_status='in_preparation';
  if v_n<>2 then raise exception 'serviços deveriam voltar a "em preparação" (%)',v_n; end if;

  -- Contrato já emitido NUNCA pode ser dispensado
  reset role;
  insert into public.contract_templates(id,group_id,version,title,category,content,active)
    values('aa000000-0000-4000-8000-0000000000e1','aa000000-0000-4000-8000-0000000000e1',1,'Modelo teste','commercial_combined','texto',true);
  -- A governança de modelos força active=false na inserção; ativa só esta linha de teste.
  set local session_replication_role = replica;
  update public.contract_templates set active=true, legal_approved_at=now(), legal_approved_by=v_owner,
    legal_approval_note='Aprovação fictícia somente para o teste.', legal_approval_evidence='evidência fictícia do teste',
    legal_approval_content_sha256=encode(sha256(convert_to('texto','UTF8')),'hex') where id='aa000000-0000-4000-8000-0000000000e1';
  set local session_replication_role = origin;
  -- Com aprovação jurídica ativa não se dispensa: é preciso reabrir pelo fluxo existente
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  insert into public.commercial_contract_template_assignments(package_id,template_id)
    values(v_pkg,'aa000000-0000-4000-8000-0000000000e1');
  update public.commercial_contract_packages set status='pending_legal_review' where id=v_pkg;
  update public.commercial_contract_packages set status='legal_approved', approved_by=v_owner, approved_at=now(),
    approval_note='Conferência jurídica aprovada para o teste de dispensa de contrato.' where id=v_pkg;
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  begin
    perform public.commercial_waive_contract(v_pkg,v_reason,true);
    raise exception 'dispensou contratação com aprovação jurídica ativa';
  exception when sqlstate '23514' then null; end;
  -- Contrato emitido: nunca dispensável, e a visão identifica o documento formal
  reset role;
  insert into storage.objects(bucket_id,name) values('contract-documents','commercial-contracts/'||v_pkg::text||'/aa000000-0000-4000-8000-0000000000d1.pdf');
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  insert into public.commercial_contract_documents(id,package_id,template_id,template_version,file_reference,sha256,size_bytes,title,issued_by)
    values('aa000000-0000-4000-8000-0000000000d1',v_pkg,'aa000000-0000-4000-8000-0000000000e1',1,
      'commercial-contracts/'||v_pkg::text||'/aa000000-0000-4000-8000-0000000000d1.pdf',repeat('b',64),10,'Contrato emitido',v_owner);
  begin
    perform public.commercial_waive_contract(v_pkg,v_reason,true);
    raise exception 'dispensou contrato já emitido';
  exception when sqlstate '23514' then null; end;
  if (select formalization from public.commercial_contract_packages where id=v_pkg)<>'formal' then
    raise exception 'contrato emitido teve a formalização alterada';
  end if;
  select count(*) into v_n from public.commercial_contract_service_formalization where package_id=v_pkg and formalization_status='document_issued';
  if v_n<>2 then raise exception 'visão deveria marcar documento emitido (%)',v_n; end if;

  -- Permissões de execução: anônimo não executa
  if has_function_privilege('anon','public.commercial_waive_contract(uuid,text,boolean)','execute')
     or has_function_privilege('anon','public.commercial_restore_contract_formalization(uuid,text,boolean)','execute') then
    raise exception 'anon não deveria executar as funções de dispensa';
  end if;
  if has_table_privilege('anon','public.commercial_contract_service_formalization','select') then
    raise exception 'anon não deveria ler a visão de formalização';
  end if;
end
$check$;

rollback;
select 'commercial contract waiver: OK' as result;
