\set ON_ERROR_STOP off
insert into public.clients values ('00000000-0000-0000-0000-0000000000c1'),('00000000-0000-0000-0000-0000000000c2');
insert into public.client_digital_export_permissions values ('00000000-0000-0000-0000-0000000000c1',true),('00000000-0000-0000-0000-0000000000c2',true);
-- SP: permuta, sem cobrança, 1 serviço LED
insert into public.commercial_sales values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c1','approved','trade',0,1,'[{"serviceChannel":"led_panel"}]');
insert into public.commercial_contract_packages values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000c1');
insert into public.commercial_contract_services values ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','led_panel',current_date-5,current_date+300);
-- Controle: venda monetária parcelada em atraso
insert into public.commercial_sales values ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000c2','approved','cash',500,1,'[{"serviceChannel":"led_panel"}]');
insert into public.commercial_contract_packages values ('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000c2');
insert into public.commercial_contract_services values ('00000000-0000-0000-0000-0000000000d2','00000000-0000-0000-0000-0000000000b2','led_panel',current_date-60,current_date+300);
insert into public.receivables(commercial_sale_id,client_id,status,installment_number,original_amount,due_date,balance) values ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000c2','open',1,500,current_date-20,500);
select 'permuta_assess' as caso, public.altnix_assess_service_finance('00000000-0000-0000-0000-0000000000d1',3) as resultado;
select 'controle_monetario_atraso' as caso, public.altnix_assess_service_finance('00000000-0000-0000-0000-0000000000d2',3) as resultado;
-- vínculo da SP e decisão manual do proprietário
insert into altnix_operational.service_binding(service_id,package_id,client_id,advertiser_id,campaign_id,approved_by,enabled)
 values ('00000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000c1',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),true);
select 'autorizacao_manual' as caso, public.altnix_queue_service_authorization('00000000-0000-0000-0000-0000000000d1',gen_random_uuid(),gen_random_uuid(),'authorized',null,'Permuta SP Material de Construção: cessão do espaço') ->> 'status' as status;
select 'configurar_financeiro_permuta' as caso, public.altnix_configure_service_finance('00000000-0000-0000-0000-0000000000d1',gen_random_uuid(),3) as aceitou;
select 'aplicar_financeiro_permuta' as caso, public.altnix_apply_service_finance('00000000-0000-0000-0000-0000000000d1') as resultado;
select 'rotina_diaria' as caso, public.altnix_run_daily_service_finance(25) as resultado;
select 'outbox' as caso, count(*) total, count(*) filter (where decision_origin='finance') por_financeiro from altnix_operational.service_outbox;
select 'titulos_criados' as caso, count(*) from public.receivables where commercial_sale_id='00000000-0000-0000-0000-0000000000a1';
