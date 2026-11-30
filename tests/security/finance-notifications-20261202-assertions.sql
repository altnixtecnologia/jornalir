-- Decisões de 30/11/2026 (migration 20261202110000). Executar SOMENTE em banco de TESTES descartável com todas as migrations:
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f tests/security/finance-notifications-20261202-assertions.sql
-- Transação revertida (ROLLBACK). Nada é enviado: só candidatos, filas e registros internos.
begin;
do $setup$
declare
  u uuid := gen_random_uuid(); v_today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
  c_led uuid; c_web uuid; c_sub_old uuid; c_sub uuid; c_partial uuid;
  s_led uuid; s_web uuid; p_led uuid; v_sale uuid; v_sale2 uuid; r uuid;
begin
  insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at,raw_user_meta_data)
  values(u,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','fin-qa-'||u::text||'@example.invalid',now(),'{"name":"Financeiro QA"}'::jsonb);
  update public.profiles set role='admin',active=true where id=u;
  insert into public.staff_memberships(profile_id) values(u);

  -- Painel LED com suspensão automática (modo herdar) e débito vencido há 3 dias.
  insert into public.clients(kind,full_name,whatsapp) values('individual','Cliente LED QA','(48) 99111-2222') returning id into c_led;
  insert into public.client_digital_export_permissions(client_id,enabled) values(c_led,true);
  insert into public.commercial_sales(client_id,channel,description,start_date,amount,items_snapshot,status,commercial_condition)
    values(c_led,'tv','Painel LED QA',v_today-60,300,'[{"totalAmount":"300.00","serviceChannel":"led_panel"}]'::jsonb,'approved','cash') returning id into v_sale;
  select id into p_led from public.commercial_contract_packages where commercial_sale_id=v_sale;
  select id into s_led from public.commercial_contract_services where package_id=p_led and item_ordinal=0;
  update public.commercial_contract_services set service_channel='led_panel',starts_on=v_today-60 where id=s_led;
  insert into public.receivables(client_id,description,source_type,original_amount,issue_date,due_date,commercial_sale_id,installment_number)
    values(c_led,'Painel LED dez/26','advertising',300,v_today-30,v_today-3,v_sale,1) returning id into r;
  perform set_config('qa.r_led',r::text,true);
  perform public.altnix_allocate_sale_receivables(v_sale);
  insert into altnix_operational.finance_policy(singleton,default_grace_days,approved_by,approved_at) values(true,3,u,now())
    on conflict (singleton) do update set default_grace_days=3,approved_by=u,approved_at=now();
  insert into altnix_operational.service_binding(service_id,package_id,client_id,advertiser_id,campaign_id,approved_by,enabled,
    financial_inherit_default,financial_approved_by,financial_approved_at)
    values(s_led,p_led,c_led,gen_random_uuid(),gen_random_uuid(),u,true,true,u,now());

  -- Publicidade SEM suspensão automática (sem vínculo operacional): segue o atraso genérico da v1.
  insert into public.clients(kind,full_name,whatsapp) values('individual','Cliente Site QA','48991113333') returning id into c_web;
  insert into public.client_digital_export_permissions(client_id,enabled) values(c_web,true);
  insert into public.commercial_sales(client_id,channel,description,start_date,amount,items_snapshot,status,commercial_condition)
    values(c_web,'tv','Site QA',v_today-60,100,'[{"totalAmount":"100.00","serviceChannel":"website"}]'::jsonb,'approved','cash') returning id into v_sale2;
  insert into public.receivables(client_id,description,source_type,original_amount,issue_date,due_date,commercial_sale_id,installment_number)
    values(c_web,'Site dez/26','advertising',100,v_today-30,v_today-1,v_sale2,1) returning id into r;
  perform set_config('qa.r_web',r::text,true);

  -- Assinaturas: cliente já inadimplente (título antigo em aberto) e cliente com primeiro atraso.
  insert into public.clients(kind,full_name,whatsapp) values('individual','Assinante antigo QA','48991114444') returning id into c_sub_old;
  insert into public.receivables(client_id,description,source_type,original_amount,issue_date,due_date)
    values(c_sub_old,'Assinatura out/26','subscription',60,v_today-70,v_today-40);
  insert into public.receivables(client_id,description,source_type,original_amount,issue_date,due_date)
    values(c_sub_old,'Assinatura nov/26','subscription',60,v_today-30,v_today-1) returning id into r;
  perform set_config('qa.r_sub_same_occurrence',r::text,true);
  insert into public.clients(kind,full_name,whatsapp) values('individual','Assinante QA','48991115555') returning id into c_sub;
  insert into public.receivables(client_id,description,source_type,original_amount,issue_date,due_date)
    values(c_sub,'Assinatura nov/26','subscription',60,v_today-30,v_today-1) returning id into r;
  perform set_config('qa.r_sub_first',r::text,true);
  insert into public.receivables(client_id,description,source_type,original_amount,issue_date,due_date)
    values(c_sub,'Assinatura dez/26','subscription',60,v_today,v_today+2) returning id into r;
  perform set_config('qa.r_sub_due_soon',r::text,true);

  -- Assinatura com recebimentos parciais (R$ 150: R$ 50 dinheiro + R$ 30 Pix direto => saldo R$ 70).
  insert into public.clients(kind,full_name,whatsapp) values('individual','Assinante parcial QA','48991116666') returning id into c_partial;
  insert into public.receivables(client_id,description,source_type,original_amount,issue_date,due_date)
    values(c_partial,'Assinatura semestral','subscription',150,v_today-40,v_today-20) returning id into r;
  perform set_config('qa.r_partial',r::text,true);
  perform set_config('qa.actor',u::text,true);
  perform set_config('qa.s_led',s_led::text,true);
  perform set_config('qa.p_led',p_led::text,true);
end;
$setup$;

-- Recebimentos parciais pela RPC REAL de baixa manual (operador autenticado), com forma, data e responsável.
set local role authenticated;
do $receipts$
declare u uuid := current_setting('qa.actor')::uuid; r uuid := current_setting('qa.r_partial')::uuid;
        v_today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  perform * from public.record_manual_receivable_payment(gen_random_uuid(),r,50,v_today-18,'cash','Dinheiro no balcão',null,u,'receipt',null,null);
  perform * from public.record_manual_receivable_payment(gen_random_uuid(),r,30,v_today-16,'pix','Pix direto na chave da empresa (conferido)',null,u,'receipt',null,null);
end;
$receipts$;
reset role;

do $test$
declare
  v_today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
  s_led uuid := current_setting('qa.s_led')::uuid; p_led uuid := current_setting('qa.p_led')::uuid;
  r_led uuid := current_setting('qa.r_led')::uuid; r_web uuid := current_setting('qa.r_web')::uuid;
  r_same uuid := current_setting('qa.r_sub_same_occurrence')::uuid; r_first uuid := current_setting('qa.r_sub_first')::uuid;
  r_soon uuid := current_setting('qa.r_sub_due_soon')::uuid; r_partial uuid := current_setting('qa.r_partial')::uuid;
  u uuid := current_setting('qa.actor')::uuid;
  n int; j jsonb; rec record;
begin
  -- 1) Tolerância padrão das condições: 3 dias (linha nunca alterada por administrador) e default da coluna.
  if (select suspension_grace_days from public.commercial_contract_default_terms where singleton) <> 3 then
    raise exception 'tolerância padrão deveria ser 3'; end if;
  if (select column_default from information_schema.columns where table_schema='public' and table_name='commercial_contract_default_terms'
      and column_name='suspension_grace_days') <> '3' then raise exception 'default da coluna deveria ser 3'; end if;

  -- 2) Tolerância efetiva: padrão operacional (3) e, com condições acordadas finalizadas, o valor acordado (5).
  if public.altnix_effective_grace(s_led) <> 3 then raise exception 'efetiva deveria ser 3: %', public.altnix_effective_grace(s_led); end if;
  insert into public.commercial_contract_package_terms(package_id,terms,confirmed_by,confirmed_at) values(p_led,'{"suspensionGraceDays":5}'::jsonb,u,now());
  if public.altnix_effective_grace(s_led) <> 5 then raise exception 'acordada deveria prevalecer: %', public.altnix_effective_grace(s_led); end if;
  update public.commercial_contract_package_terms set confirmed_at=null, confirmed_by=null where package_id=p_led;
  if public.altnix_effective_grace(s_led) <> 3 then raise exception 'rascunho não finalizado não vale'; end if;
  delete from public.commercial_contract_package_terms where package_id=p_led;
  -- sem padrão operacional configurado, herdar não liga nada (nenhuma ativação implícita)
  update altnix_operational.finance_policy set default_grace_days=null, approved_by=null, approved_at=null where singleton;
  if public.altnix_effective_grace(s_led) is not null then raise exception 'sem padrão operacional deveria ficar desligado'; end if;
  update altnix_operational.finance_policy set default_grace_days=3, approved_by=u, approved_at=now() where singleton;

  -- 3) Fronteira: vencimento há 3 dias com tolerância 3 => ainda tolerância (dia 13); um dia a mais => suspensão (dia 14).
  if public.altnix_assess_service_finance(s_led,3)->>'state' <> 'grace' then raise exception 'dia 13 deveria ser tolerância: %', public.altnix_assess_service_finance(s_led,3); end if;
  if public.altnix_assess_service_finance(s_led,2)->>'state' <> 'suspended' then raise exception 'dia 14 deveria suspender: %', public.altnix_assess_service_finance(s_led,2); end if;

  -- 4) Candidatos v2 (offsets genéricos 1 e 3; assinaturas incluídas; 1º atraso de assinatura a partir de 1 dia).
  create temporary table qa_c on commit drop as
    select * from public.customer_notification_finance_candidates_v2(v_today-90, v_today, 2, '{1,3}'::integer[], true, 1, 500);
  select * into rec from qa_c where entity_id=r_led and event_type='suspension_notice';
  if not found then raise exception 'aviso da véspera ausente: %', (select json_agg(qa_c) from qa_c); end if;
  if rec.event_date <> v_today+1 or rec.occurrence <> 'suspension_notice:'||(v_today-3)::text or rec.whatsapp is null then
    raise exception 'aviso da véspera incorreto: %', row_to_json(rec); end if;
  if exists(select 1 from qa_c where entity_id=r_led and event_type='overdue') then raise exception 'LED não pode receber atraso genérico repetido'; end if;
  if not exists(select 1 from qa_c where entity_id=r_web and event_type='overdue' and occurrence='overdue:1') then raise exception 'publicidade sem suspensão automática mantém o atraso genérico'; end if;
  if not exists(select 1 from qa_c where entity_id=r_first and event_type='overdue' and occurrence='overdue:first') then raise exception '1º atraso da assinatura ausente'; end if;
  if exists(select 1 from qa_c where entity_id=r_same) then raise exception 'mesma ocorrência de inadimplência não pode gerar novo aviso'; end if;
  if not exists(select 1 from qa_c where entity_id=r_soon and event_type='due_soon' and occurrence='due_soon:2') then raise exception 'lembrete de assinatura 2 dias antes ausente'; end if;
  -- assinaturas desligadas => nenhum candidato de assinatura
  if exists(select 1 from public.customer_notification_finance_candidates_v2(v_today-90, v_today, 2, '{1,3}'::integer[], false, 1, 500) x
             where x.entity_id in (r_first, r_soon, r_same)) then raise exception 'assinaturas desligadas não podem gerar candidatos'; end if;

  -- 5) Idempotência: o mesmo aviso nunca volta depois de enfileirado; o evento novo é aceito pela tabela.
  n := public.customer_notification_enqueue((select jsonb_agg(jsonb_build_object('event_type',event_type,'entity_type',entity_type,'entity_id',entity_id,
    'occurrence',occurrence,'client_id',client_id,'origin','automatic','template_name','qa','to_phone','5548991112222','params','[]'::jsonb,'status','pending'))
    from qa_c where (entity_id=r_led and event_type='suspension_notice') or (entity_id=r_first and event_type='overdue')));
  if n <> 2 then raise exception 'esperava enfileirar 2, enfileirou %', n; end if;
  if exists(select 1 from public.customer_notification_finance_candidates_v2(v_today-90, v_today, 2, '{1,3}'::integer[], true, 1, 500) x
             where (x.entity_id=r_led and x.event_type='suspension_notice') or (x.entity_id=r_first and x.event_type='overdue')) then
    raise exception 'aviso já enfileirado voltou como candidato'; end if;

  -- 6) Débito já suspenso: não há aviso da véspera.
  delete from public.customer_notification_dispatches where entity_id=r_led;
  insert into altnix_operational.service_outbox(event_id,service_id,revision,payload,decision_actor,decision_origin,decision_reason)
    values(gen_random_uuid(),s_led,1,'{"status":"suspended"}'::jsonb,u,'finance','qa');
  if exists(select 1 from public.customer_notification_finance_candidates_v2(v_today-90, v_today, 2, '{1,3}'::integer[], true, 1, 500) x
             where x.entity_id=r_led and x.event_type='suspension_notice') then raise exception 'serviço suspenso não recebe aviso da véspera'; end if;

  -- 7) Recebimento parcial: histórico individual, forma, data, responsável, original, recebido e saldo.
  select original_amount, total_received, balance, status into rec from public.receivables_with_balance where id=r_partial;
  if rec.original_amount <> 150 or rec.total_received <> 80 or rec.balance <> 70 or rec.status <> 'partially_paid' then
    raise exception 'recebimento parcial incorreto: %', row_to_json(rec); end if;
  if (select count(*) from public.receivable_receipts where receivable_id=r_partial and reversed_at is null and received_by=u and recorded_by=u
      and payment_method in ('cash','pix')) <> 2 then raise exception 'histórico de recebimentos incompleto'; end if;

  -- 8) Lembrete interno: 16 dias após o último recebimento => 1 lembrete + 1 aviso agrupado no sininho; repetir no dia não duplica.
  create temporary table qa_p on commit drop as select * from public.finance_partial_balance_reminders_claim(v_today, 15, 100);
  if (select count(*) from qa_p where receivable_id=r_partial) <> 1 then raise exception 'lembrete parcial ausente: %', (select json_agg(qa_p) from qa_p); end if;
  if (select balance from qa_p where receivable_id=r_partial) <> 70 or (select received_total from qa_p where receivable_id=r_partial) <> 80 then
    raise exception 'valores do lembrete incorretos'; end if;
  if not exists(select 1 from public.admin_notifications where kind='partial_balance' and message like '%Assinante parcial QA%saldo R$ 70,00%') then
    raise exception 'aviso agrupado no sininho ausente: %', (select json_agg(a) from public.admin_notifications a where kind='partial_balance'); end if;
  if exists(select 1 from public.finance_partial_balance_reminders_claim(v_today, 15, 100) x where x.receivable_id=r_partial) then
    raise exception 'lembrete repetido no mesmo ciclo'; end if;
  -- 15 dias depois: novo ciclo
  if not exists(select 1 from public.finance_partial_balance_reminders_claim(v_today+15, 15, 100) x where x.receivable_id=r_partial and x.cycle=2) then
    raise exception 'segundo ciclo de 15 dias ausente'; end if;
