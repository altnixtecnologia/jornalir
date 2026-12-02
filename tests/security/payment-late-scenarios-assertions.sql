-- Cenários de pagamento tardio, concorrente, excedente e reentrega (02/12/2026).
-- Executar SOMENTE em banco de TESTES (nunca em produção):
--   psql "$TEST_DB_URL" -v ON_ERROR_STOP=1 -f tests/security/payment-late-scenarios-assertions.sql
-- Executado em 02/12/2026 num Postgres descartável com as definições EXATAS de produção de
-- confirm_payment_charge, record_manual_receivable_payment e do gatilho guard_receivable_economic_update
-- (catálogo lido somente para consulta): 11/11 OK. Tudo roda em uma transação revertida.
begin;
-- Cenários de pagamento tardio/concorrente/excedente sobre as FUNÇÕES EXATAS de produção
-- (confirm_payment_charge e record_manual_receivable_payment), em Postgres descartável.
\set ON_ERROR_STOP 1
create or replace function pg_temp.mk(p_amount numeric, p_due date default current_date - 10) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); begin
  insert into public.receivables(id, internal_reference, client_id, description, source_type, original_amount, issue_date, due_date, status, subscription_id)
  values (v, 'T-'||left(v::text,8), '11111111-1111-1111-1111-111111111111', 'teste', 'subscription', p_amount, p_due - 30, p_due, 'open', '22222222-2222-2222-2222-222222222222');
  return v; end $$;
create or replace function pg_temp.charge(p_rec uuid, p_amount numeric, p_status text default 'pending') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); begin
  insert into public.payment_charges(id, receivable_id, client_id, provider, provider_charge_id, amount, status, payment_method)
  values (v, p_rec, '11111111-1111-1111-1111-111111111111', 'asaas', 'pay_'||left(v::text,8), p_amount, p_status, 'pix');
  return v; end $$;
create or replace function pg_temp.st(p_rec uuid) returns text language sql as $$
  select r.status||' saldo='||(r.original_amount - coalesce((select sum(amount) from public.receivable_receipts where receivable_id=r.id and reversed_at is null),0)
    - coalesce((select sum(amount) from public.receivable_adjustments where receivable_id=r.id and reversed_at is null),0))
    ||' recibos='||(select count(*) from public.receivable_receipts where receivable_id=r.id)
    ||' recebido='||coalesce((select sum(amount) from public.receivable_receipts where receivable_id=r.id),0)
    ||' creditos='||coalesce((select sum(original_amount) from public.client_credits where origin_receivable_id=r.id),0)
  from public.receivables r where r.id=p_rec $$;
create or replace function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FALHOU % => obtido [%], esperado [%]', p_label, p_got, p_want; end if;
raise notice 'OK  %: %', p_label, p_got; end $$;

