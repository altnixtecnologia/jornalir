-- Condições contratuais comerciais (migration 20261201100000). PostgreSQL com o schema completo das migrations.
-- Tudo roda em UMA transação e termina em ROLLBACK: nenhum dado persiste.
begin;

insert into auth.users(id,email,email_confirmed_at) values
 ('bb000000-0000-4000-8000-000000000001','dono-terms@example.invalid',now()),
 ('bb000000-0000-4000-8000-000000000002','operador-terms@example.invalid',now());
insert into public.profiles(id,name,role,active) values
 ('bb000000-0000-4000-8000-000000000001','Dono Teste','owner',true),
 ('bb000000-0000-4000-8000-000000000002','Operador Teste','operator',true)
on conflict (id) do update set name=excluded.name, role=excluded.role, active=true;
insert into public.staff_memberships(profile_id) values
 ('bb000000-0000-4000-8000-000000000001'),('bb000000-0000-4000-8000-000000000002')
on conflict do nothing;
insert into public.clients(id,kind,company_name,status) values
 ('bb000000-0000-4000-8000-0000000000c1','company','Cliente Teste Condicoes','active');

select set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000001',true);
insert into public.commercial_sales(id,client_id,status,channel,description,start_date,amount,items_snapshot) values
 ('bb000000-0000-4000-8000-0000000000a1','bb000000-0000-4000-8000-0000000000c1','approved','advertising','Painel (teste)',current_date,600,
  '[{"productName":"Painel","serviceChannel":"led_panel","totalAmount":600,"quantity":1}]'::jsonb);

do $check$
declare
  v_owner uuid := 'bb000000-0000-4000-8000-000000000001';
  v_operator uuid := 'bb000000-0000-4000-8000-000000000002';
  v_pkg uuid; v_led uuid; v_assess jsonb; v_got jsonb; v_n integer;
  v_terms jsonb := '{"lateFeePercent":0,"monthlyInterestPercent":0,"suspensionGraceDays":10,"cancellationNoticeDays":30,"materialLeadHours":48,
    "jurisdiction":"Santa Rosa do Sul – SC","autoRenewal":false,"unavailabilityCompensation":"compensação proporcional","partialCancellationRule":"recalcular conforme acordado"}'::jsonb;
