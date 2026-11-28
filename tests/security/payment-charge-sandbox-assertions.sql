-- Cenários simulados de cobrança (Pix/cartão/parcelas) contra um banco de TESTES com as migrations aplicadas.
-- Executar SOMENTE em Supabase local ou projeto de homologação, nunca em produção:
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f tests/security/payment-charge-sandbox-assertions.sql
-- Tudo roda numa transação revertida (ROLLBACK): não deixa registros. Cobre confirm_payment_charge
-- (idempotência, excedente em crédito, baixa parcial, cartão parcelado), constraints de método/parcelas
-- e a exclusão de relatório de títulos de teste.
begin;

create temp table t_ctx (k text primary key, v uuid) on commit drop;
do $$
declare
  v_client uuid; v_rec uuid; v_ch uuid; r record; v_n int;
begin
  insert into public.clients (kind, full_name) values ('individual', 'Cliente cenário sandbox') returning id into v_client;
  insert into t_ctx values ('client', v_client);

  -- 1) Pix integral + idempotência (reentrega do webhook)
  insert into public.receivables (client_id, description, source_type, original_amount, due_date) values (v_client, 'Pix integral', 'advertising', 100, current_date) returning id into v_rec;
  insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, provider_charge_id) values (v_rec, v_client, 'asaas', 100, 'pix', 'pay_sandbox_pix_1') returning id into v_ch;
  select * into r from public.confirm_payment_charge(v_ch, current_date, null);
  if r.already_confirmed or r.receivable_status <> 'paid' or r.receivable_balance <> 0 or r.overpayment_amount <> 0 or r.receipt_id is null then raise exception 'pix integral: %', row_to_json(r); end if;
  select count(*) into v_n from public.receivable_receipts where receivable_id = v_rec;
  if v_n <> 1 then raise exception 'pix integral: esperava 1 recibo, houve %', v_n; end if;
  select * into r from public.confirm_payment_charge(v_ch, current_date, null);
  if not r.already_confirmed then raise exception 'reentrega deveria ser idempotente'; end if;
  select count(*) into v_n from public.receivable_receipts where receivable_id = v_rec;
  if v_n <> 1 then raise exception 'reentrega duplicou recibo (%)', v_n; end if;

  -- 2) Cartão parcelado com excedente: recibo limitado ao saldo, resto vira crédito único
  insert into public.receivables (client_id, description, source_type, original_amount, due_date) values (v_client, 'Cartão 3x', 'advertising', 250, current_date) returning id into v_rec;
  insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, installment_count, invoice_url, provider_charge_id) values (v_rec, v_client, 'asaas', 300, 'credit_card', 3, 'https://sandbox.asaas.com/i/teste', 'pay_sandbox_card_1') returning id into v_ch;
  select * into r from public.confirm_payment_charge(v_ch, current_date, null);
  if r.receivable_status <> 'paid' or r.overpayment_amount <> 50 or r.credit_id is null then raise exception 'cartão: %', row_to_json(r); end if;
  select count(*) into v_n from public.receivable_receipts where receivable_id = v_rec and payment_method = 'credit_card' and amount = 250;
  if v_n <> 1 then raise exception 'cartão: recibo de 250 em credit_card ausente'; end if;
  perform * from public.confirm_payment_charge(v_ch, current_date, null);
  select count(*) into v_n from public.client_credits where origin_payment_charge_id = v_ch;
  if v_n <> 1 then raise exception 'cartão: reentrega duplicou crédito (%)', v_n; end if;

  -- 3) Baixa parcial
  insert into public.receivables (client_id, description, source_type, original_amount, due_date) values (v_client, 'Parcial', 'advertising', 200, current_date) returning id into v_rec;
  insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, provider_charge_id) values (v_rec, v_client, 'asaas', 80, 'pix', 'pay_sandbox_pix_2') returning id into v_ch;
  select * into r from public.confirm_payment_charge(v_ch, current_date, null);
  if r.receivable_status <> 'partially_paid' or r.receivable_balance <> 120 then raise exception 'parcial: %', row_to_json(r); end if;

  -- 4) Cobrança cancelada não pode ser confirmada
  insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, status, provider_charge_id) values (v_rec, v_client, 'asaas', 10, 'pix', 'cancelled', 'pay_sandbox_pix_3') returning id into v_ch;
  begin
    perform * from public.confirm_payment_charge(v_ch, current_date, null);
    raise exception 'cobrança cancelada foi confirmada';
  exception when others then
    if sqlerrm like 'cobrança cancelada foi confirmada' then raise; end if;
  end;

  -- 5) Constraints de método/parcelas
  begin insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, installment_count, invoice_url) values (v_rec, v_client, 'asaas', 10, 'credit_card', 22, 'https://x'); raise exception 'parcelas 22 aceitas';
  exception when check_violation then null; end;
  begin insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, installment_count) values (v_rec, v_client, 'asaas', 10, 'pix', 2); raise exception 'Pix com parcelas aceito';
  exception when check_violation then null; end;
  begin insert into public.payment_charges (receivable_id, client_id, provider, amount, payment_method, pix_copy_paste) values (v_rec, v_client, 'asaas', 10, 'credit_card', 'abc'); raise exception 'cartão com Pix aceito';
  exception when check_violation then null; end;

  -- 6) Exclusão de relatório exige data, autor e motivo juntos
  begin update public.receivables set report_excluded_at = now() where id = v_rec; raise exception 'exclusão incompleta aceita';
  exception when check_violation then null; end;
end $$;

select 'OK: cenários de cobrança Pix/cartão/parcelas, idempotência, parcial, cancelada e constraints' as resultado;
rollback;
