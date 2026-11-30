-- Modelos v3 + segurança jurídica do versionamento (migration 20261202100000). Rodar DEPOIS de aplicar a migration.
-- Tudo em UMA transação com ROLLBACK: aprovações/ativações aqui são SÓ de teste e não persistem.
begin;

do $check$
declare
  v_owner uuid := 'ee000000-0000-4000-8000-000000000001';
  v_client uuid := 'ee000000-0000-4000-8000-0000000000c1';
  v_sale uuid := 'ee000000-0000-4000-8000-0000000000a1';
  v_contract uuid := 'ee000000-0000-4000-8000-0000000000b1';
  v_pkg uuid; v_n integer; v_tpl uuid; v_news3 uuid; v_news4 uuid; v_led3 uuid; v_gen2 uuid; v_sub3 uuid; v_svc uuid;
  v_msg text;
  t record;
begin
  -- 1) Estado após a migration: 7 versões novas, inativas, sem teste e sem aprovação; anteriores preservadas.
  if (select count(*) from public.contract_templates where version = 3) <> 6 then raise exception 'esperava 6 modelos v3'; end if;
  if (select count(*) from public.contract_templates where category = 'commercial_generic' and version = 2) <> 1 then raise exception 'genérico v2 ausente'; end if;
  if (select count(*) from public.contract_templates where version = 1) <> 7 or (select count(*) from public.contract_templates where version = 2) <> 7 then
    raise exception 'versões anteriores alteradas (esperava 7 v1 e 7 v2)';
  end if;
  if exists (select 1 from public.contract_templates where (version = 3 or (category = 'commercial_generic' and version = 2))
             and (active or test_enabled or legal_approved_at is not null)) then
    raise exception 'versão nova entrou ativa, em teste ou aprovada';
  end if;
  if exists (select 1 from public.contract_templates where (version = 3 or (category = 'commercial_generic' and version = 2))
             and (content ilike '%MINUTA%' or content ilike '%NÃO ASSINAR%' or content ilike '%NÃO É CONTRATO VÁLIDO%' or title ilike '%MINUTA%')) then
    raise exception 'texto definitivo ainda contém aviso de minuta';
  end if;
  if (select content from public.contract_templates where category = 'commercial_equipment_rental' and version = 3) ~ 'CONTRATANTE|CONTRATADA[^.]' then
    raise exception 'locação v3 ainda usa CONTRATANTE/CONTRATADA';
  end if;

  -- 2) Fixtures
  -- Só pode haver um proprietário: reaproveita o existente (banco local com dados de teste) ou cria um.
  select id into v_tpl from public.profiles where role='owner' and active limit 1;
  if v_tpl is not null then
    v_owner := v_tpl;
  else
    insert into auth.users(id,email,email_confirmed_at) values (v_owner,'dono-v3@example.invalid',now());
    -- Em banco novo o gatilho de auth.users já cria o perfil: promove-o (sem duplicar).
    insert into public.profiles(id,name,role,active) values (v_owner,'Dono V3','owner',true)
      on conflict (id) do update set name=excluded.name, role='owner', active=true;
  end if;
  insert into public.staff_memberships(profile_id) values (v_owner) on conflict do nothing;
  insert into public.clients(id,kind,company_name,status) values (v_client,'company','Cliente V3 Teste','active');
  perform set_config('request.jwt.claim.sub',v_owner::text,true);

  select id into v_news3 from public.contract_templates where category='commercial_newspaper' and version=3;
  select id into v_led3 from public.contract_templates where category='commercial_led_panel' and version=3;
  select id into v_gen2 from public.contract_templates where category='commercial_generic' and version=2;
  select id into v_sub3 from public.contract_templates where category='assinaturas' and version=3;

  -- 3) Sem modelo oficial: nada é escolhido (nunca minuta, versão antiga ou genérico como alternativa)
  insert into public.commercial_sales(id,client_id,status,channel,description,start_date,amount,items_snapshot) values
    (v_sale,v_client,'approved','advertising','Pacote misto (teste v3)',current_date,1500,
     '[{"productName":"Painel","serviceChannel":"led_panel","totalAmount":600,"quantity":1},
       {"productName":"Jornal","serviceChannel":"newspaper","totalAmount":500,"quantity":1},
       {"productName":"Instagram","serviceChannel":"social_media","totalAmount":400,"quantity":1}]'::jsonb);
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id=v_sale;
  perform public.set_commercial_contract_document_mode(v_pkg,'separate');
  select count(*) into v_n from public.commercial_contract_template_assignments where package_id=v_pkg;
  if v_n <> 0 then raise exception 'sem modelo oficial nada deveria ser escolhido (há %)', v_n; end if;

  -- 4) Versão antiga não pode ser aprovada/ativada depois da nova
  begin
    perform public.record_contract_template_legal_approval(
      (select id from public.contract_templates where category='commercial_newspaper' and version=2),'Tentativa de aprovar versão antiga.','teste');
    raise exception 'aprovou v2 depois da v3';
  exception when others then if sqlerrm like 'aprovou v2%' then raise; end if; end;

  -- 5) Só o genérico oficial: impresso e LED continuam pendentes; redes sociais usam o genérico
  perform public.record_contract_template_legal_approval(v_gen2,'Aprovação de teste em transação com rollback.','evidência de teste');
  perform public.set_contract_template_active(v_gen2,true);
  perform public.assign_commercial_contract_default_templates(v_pkg);
  if exists (select 1 from public.commercial_contract_template_assignments a join public.commercial_contract_services s on s.id=a.service_id
             where a.package_id=v_pkg and s.service_channel in ('newspaper','led_panel')) then
    raise exception 'genérico usado como alternativa para impresso/LED';
  end if;
  if (select a.template_id from public.commercial_contract_template_assignments a join public.commercial_contract_services s on s.id=a.service_id
      where a.package_id=v_pkg and s.service_channel='social_media') is distinct from v_gen2 then
    raise exception 'redes sociais deveria usar o genérico oficial';
  end if;

  -- 6) Impresso oficial (v3) é escolhido
  perform public.record_contract_template_legal_approval(v_news3,'Aprovação de teste em transação com rollback.','evidência de teste');
  perform public.set_contract_template_active(v_news3,true);
  perform public.assign_commercial_contract_default_templates(v_pkg);
  select a.template_id into v_tpl from public.commercial_contract_template_assignments a join public.commercial_contract_services s on s.id=a.service_id
    where a.package_id=v_pkg and s.service_channel='newspaper';
  if v_tpl is distinct from v_news3 then raise exception 'impresso deveria usar a v3 oficial'; end if;

  -- 7) Uma versão MAIS NOVA em revisão (v4 rascunho) não substitui nem desliga a oficial (v3)
  insert into public.contract_templates(group_id,version,title,category,modality,content,variables,active)
    select group_id,4,'Rascunho v4 (teste)',category,modality,content||' ',variables,true from public.contract_templates where id=v_news3
    returning id into v_news4;
  if (select active or legal_approved_at is not null from public.contract_templates where id=v_news4) then raise exception 'v4 entrou ativa/aprovada'; end if;
  if not public.contract_template_is_official(v_news3) then raise exception 'v3 deixou de ser oficial com uma v4 em rascunho'; end if;
  if public.contract_template_is_official(v_news4) then raise exception 'v4 rascunho tratada como oficial'; end if;
  delete from public.commercial_contract_template_assignments where package_id=v_pkg;
  perform public.assign_commercial_contract_default_templates(v_pkg);
  select a.template_id into v_tpl from public.commercial_contract_template_assignments a join public.commercial_contract_services s on s.id=a.service_id
    where a.package_id=v_pkg and s.service_channel='newspaper';
  if v_tpl is distinct from v_news3 then raise exception 'com v4 em rascunho, deveria continuar usando a v3 oficial'; end if;

  -- 8) Política de encargos e renovação (novas condições)
  begin update public.commercial_contract_default_terms set late_fee_percent=2.5 where singleton; raise exception 'multa 2,5%% aceita';
  exception when check_violation then null; end;
  begin update public.commercial_contract_default_terms set monthly_interest_percent=1.5 where singleton; raise exception 'juros 1,5%% aceitos';
  exception when check_violation then null; end;
  begin update public.commercial_contract_default_terms set auto_renewal=true where singleton; raise exception 'renovação automática aceita';
  exception when check_violation then null; end;
  update public.commercial_contract_default_terms set late_fee_percent=2, monthly_interest_percent=1 where singleton;
  if (select partial_cancellation_rule from public.commercial_contract_default_terms where singleton) ilike '%proposta comercial%' then
    raise exception 'padrão de cancelamento parcial ainda remete à proposta comercial';
  end if;
  begin
    perform public.commercial_save_package_terms(v_pkg, '{"lateFeePercent":2.5,"monthlyInterestPercent":0,"suspensionGraceDays":10,"cancellationNoticeDays":30,"materialLeadHours":48,"jurisdiction":"Santa Rosa do Sul – SC","autoRenewal":false,"unavailabilityCompensation":"x","partialCancellationRule":"y"}'::jsonb, false);
    raise exception 'condição com multa 2,5%% gravada';
  exception when others then if sqlerrm like 'condição com multa%' then raise; end if; end;
  begin
    perform public.commercial_save_package_terms(v_pkg, '{"lateFeePercent":0,"monthlyInterestPercent":0,"suspensionGraceDays":10,"cancellationNoticeDays":30,"materialLeadHours":48,"jurisdiction":"Santa Rosa do Sul – SC","autoRenewal":true,"unavailabilityCompensation":"x","partialCancellationRule":"y"}'::jsonb, false);
    raise exception 'renovação automática gravada';
  exception when others then if sqlerrm like 'renovação automática gravada%' then raise; end if; end;
  perform public.commercial_save_package_terms(v_pkg, '{"lateFeePercent":2,"monthlyInterestPercent":1,"suspensionGraceDays":10,"cancellationNoticeDays":30,"materialLeadHours":48,"jurisdiction":"Santa Rosa do Sul – SC","autoRenewal":false,"unavailabilityCompensation":"x","partialCancellationRule":"y"}'::jsonb, true);

  -- 9) Vínculo: modelo não oficial e genérico para canal com modelo próprio são recusados
  begin
    insert into public.commercial_contract_template_assignments(package_id,service_id,template_id,custom_values,assigned_by)
      select v_pkg, s.id, v_led3, '{}'::jsonb, v_owner from public.commercial_contract_services s where s.package_id=v_pkg and s.service_channel='led_panel';
    raise exception 'vínculo com LED v3 não aprovado aceito';
  exception when check_violation then null; end;
  begin
    insert into public.commercial_contract_template_assignments(package_id,service_id,template_id,custom_values,assigned_by)
      select v_pkg, s.id, v_gen2, '{}'::jsonb, v_owner from public.commercial_contract_services s where s.package_id=v_pkg and s.service_channel='led_panel';
    raise exception 'genérico vinculado a serviço de LED';
  exception when check_violation then null; end;

  -- 10) Emissão comercial: modelo que deixou de ser oficial (aprovação revogada) é recusado; o oficial passa da conferência de versão
  perform public.record_contract_template_legal_approval(v_led3,'Aprovação de teste em transação com rollback.','evidência de teste');
  perform public.set_contract_template_active(v_led3,true);
  insert into public.commercial_contract_template_assignments(package_id,service_id,template_id,custom_values,assigned_by)
    select v_pkg, s.id, v_led3, '{}'::jsonb, v_owner from public.commercial_contract_services s where s.package_id=v_pkg and s.service_channel='led_panel';
  -- Sem início, término, objeto e local (obrigatório no LED), a contratação nem chega à revisão:
  begin
    update public.commercial_contract_packages set status='pending_legal_review' where id=v_pkg;
    raise exception 'revisão aceita com local/objeto pendentes';
  exception when others then if sqlerrm like 'revisão aceita%' then raise; end if; end;
  update public.commercial_contract_services set starts_on=current_date, ends_on=current_date+90,
    service_scope='Veiculação conforme cláusula 2', service_location='Praça central' where package_id=v_pkg;
  update public.commercial_contract_packages set status='pending_legal_review' where id=v_pkg;
  update public.commercial_contract_packages set status='legal_approved',
    approval_note='Conferência jurídica de teste em transação com rollback.' where id=v_pkg;
  -- Depois da conferência, a aprovação jurídica do modelo de LED é revogada: deixa de ser oficial.
  perform public.revoke_contract_template_legal_approval(v_led3,'Revogação de teste: parecer retirado pelo advogado.');
  select a.service_id into v_svc from public.commercial_contract_template_assignments a join public.commercial_contract_services s on s.id=a.service_id
    where a.package_id=v_pkg and s.service_channel='newspaper';
  begin
    insert into public.commercial_contract_documents(id,package_id,service_id,template_id,template_version,file_reference,sha256,size_bytes,title)
    select gen_random_uuid(), v_pkg, s.id, v_led3, 3, 'x', repeat('a',64), 1, 'LED' from public.commercial_contract_services s where s.package_id=v_pkg and s.service_channel='led_panel';
    raise exception 'documento com LED v3 não aprovado foi aceito';
  exception when others then
    v_msg := sqlerrm;
    if v_msg not like '%versão oficial%' then raise exception 'esperava recusa por modelo não oficial, veio: %', v_msg; end if;
  end;
  begin
    insert into public.commercial_contract_documents(id,package_id,service_id,template_id,template_version,file_reference,sha256,size_bytes,title)
    values (gen_random_uuid(), v_pkg, v_svc, v_news3, 2, 'x', repeat('a',64), 1, 'Jornal');
    raise exception 'documento com versão divergente foi aceito';
  exception when others then
    v_msg := sqlerrm;
    if v_msg not like '%versão oficial%' then raise exception 'esperava recusa por versão divergente, veio: %', v_msg; end if;
  end;
  begin
    insert into public.commercial_contract_documents(id,package_id,service_id,template_id,template_version,file_reference,sha256,size_bytes,title)
    values (gen_random_uuid(), v_pkg, v_svc, v_news3, 3, 'x', repeat('a',64), 1, 'Jornal');
    raise exception 'documento sem PDF armazenado foi aceito';
  exception when others then
    v_msg := sqlerrm;
    -- passou pela conferência de modelo oficial e parou na evidência (caminho/PDF), como esperado
    if v_msg like '%versão oficial%' or v_msg like 'documento sem PDF%' then raise exception 'modelo oficial recusado indevidamente: %', v_msg; end if;
  end;

  -- 11) Institucional: documento definitivo só com modelo oficial e versão exata; anexo sem modelo continua livre
  insert into public.institutional_contracts(id,client_id,object,status) values (v_contract,v_client,'Assinatura teste v3','active');
  begin
    insert into public.contract_documents(contract_id,document_type,name,template_id,template_version) values (v_contract,'contract','Gerado',v_sub3,3);
    raise exception 'documento institucional com modelo não aprovado foi aceito';
  exception when check_violation then null; end;
  insert into public.contract_documents(contract_id,document_type,name) values (v_contract,'contract','PDF assinado externamente (sem modelo)');
  perform public.record_contract_template_legal_approval(v_sub3,'Aprovação de teste em transação com rollback.','evidência de teste');
  perform public.set_contract_template_active(v_sub3,true);
  begin
    insert into public.contract_documents(contract_id,document_type,name,template_id,template_version) values (v_contract,'contract','Gerado',v_sub3,2);
    raise exception 'documento institucional com versão divergente foi aceito';
  exception when check_violation then null; end;
  insert into public.contract_documents(contract_id,document_type,name,template_id,template_version) values (v_contract,'contract','Gerado',v_sub3,3);
end
$check$;

rollback;
select 'contract templates v3 + versionamento oficial: OK' as result;