begin
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id='bb000000-0000-4000-8000-0000000000a1';
  if v_pkg is null then raise exception 'rascunho da contratação não foi criado'; end if;
  select id into v_led from public.commercial_contract_services where package_id=v_pkg and service_channel='led_panel';

  -- 1) padrões: linha única com os valores do proprietário (tolerância 3 dias desde a migration 20261202110000)
  select count(*) into v_n from public.commercial_contract_default_terms
   where late_fee_percent=0 and monthly_interest_percent=0 and suspension_grace_days=3 and cancellation_notice_days=30
     and material_lead_hours=48 and jurisdiction='Santa Rosa do Sul – SC' and auto_renewal=false;
  if v_n<>1 then raise exception 'padrões do proprietário não foram criados corretamente'; end if;

  -- 2) permissões dos padrões: operador sem permissão não lê nem altera (RLS e função)
  perform set_config('request.jwt.claim.sub',v_operator::text,true);
  set local role authenticated;
  select count(*) into v_n from public.commercial_contract_default_terms;
  if v_n<>0 then raise exception 'operador leu a tabela de padrões'; end if;
  update public.commercial_contract_default_terms set late_fee_percent=9;
  get diagnostics v_n = row_count;
  if v_n<>0 then raise exception 'operador alterou os padrões'; end if;
  begin
    perform public.get_commercial_contract_default_terms();
    raise exception 'operador sem permissão consultou os padrões pela função';
  exception when sqlstate '42501' then null; end;
  begin
    perform 1 from public.commercial_contract_package_terms;
    raise exception 'tabela de condições acordadas acessível diretamente';
  exception when sqlstate '42501' then null; end;
  reset role;

  -- 3) proprietário altera os padrões (auditado) e a função de leitura reflete
  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  set local role authenticated;
  update public.commercial_contract_default_terms set suspension_grace_days=15;
  get diagnostics v_n = row_count;
  reset role;
  if v_n<>1 then raise exception 'proprietário não conseguiu alterar os padrões'; end if;
  if (public.get_commercial_contract_default_terms()->>'suspension_grace_days')::int<>15 then raise exception 'função não reflete o padrão alterado'; end if;
  if not exists (select 1 from public.audit_events where entity_type='commercial_contract_default_terms' and action='update'
                   and metadata->'changed_columns' ? 'suspension_grace_days') then
    raise exception 'alteração dos padrões não foi auditada';
  end if;
  begin
    update public.commercial_contract_default_terms set late_fee_percent=101;
    raise exception 'multa fora do limite aceita';
  exception when sqlstate '23514' then null; end;
  begin
    update public.commercial_contract_default_terms set suspension_grace_days=31;
    raise exception 'tolerância fora do limite aceita';
  exception when sqlstate '23514' then null; end;

  -- avaliação financeira/operacional do serviço ANTES de gravar condições (não pode mudar)
  update public.commercial_contract_services set starts_on=current_date, ends_on=current_date+90,
    service_scope='Exibição', service_location='Praça central' where package_id=v_pkg;
  v_assess := public.altnix_assess_service_finance(v_led,0);

  -- 4) condições acordadas: permissão, validação, gravação, confirmação
  perform set_config('request.jwt.claim.sub',v_operator::text,true);
  begin
    perform public.commercial_save_package_terms(v_pkg,v_terms,true);
    raise exception 'operador sem permissão gravou condições';
  exception when sqlstate '42501' then null; end;
  begin
    perform public.commercial_get_package_terms(v_pkg);
    raise exception 'operador sem permissão leu condições';
  exception when sqlstate '42501' then null; end;

  perform set_config('request.jwt.claim.sub',v_owner::text,true);
  if public.commercial_get_package_terms(v_pkg) is not null then raise exception 'não deveria haver condições antes de gravar'; end if;
  begin
    perform public.commercial_save_package_terms(v_pkg,v_terms || '{"lateFeePercent":101}',true);
    raise exception 'multa fora do limite aceita no snapshot';
  exception when sqlstate '23514' then null; end;
  begin
    perform public.commercial_save_package_terms(v_pkg,v_terms || '{"suspensionGraceDays":31}',true);
    raise exception 'tolerância fora do limite aceita no snapshot';
  exception when sqlstate '23514' then null; end;
  begin
    perform public.commercial_save_package_terms(v_pkg,v_terms - 'jurisdiction',true);
    raise exception 'foro ausente aceito';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.commercial_save_package_terms(v_pkg,'[]'::jsonb,true);
    raise exception 'condições não objeto aceitas';
  exception when sqlstate '22023' then null; end;

  -- rascunho salvo sem confirmar
  perform public.commercial_save_package_terms(v_pkg,v_terms,false);
  v_got := public.commercial_get_package_terms(v_pkg);
  if v_got->>'confirmedAt' is not null then raise exception 'salvar sem confirmar não pode confirmar'; end if;
  -- finalizar (confirmar) grava o snapshot
  perform public.commercial_save_package_terms(v_pkg,v_terms,true);
  v_got := public.commercial_get_package_terms(v_pkg);
  if v_got->>'confirmedAt' is null or (v_got->'terms'->>'suspensionGraceDays')::int<>10 then
    raise exception 'snapshot confirmado deveria guardar 10 dias de tolerância (valor acordado)';
  end if;
  if not exists (select 1 from public.audit_events where entity_type='commercial_contract_package' and entity_id=v_pkg and action='confirm_terms') then
    raise exception 'confirmação das condições não foi auditada';
  end if;

  -- 5) mudar os padrões depois NÃO altera o que foi acordado
  update public.commercial_contract_default_terms set suspension_grace_days=3, late_fee_percent=2, jurisdiction='Outra Comarca – SC';
  v_got := public.commercial_get_package_terms(v_pkg);
  if (v_got->'terms'->>'suspensionGraceDays')::int<>10 or (v_got->'terms'->>'lateFeePercent')::numeric<>0
     or v_got->'terms'->>'jurisdiction'<>'Santa Rosa do Sul – SC' then
    raise exception 'alterar os padrões modificou condições já acordadas';
  end if;

  -- 6) a avaliação financeira/operacional (suspensão) não depende destas tabelas
  if public.altnix_assess_service_finance(v_led,0) is distinct from v_assess then
    raise exception 'gravar condições/alterar padrões mudou a avaliação de suspensão';
  end if;
  if exists (select 1 from altnix_operational.service_binding where financial_grace_days is not null) then
    raise exception 'a configuração contratual não pode ativar suspensão automática';
  end if;
end
$check$;

-- (a exigência de modelo por serviço é de outra migration; aqui só interessa o congelamento das condições)
set local session_replication_role = replica;
update public.commercial_contract_packages set status='pending_legal_review' where commercial_sale_id='bb000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

