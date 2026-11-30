-- Modelos comerciais v2 (migration 20261130110000). Rodar DEPOIS de aplicar a migration (PostgreSQL com o schema completo)
-- e ANTES da 20261202100000 (v3): retrata o estado em que a v2 era a versão mais recente. Após a v3, vale
-- tests/security/contract-templates-v3-assertions.sql.
-- Tudo roda em UMA transação com ROLLBACK: a aprovação/ativação usadas aqui são SÓ de teste e não persistem.
begin;

do $check$
declare
  v_rows integer; v_n integer;
  v_owner uuid := 'dd000000-0000-4000-8000-000000000001';
  v_sale uuid := 'dd000000-0000-4000-8000-0000000000a1';
  v_client uuid := 'dd000000-0000-4000-8000-0000000000c1';
  v_pkg uuid; t record; v_led uuid; v_news uuid; v_social uuid; v_combined uuid; v_generic uuid;
begin
  -- 1) Estado após a migration: 13 linhas (6 v1 + 6 v2 + 1 genérico), tudo inativo, sem teste e sem aprovação
  select count(*) into v_rows from public.contract_templates;
  if v_rows <> 13 then raise exception 'esperava 13 modelos (6 v1 + 6 v2 + genérico), há %', v_rows; end if;
  if exists (select 1 from public.contract_templates where active or test_enabled or legal_approved_at is not null
      or legal_approved_by is not null or legal_approval_note is not null) then
    raise exception 'há modelo ativo, em teste ou aprovado ao aplicar a migration';
  end if;
  if (select count(*) from public.contract_templates where version = 1) <> 7
     or (select count(*) from public.contract_templates where version = 2) <> 6 then
    raise exception 'versões inesperadas (7 v1 incluindo o genérico, 6 v2)';
  end if;
  -- v1 preservada (mesmo texto, nenhuma alteração)
  if (select count(*) from public.contract_templates v1 join public.contract_templates v2 on v2.group_id=v1.group_id and v2.version=2
        where v1.version=1 and v1.content is distinct from v2.content) <> 6 then
    raise exception 'v1 e v2 deveriam ser textos distintos e coexistir';
  end if;
  if (select count(*) from public.contract_templates where category='commercial_generic' and version=1 and modality='commercial') <> 1 then
    raise exception 'modelo genérico ausente';
  end if;
  if (select modality from public.contract_templates where category='assinaturas' and version=2) <> 'institutional' then
    raise exception 'assinatura deveria ser institucional';
  end if;

  -- 2) Fixtures de teste
  insert into auth.users(id,email,email_confirmed_at) values (v_owner,'dono-modelos@example.invalid',now());
  insert into public.profiles(id,name,role,active) values (v_owner,'Dono Modelos','owner',true)
    on conflict (id) do update set role='owner', active=true;
  insert into public.staff_memberships(profile_id) values (v_owner) on conflict do nothing;
  insert into public.clients(id,kind,company_name,status) values (v_client,'company','Cliente Modelos Teste','active');
  perform set_config('request.jwt.claim.sub',v_owner::text,true);

  -- 3) Só a versão mais recente pode ser aprovada e ativada
  select id into v_led from public.contract_templates where category='commercial_led_panel' and version=1;
  begin
    perform public.record_contract_template_legal_approval(v_led,'Tentativa de aprovar a versão antiga em teste.','evidência de teste');
    raise exception 'aprovou a v1 depois da v2';
  exception when others then
    if sqlerrm like 'aprovou a v1%' then raise; end if;
  end;
  begin
    perform public.set_contract_template_active(v_led,true);
    raise exception 'ativou a v1 depois da v2';
  exception when others then
    if sqlerrm like 'ativou a v1%' then raise; end if;
  end;

  -- 4) Caminho OFICIAL (apenas teste, rollback): aprovar e ativar a v2 de cada modelo
  for t in select id from public.contract_templates where version = 2 or category = 'commercial_generic' loop
    perform public.record_contract_template_legal_approval(t.id,'Aprovação de teste em transação com rollback.','evidência de teste');
    perform public.set_contract_template_active(t.id,true);
  end loop;
  if (select count(*) from public.contract_templates where active) <> 7 then raise exception 'deveria haver 7 modelos ativos no teste'; end if;

  -- 5) Seleção automática por canal (documentos individuais) e combinado
  insert into public.commercial_sales(id,client_id,status,channel,description,start_date,amount,items_snapshot) values
    (v_sale,v_client,'approved','advertising','Pacote misto (teste)',current_date,1500,
     '[{"productName":"Painel","serviceChannel":"led_panel","totalAmount":600,"quantity":1},
       {"productName":"Jornal","serviceChannel":"newspaper","totalAmount":500,"quantity":1},
       {"productName":"Instagram","serviceChannel":"social_media","totalAmount":400,"quantity":1}]'::jsonb);
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id=v_sale;
  if v_pkg is null then raise exception 'rascunho não criado'; end if;
  perform public.set_commercial_contract_document_mode(v_pkg,'separate');
  select a.template_id into v_news from public.commercial_contract_template_assignments a
    join public.commercial_contract_services s on s.id=a.service_id where a.package_id=v_pkg and s.service_channel='newspaper';
  select a.template_id into v_led from public.commercial_contract_template_assignments a
    join public.commercial_contract_services s on s.id=a.service_id where a.package_id=v_pkg and s.service_channel='led_panel';
  select a.template_id into v_social from public.commercial_contract_template_assignments a
    join public.commercial_contract_services s on s.id=a.service_id where a.package_id=v_pkg and s.service_channel='social_media';
  if (select category||':'||version from public.contract_templates where id=v_news) <> 'commercial_newspaper:2' then raise exception 'jornal impresso não escolheu a v2'; end if;
  if (select category||':'||version from public.contract_templates where id=v_led) <> 'commercial_led_panel:2' then raise exception 'LED não escolheu a v2'; end if;
  if (select category||':'||version from public.contract_templates where id=v_social) <> 'commercial_generic:1' then raise exception 'redes sociais deveria usar o modelo genérico'; end if;
  select count(*) into v_n from public.commercial_contract_template_assignments where package_id=v_pkg;
  if v_n <> 3 then raise exception 'um modelo por serviço esperado, há %', v_n; end if;

  perform public.set_commercial_contract_document_mode(v_pkg,'combined');
  select a.template_id into v_combined from public.commercial_contract_template_assignments a where a.package_id=v_pkg and a.service_id is null;
  if (select category||':'||version from public.contract_templates where id=v_combined) <> 'commercial_combined:2' then raise exception 'documento único deveria usar o combinado v2'; end if;
  if (select count(*) from public.commercial_contract_template_assignments where package_id=v_pkg) <> 1 then raise exception 'combinado: apenas um modelo'; end if;

  -- 6) Dispensa justificada continua independente dos modelos (sem documento nem modelo)
  update public.commercial_contract_services set starts_on=current_date, ends_on=current_date+90,
    service_scope='Conforme proposta', service_location='Praça central' where package_id=v_pkg;
  perform public.commercial_waive_contract(v_pkg,'Dispensa de teste: cliente com acordo registrado pela diretoria.',true);
  if (select formalization from public.commercial_contract_packages where id=v_pkg) <> 'waived' then raise exception 'dispensa não aplicada'; end if;
  perform public.commercial_restore_contract_formalization(v_pkg,'Restauração de teste para voltar ao contrato formal.',true);
end
$check$;

rollback;
select 'commercial contract templates v2: OK' as result;
