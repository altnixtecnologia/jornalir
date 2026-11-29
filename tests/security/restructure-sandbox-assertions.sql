-- Cenário simulado: reestruturação de cobranças (consolidar / dividir) com conservação por serviço e idempotência.
-- Executar SOMENTE em banco de TESTES com as migrations aplicadas (nunca em produção):
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f tests/security/restructure-sandbox-assertions.sql
-- Transação revertida (ROLLBACK). Não chama o Asaas.
begin;
do $$
declare
  v_client uuid; v_sale uuid; v_pkg uuid; v_a uuid; v_b uuid; p1 uuid; p2 uuid; p3 uuid; v_actor uuid := gen_random_uuid();
  v_op uuid := gen_random_uuid(); r jsonb; r2 jsonb; v_cons uuid; n1 int; n2 int; v_due date := current_date + 30; tg jsonb; ok boolean;
begin
  insert into public.clients (kind, full_name) values ('individual', 'Cliente reestruturação sandbox 2') returning id into v_client;
  insert into public.client_digital_export_permissions (client_id, enabled) values (v_client, true);
  insert into public.commercial_sales (client_id, channel, description, start_date, amount, items_snapshot, status, commercial_condition)
    values (v_client, 'tv', 'Compra 2 serviços', current_date, 1000, '[{"totalAmount":"600.00","serviceChannel":"led_panel"},{"totalAmount":"400.00","serviceChannel":"led_panel"}]'::jsonb, 'approved', 'installments') returning id into v_sale;
  select id into v_pkg from public.commercial_contract_packages where commercial_sale_id = v_sale;
  select id into v_a from public.commercial_contract_services where package_id = v_pkg and item_ordinal = 0;
  select id into v_b from public.commercial_contract_services where package_id = v_pkg and item_ordinal = 1;
  insert into public.receivables (client_id, description, source_type, original_amount, due_date, commercial_sale_id, installment_number) values (v_client, 'P1', 'advertising', 350, current_date + 10, v_sale, 1) returning id into p1;
  insert into public.receivables (client_id, description, source_type, original_amount, due_date, commercial_sale_id, installment_number) values (v_client, 'P2', 'advertising', 350, current_date + 20, v_sale, 2) returning id into p2;
  insert into public.receivables (client_id, description, source_type, original_amount, due_date, commercial_sale_id, installment_number) values (v_client, 'P3', 'advertising', 300, current_date + 50, v_sale, 3) returning id into p3;
  perform public.altnix_allocate_sale_receivables(v_sale);
  tg := jsonb_build_array(jsonb_build_object('dueDate', v_due, 'description', 'Parcelas 1 e 2 consolidadas',
        'allocations', jsonb_build_array(jsonb_build_object('serviceId', v_a, 'cents', 42000), jsonb_build_object('serviceId', v_b, 'cents', 28000))));

  -- consolidar
  r := public.restructure_receivables(v_op, 'consolidate', array[p1, p2], tg, 'Consolidação solicitada pelo cliente', v_actor);
  if (r ->> 'replayed')::boolean then raise exception 'primeira execução não pode ser replay'; end if;
  v_cons := (r -> 'targetIds' ->> 0)::uuid;
  if (select count(*) from public.receivables where id in (p1, p2) and status = 'cancelled') <> 2 then raise exception 'origens deveriam ficar canceladas'; end if;
  if (select original_amount from public.receivables where id = v_cons) <> 700 then raise exception 'destino deveria ter R$ 700'; end if;

  -- replay idempotente (ordem das origens invertida) não duplica
  select count(*) into n1 from public.receivables where client_id = v_client;
  r2 := public.restructure_receivables(v_op, 'consolidate', array[p2, p1], tg, 'Consolidação solicitada pelo cliente', v_actor);
  select count(*) into n2 from public.receivables where client_id = v_client;
  if not (r2 ->> 'replayed')::boolean or n1 <> n2 or (r2 -> 'targetIds' ->> 0)::uuid <> v_cons then raise exception 'replay não idempotente'; end if;

  -- mesmo identificador com outras origens: recusado
  ok := false;
  begin perform public.restructure_receivables(v_op, 'consolidate', array[p1, p3], tg, 'Consolidação solicitada pelo cliente', v_actor);
  exception when sqlstate '23505' then ok := true; end;
  if not ok then raise exception 'operação reutilizada com outros dados deveria ser recusada'; end if;

  -- origem já substituída: recusada
  ok := false;
  begin perform public.restructure_receivables(gen_random_uuid(), 'consolidate', array[p1, p2], tg, 'Tentativa de reestruturar de novo', v_actor);
  exception when sqlstate '22023' then ok := true; end;
  if not ok then raise exception 'origem já substituída deveria ser recusada'; end if;

  -- dividir o consolidado: composição que NÃO conserva o valor por serviço é recusada
  ok := false;
  begin perform public.restructure_receivables(gen_random_uuid(), 'split', array[v_cons], jsonb_build_array(jsonb_build_object('dueDate', v_due, 'description', 'Parcela única',
          'allocations', jsonb_build_array(jsonb_build_object('serviceId', v_a, 'cents', 42000), jsonb_build_object('serviceId', v_b, 'cents', 27000)))), 'Divisão que perde centavos', v_actor);
  exception when sqlstate '22023' then ok := true; end;
  if not ok then raise exception 'divisão sem conservação deveria ser recusada'; end if;

  -- vencimento no passado recusado
  ok := false;
  begin perform public.restructure_receivables(gen_random_uuid(), 'split', array[v_cons], jsonb_build_array(jsonb_build_object('dueDate', ((statement_timestamp() at time zone 'America/Sao_Paulo')::date - 1), 'description', 'Parcela vencida',
          'allocations', jsonb_build_array(jsonb_build_object('serviceId', v_a, 'cents', 42000), jsonb_build_object('serviceId', v_b, 'cents', 28000)))), 'Vencimento no passado', v_actor);
  exception when sqlstate '22023' then ok := true; end;
  if not ok then raise exception 'vencimento no passado deveria ser recusado'; end if;

  -- dividir corretamente em 2 destinos (A 420,00 e B 280,00)
  r := public.restructure_receivables(gen_random_uuid(), 'split', array[v_cons], jsonb_build_array(
        jsonb_build_object('dueDate', v_due, 'description', 'Serviço A', 'allocations', jsonb_build_array(jsonb_build_object('serviceId', v_a, 'cents', 42000))),
        jsonb_build_object('dueDate', v_due + 5, 'description', 'Serviço B', 'allocations', jsonb_build_array(jsonb_build_object('serviceId', v_b, 'cents', 28000)))),
        'Divisão por serviço a pedido do cliente', v_actor);
  if jsonb_array_length(r -> 'targetIds') <> 2 or (select status from public.receivables where id = v_cons) <> 'cancelled' then raise exception 'divisão deveria gerar 2 destinos e cancelar a origem'; end if;
  if (select coalesce(sum(original_amount), 0) from public.receivables where id in (select jsonb_array_elements_text(r -> 'targetIds')::uuid)) <> 700 then raise exception 'total dos destinos deve continuar R$ 700'; end if;

  -- origem com cobrança externa pendente é recusada
  insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, provider_charge_id) values (p3, v_client, 'asaas', 300, 'pix', 'pay_sandbox_restruct_1');
  ok := false;
  begin perform public.restructure_receivables(gen_random_uuid(), 'split', array[p3], jsonb_build_array(jsonb_build_object('dueDate', v_due, 'description', 'P3 dividida',
          'allocations', jsonb_build_array(jsonb_build_object('serviceId', v_a, 'cents', 18000), jsonb_build_object('serviceId', v_b, 'cents', 12000)))), 'Origem com cobrança pendente', v_actor);
  exception when sqlstate '22023' then ok := true; end;
  if not ok then raise exception 'origem com cobrança pendente deveria ser recusada'; end if;
  update public.payment_charges set status = 'cancelled' where receivable_id = p3;

  -- título classificado como teste não é elegível
  update public.receivables set report_excluded_at = now(), report_excluded_by = v_actor, report_excluded_reason = 'registro de teste do cenário' where id = p3;
  ok := false;
  begin perform public.restructure_receivables(gen_random_uuid(), 'split', array[p3], jsonb_build_array(jsonb_build_object('dueDate', v_due, 'description', 'P3 dividida',
          'allocations', jsonb_build_array(jsonb_build_object('serviceId', v_a, 'cents', 18000), jsonb_build_object('serviceId', v_b, 'cents', 12000)))), 'Título de teste', v_actor);
  exception when sqlstate '22023' then ok := true; end;
  if not ok then raise exception 'título de teste deveria ser recusado'; end if;
end $$;
select 'OK: reestruturação consolidar/dividir, conservação por serviço, idempotência e recusas' as resultado;
rollback;
