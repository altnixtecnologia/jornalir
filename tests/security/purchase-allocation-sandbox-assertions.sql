-- Cenário simulado: compra com 2 serviços, 3 parcelas, alocação proporcional por serviço, avaliação financeira por serviço.
-- Executar SOMENTE em banco de TESTES com as migrations aplicadas (nunca em produção):
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f tests/security/purchase-allocation-sandbox-assertions.sql
-- Transação revertida (ROLLBACK).
begin;
do $$
declare
  v_client uuid; v_ch uuid; v_sale uuid; v_pkg uuid; v_s1 uuid; v_s2 uuid; r1 uuid; n int; sum_c bigint; j jsonb;
begin
  insert into public.clients (kind, full_name) values ('individual', 'Cliente alocação sandbox') returning id into v_client;
  insert into public.client_digital_export_permissions (client_id, enabled) values (v_client, true);
  insert into public.commercial_sales (client_id, channel, description, start_date, amount, items_snapshot, status, commercial_condition)
    values (v_client, 'tv', 'Compra 2 serviços', current_date, 1000, '[{"totalAmount":"600.00","serviceChannel":"led_panel"},{"totalAmount":"400.00","serviceChannel":"led_panel"}]'::jsonb, 'approved', 'installments') returning id into v_sale;
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id = v_sale;
  raise notice 'pacote=% servicos_automaticos=%', v_pkg, (select count(*) from public.commercial_contract_services where package_id = v_pkg);
  select id into v_s1 from public.commercial_contract_services where package_id = v_pkg and item_ordinal = 0;
  select id into v_s2 from public.commercial_contract_services where package_id = v_pkg and item_ordinal = 1;
  if v_s1 is null or v_s2 is null then raise exception 'serviços da compra não foram gerados'; end if;

  insert into public.receivables (client_id, description, source_type, original_amount, issue_date, due_date, commercial_sale_id, installment_number) values (v_client, 'P1', 'advertising', 350, current_date - 40, current_date - 10, v_sale, 1) returning id into r1;
  insert into public.receivables (client_id, description, source_type, original_amount, due_date, commercial_sale_id, installment_number) values (v_client, 'P2', 'advertising', 350, current_date + 20, v_sale, 2);
  insert into public.receivables (client_id, description, source_type, original_amount, due_date, commercial_sale_id, installment_number) values (v_client, 'P3', 'advertising', 300, current_date + 50, v_sale, 3);

  n := public.altnix_allocate_sale_receivables(v_sale);
  if n <> 3 then raise exception 'esperava alocar 3 títulos, alocou %', n; end if;
  -- cada título: soma das alocações = valor do título, em centavos, 60%/40%
  for n in select 1 loop null; end loop;
  select coalesce(sum(allocated_cents), 0) into sum_c from public.receivable_service_allocations where receivable_id = r1;
  if sum_c <> 35000 then raise exception 'P1 soma % <> 35000', sum_c; end if;
  if (select allocated_cents from public.receivable_service_allocations where receivable_id = r1 and service_id = v_s1) <> 21000 then raise exception 'P1 serviço A deveria receber 21000'; end if;
  if (select count(*) from public.receivable_service_allocations) <> 6 then raise exception 'esperava 6 alocações (3 títulos x 2 serviços)'; end if;
  -- idempotente: novo cálculo não duplica
  if public.altnix_allocate_sale_receivables(v_sale) <> 0 then raise exception 'realocação deveria ser 0'; end if;
  if (select count(*) from public.receivable_service_allocations) <> 6 then raise exception 'realocação duplicou linhas'; end if;

  update public.commercial_contract_services set service_channel = 'led_panel', starts_on = current_date - 60 where package_id = v_pkg;
  -- P1 vencida há 10 dias, sem tolerância: ambos os serviços alocados nela ficam suspensos (sem ratear pagamento parcial)
  if (public.altnix_assess_service_finance(v_s1, 0) ->> 'state') <> 'suspended' or (public.altnix_assess_service_finance(v_s2, 0) ->> 'state') <> 'suspended' then
    raise exception 'serviços deveriam estar suspensos: % / %', public.altnix_assess_service_finance(v_s1, 0), public.altnix_assess_service_finance(v_s2, 0); end if;
  -- tolerância individual de 30 dias: dentro da carência
  if (public.altnix_assess_service_finance(v_s1, 30) ->> 'state') <> 'grace' then raise exception 'esperava grace: %', public.altnix_assess_service_finance(v_s1, 30); end if;
  -- parâmetro inválido nunca decide
  if public.altnix_assess_service_finance(v_s1, 31) is not null then raise exception 'tolerância 31 deveria ser rejeitada'; end if;
  -- pagamento integral de P1 (confirmação idempotente) restaura ambos
  insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, provider_charge_id) values (r1, v_client, 'asaas', 350, 'pix', 'pay_sandbox_alloc_1') returning id into v_ch;
  perform * from public.confirm_payment_charge(v_ch, current_date, null);
  if (public.altnix_assess_service_finance(v_s1, 0) ->> 'state') <> 'authorized' or (public.altnix_assess_service_finance(v_s2, 0) ->> 'state') <> 'authorized' then
    raise exception 'pagamento deveria restaurar: % / %', public.altnix_assess_service_finance(v_s1, 0), public.altnix_assess_service_finance(v_s2, 0); end if;
  -- título de teste (excluído de relatórios) não gera restrição
  update public.receivables set issue_date = current_date - 40, due_date = current_date - 5 where commercial_sale_id = v_sale and installment_number = 2;
  if (public.altnix_assess_service_finance(v_s1, 0) ->> 'state') <> 'suspended' then raise exception 'P2 vencida deveria suspender'; end if;
  update public.receivables set report_excluded_at = now(), report_excluded_by = v_client, report_excluded_reason = 'registro de teste do sandbox' where commercial_sale_id = v_sale and installment_number = 2;
  if (public.altnix_assess_service_finance(v_s1, 0) ->> 'state') <> 'authorized' then raise exception 'título de teste não pode restringir: %', public.altnix_assess_service_finance(v_s1, 0); end if;
  -- revogação da exportação suspende independentemente de pagamento
  update public.client_digital_export_permissions set enabled = false where client_id = v_client;
  if (public.altnix_assess_service_finance(v_s1, 0) ->> 'reason') <> 'export_revoked' then raise exception 'revogação deveria suspender'; end if;
end $$;
select 'OK: alocação proporcional idempotente, suspensão/restauração por serviço, tolerância, título de teste e revogação' as resultado;
rollback;