do $$
declare r uuid; c1 uuid; c2 uuid; x record; failed boolean;
begin
  -- 1. Pagamento após o vencimento (cobrança ainda pendente): baixa normal, 1 recibo.
  r := pg_temp.mk(200, current_date - 15); c1 := pg_temp.charge(r, 200);
  perform public.confirm_payment_charge(c1, current_date, null);
  perform pg_temp.expect('1 pago após vencimento', pg_temp.st(r), 'paid saldo=0.00 recibos=1 recebido=200.00 creditos=0');

  -- 2. Pix expirado (o webhook PAYMENT_OVERDUE cancela a cobrança pendente) e depois pago:
  --    a RPC recusa; a rota envia para conciliação manual. Nada é baixado nem perdido.
  r := pg_temp.mk(200); c1 := pg_temp.charge(r, 200, 'cancelled');
  failed := false; begin perform public.confirm_payment_charge(c1, current_date, null); exception when others then failed := true; end;
  perform pg_temp.expect('2 Pix expirado e pago -> recusa (revisão manual)', failed::text||' '||pg_temp.st(r), 'true open saldo=200.00 recibos=0 recebido=0 creditos=0');

  -- 3. Pix antigo pago depois de gerado outro. Em produção o índice único (1 Pix pendente por título) obriga cancelar o
  --    antigo antes (cai no cenário 2). Teste DEFENSIVO sem esse índice (ambos pendentes, cliente paga os dois):
  --    o 1º quita, o 2º vira crédito integral; nenhum valor perdido, um único recibo por valor aplicado.
  r := pg_temp.mk(150); c1 := pg_temp.charge(r, 150); c2 := pg_temp.charge(r, 150);
  perform public.confirm_payment_charge(c1, current_date, null);
  perform public.confirm_payment_charge(c2, current_date, null);
  perform pg_temp.expect('3 Pix antigo + novo pagos', pg_temp.st(r), 'paid saldo=0.00 recibos=1 recebido=150.00 creditos=150.00');

  -- 4. Pagamento após baixa manual parcial (Pix de 150 gerado antes de 80 em dinheiro): aplica 70, excedente 80 em crédito.
  r := pg_temp.mk(150); c1 := pg_temp.charge(r, 150);
  perform public.record_manual_receivable_payment(gen_random_uuid(), r, 80, current_date, 'cash', null, null, null, 'receipt', null, null);
  perform pg_temp.expect('4a parcial manual', pg_temp.st(r), 'partially_paid saldo=70.00 recibos=1 recebido=80.00 creditos=0');
  perform public.confirm_payment_charge(c1, current_date, null);
  perform pg_temp.expect('4b Pix desatualizado pago depois', pg_temp.st(r), 'paid saldo=0.00 recibos=2 recebido=150.00 creditos=80.00');

  -- 5. Canais simultâneos em ordem inversa (Pix confirmado e depois dinheiro lançado): dinheiro vira crédito integral.
  r := pg_temp.mk(100); c1 := pg_temp.charge(r, 100);
  perform public.confirm_payment_charge(c1, current_date, null);
  select * into x from public.record_manual_receivable_payment(gen_random_uuid(), r, 100, current_date, 'cash', null, null, null, 'receipt', null, null);
  perform pg_temp.expect('5 Pix e dinheiro no mesmo título', pg_temp.st(r)||' aplicado='||x.applied_amount||' credito='||x.credit_amount, 'paid saldo=0.00 recibos=1 recebido=100.00 creditos=100.00 aplicado=0.00 credito=100.00');

  -- 6/7. Recebimento superior ao saldo: crédito com a MESMA origem (assinatura) do título.
  r := pg_temp.mk(200); c1 := pg_temp.charge(r, 250);
  select * into x from public.confirm_payment_charge(c1, current_date, null);
  perform pg_temp.expect('6 excedente', pg_temp.st(r)||' excedente='||x.overpayment_amount, 'paid saldo=0.00 recibos=1 recebido=200.00 creditos=50.00 excedente=50.00');
  perform pg_temp.expect('7 crédito com origem do título', (select source_type||' '||subscription_id||' '||(origin_payment_charge_id=c1) from public.client_credits where origin_payment_charge_id=c1), 'subscription 22222222-2222-2222-2222-222222222222 true');

  -- 8. Webhook repetido: idempotente (sem 2º recibo nem 2º crédito).
  select * into x from public.confirm_payment_charge(c1, current_date, null);
  perform pg_temp.expect('8 reentrega', x.already_confirmed::text||' '||pg_temp.st(r), 'true paid saldo=0.00 recibos=1 recebido=200.00 creditos=50.00');

  -- 9. Fora de ordem: OVERDUE/DELETED só cancelam cobrança 'pending' (rota). Uma cobrança já paga não regride:
  update public.payment_charges set status='cancelled' where id=c1 and status='pending';
  perform pg_temp.expect('9 evento tardio de cancelamento não altera cobrança paga', (select status from public.payment_charges where id=c1), 'paid');

  -- 10. Recebimento manual repetido com o mesmo ID de operação: idempotente (sem recibo duplicado).
  r := pg_temp.mk(100); c2 := gen_random_uuid();
  perform public.record_manual_receivable_payment(c2, r, 40, current_date, 'cash', null, null, null, 'receipt', null, null);
  perform public.record_manual_receivable_payment(c2, r, 40, current_date, 'cash', null, null, null, 'receipt', null, null);
  perform pg_temp.expect('10 recibo sem duplicação (retry manual)', pg_temp.st(r), 'partially_paid saldo=60.00 recibos=1 recebido=40.00 creditos=0');

end $$;

-- 11. Cancelar título com Pix pendente é bloqueado pelo banco (um Pix pago depois nunca cai em título cancelado).
do $$ declare r uuid := pg_temp.mk(100); ok boolean := false; begin
  perform pg_temp.charge(r, 100);
  begin update public.receivables set status='cancelled' where id=r; exception when others then ok := true; end;
  perform pg_temp.expect('11 cancelar título com Pix pendente', ok::text, 'true');
end $$;
rollback;