end;
$test$;

-- 9) Novo recebimento parcial reinicia a contagem; quitação encerra os lembretes.
set local role authenticated;
do $receipts2$
declare u uuid := current_setting('qa.actor')::uuid; r uuid := current_setting('qa.r_partial')::uuid;
        v_today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  perform * from public.record_manual_receivable_payment(gen_random_uuid(),r,20,v_today,'cash',null,null,u,'receipt',null,null);
end;
$receipts2$;
reset role;
do $test2$
declare v_today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date; r uuid := current_setting('qa.r_partial')::uuid;
begin
  if exists(select 1 from public.finance_partial_balance_reminders_claim(v_today+14, 15, 100) x where x.receivable_id=r) then
    raise exception 'novo recebimento deveria reiniciar a contagem de 15 dias'; end if;
  if not exists(select 1 from public.finance_partial_balance_reminders_claim(v_today+15, 15, 100) x where x.receivable_id=r and x.cycle=1) then
    raise exception '15 dias após o novo recebimento deveria lembrar'; end if;
end;
$test2$;
set local role authenticated;
do $pay$
declare u uuid := current_setting('qa.actor')::uuid; r uuid := current_setting('qa.r_partial')::uuid;
        v_today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
  perform * from public.record_manual_receivable_payment(gen_random_uuid(),r,50,v_today,'pix',null,null,u,'receipt',null,null);
end;
$pay$;
reset role;
do $test3$
declare v_today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date; r uuid := current_setting('qa.r_partial')::uuid;
begin
  if (select status from public.receivables where id=r) <> 'paid' then raise exception 'título deveria estar quitado'; end if;
  if exists(select 1 from public.finance_partial_balance_reminders_claim(v_today+60, 15, 100) x where x.receivable_id=r) then
    raise exception 'título quitado não pode gerar lembrete'; end if;
  -- grants: a reserva e os candidatos só para o servidor
  if has_function_privilege('authenticated','public.finance_partial_balance_reminders_claim(date,integer,integer)','EXECUTE')
     or has_function_privilege('anon','public.customer_notification_finance_candidates_v2(date,date,integer,integer[],boolean,integer,integer)','EXECUTE')
     or has_function_privilege('authenticated','public.customer_notification_finance_candidates_v2(date,date,integer,integer[],boolean,integer,integer)','EXECUTE') then
    raise exception 'funções de servidor expostas a usuários'; end if;
end;
$test3$;
select 'OK: tolerância 3/acordada, véspera da suspensão, assinatura 1º aviso por ocorrência, recebimentos parciais e lembretes de 15 dias' as resultado;
rollback;