do $c$
declare
  v_pkg uuid;
  v_terms jsonb := '{"lateFeePercent":0,"monthlyInterestPercent":0,"suspensionGraceDays":10,"cancellationNoticeDays":30,"materialLeadHours":48,
    "jurisdiction":"Santa Rosa do Sul – SC","autoRenewal":false,"unavailabilityCompensation":"compensação proporcional","partialCancellationRule":"recalcular conforme acordado"}'::jsonb;
begin
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id='bb000000-0000-4000-8000-0000000000a1';
  perform set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000001',true);
  -- 7) depois da revisão, o snapshot é imutável (função e UPDATE direto)
  begin
    perform public.commercial_save_package_terms(v_pkg,v_terms || '{"cancellationNoticeDays":5}',true);
    raise exception 'condições alteradas depois do rascunho';
  exception when sqlstate '23514' then null; end;
  begin
    update public.commercial_contract_package_terms set terms = terms || '{"cancellationNoticeDays":5}' where package_id=v_pkg;
    raise exception 'UPDATE direto alterou condições congeladas';
  exception when sqlstate '23514' then null; end;
  if (public.commercial_get_package_terms(v_pkg)->'terms'->>'cancellationNoticeDays')::int<>30 then
    raise exception 'condições congeladas foram alteradas';
  end if;
end
$c$;

-- devolvida para ajustes (rascunho): volta a permitir edição, sem documento emitido
set local session_replication_role = replica;
update public.commercial_contract_packages set status='draft' where commercial_sale_id='bb000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

do $c$
declare
  v_pkg uuid;
  v_terms jsonb := '{"lateFeePercent":0,"monthlyInterestPercent":0,"suspensionGraceDays":10,"cancellationNoticeDays":30,"materialLeadHours":48,
    "jurisdiction":"Santa Rosa do Sul – SC","autoRenewal":false,"unavailabilityCompensation":"compensação proporcional","partialCancellationRule":"recalcular conforme acordado"}'::jsonb;
begin
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id='bb000000-0000-4000-8000-0000000000a1';
  perform set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000001',true);
  perform public.commercial_save_package_terms(v_pkg,v_terms || '{"cancellationNoticeDays":45}',false);
  if (public.commercial_get_package_terms(v_pkg)->'terms'->>'cancellationNoticeDays')::int<>45 then raise exception 'edição em rascunho deveria funcionar'; end if;
  if public.commercial_get_package_terms(v_pkg)->>'confirmedAt' is not null then raise exception 'editar deve exigir nova confirmação'; end if;
end
$c$;

-- formalização dispensada: não grava condições (dispensa preservada)
set local session_replication_role = replica;
update public.commercial_contract_packages set formalization='waived', waived_by='bb000000-0000-4000-8000-000000000001', waived_at=now(),
  waiver_reason='Contrato dispensado em teste de integração automatizado.' where commercial_sale_id='bb000000-0000-4000-8000-0000000000a1';
set local session_replication_role = origin;

do $c$
declare
  v_pkg uuid; v_n integer;
  v_terms jsonb := '{"lateFeePercent":0,"monthlyInterestPercent":0,"suspensionGraceDays":10,"cancellationNoticeDays":30,"materialLeadHours":48,
    "jurisdiction":"Santa Rosa do Sul – SC","autoRenewal":false,"unavailabilityCompensation":"compensação proporcional","partialCancellationRule":"recalcular conforme acordado"}'::jsonb;
begin
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id='bb000000-0000-4000-8000-0000000000a1';
  perform set_config('request.jwt.claim.sub','bb000000-0000-4000-8000-000000000001',true);
  begin
    perform public.commercial_save_package_terms(v_pkg,v_terms,true);
    raise exception 'gravou condições com formalização dispensada';
  exception when sqlstate '23514' then null; end;
  -- modelos: nada ativo nem aprovado depois das migrations (somente minutas)
  if exists (select 1 from public.contract_templates where active or legal_approved_at is not null) then
    raise exception 'modelo ativo ou com aprovação jurídica fictícia';
  end if;
  select count(*) into v_n from public.contract_templates;
  -- Versões novas são aditivas (ex.: v3 da migration 20261202100000): nunca menos que as 13 originais.
  if v_n<13 then raise exception 'esperados ao menos 13 modelos (6 v1 + 6 v2 + genérico)'; end if;
end
$c$;

rollback;
select 'OK commercial-contract-terms-assertions' as result;
