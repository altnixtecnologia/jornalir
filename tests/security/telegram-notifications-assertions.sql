-- Bot financeiro (20261201110000) e avisos de solicitações do portal (20261201120000).
-- PostgreSQL com o schema completo. UMA transação, termina em ROLLBACK: nenhum dado persiste.
begin;

insert into auth.users(id,email,email_confirmed_at) values ('cc000000-0000-4000-8000-000000000001','dono-tg@example.invalid',now());
insert into public.profiles(id,name,role,active) values ('cc000000-0000-4000-8000-000000000001','Dono Teste','owner',true)
on conflict (id) do update set role=excluded.role, active=true;
insert into public.clients(id,kind,company_name,status) values
 ('cc000000-0000-4000-8000-0000000000c1','company','Cliente Telegram Teste','active');

-- Títulos: vencido há 1 dia (candidato), vencido há 10 dias (fora da janela), a vencer, pago, e vencido classificado como teste.
insert into public.receivables(id,client_id,description,source_type,original_amount,issue_date,due_date,competency_date,status) values
 ('cc000000-0000-4000-8000-0000000000a1','cc000000-0000-4000-8000-0000000000c1','Vencido ontem','miscellaneous',100,current_date-10,current_date-1,null,'open'),
 ('cc000000-0000-4000-8000-0000000000a2','cc000000-0000-4000-8000-0000000000c1','Vencido antigo','miscellaneous',100,current_date-30,current_date-10,'2026-09-01','open'),
 ('cc000000-0000-4000-8000-0000000000a3','cc000000-0000-4000-8000-0000000000c1','A vencer','miscellaneous',100,current_date,current_date+5,null,'open'),
 ('cc000000-0000-4000-8000-0000000000a4','cc000000-0000-4000-8000-0000000000c1','Pago','miscellaneous',100,current_date-10,current_date-1,null,'paid'),
 ('cc000000-0000-4000-8000-0000000000a5','cc000000-0000-4000-8000-0000000000c1','Teste classificado','miscellaneous',100,current_date-10,current_date-1,null,'open');
update public.receivables set report_excluded_at = now(), report_excluded_by = 'cc000000-0000-4000-8000-000000000001', report_excluded_reason = 'Classificado como teste (asserção)' where id = 'cc000000-0000-4000-8000-0000000000a5';

do $check$
declare v_n integer; v_row record; v_ok boolean; v_def text; v_notif record;
begin
  -- 1) claim idempotente: 1ª reserva vence, duplicada não; "failed" é retomado até 3 tentativas; "uncertain" nunca.
  if not public.finance_telegram_claim('payment:t1','payment_paid','payment_charge','cc000000-0000-4000-8000-0000000000a1') then raise exception 'primeira reserva deveria vencer'; end if;
  if public.finance_telegram_claim('payment:t1','payment_paid','payment_charge','cc000000-0000-4000-8000-0000000000a1') then raise exception 'reserva duplicada não pode vencer'; end if;
  update public.finance_telegram_dispatches set status='failed' where event_key='payment:t1';
  if not public.finance_telegram_claim('payment:t1','payment_paid','payment_charge','cc000000-0000-4000-8000-0000000000a1') then raise exception 'falha definitiva deveria ser retomável'; end if;
  update public.finance_telegram_dispatches set status='failed' where event_key='payment:t1';
  if not public.finance_telegram_claim('payment:t1','payment_paid','payment_charge','cc000000-0000-4000-8000-0000000000a1') then raise exception '3ª tentativa deveria ser permitida'; end if;
  update public.finance_telegram_dispatches set status='failed' where event_key='payment:t1';
  if public.finance_telegram_claim('payment:t1','payment_paid','payment_charge','cc000000-0000-4000-8000-0000000000a1') then raise exception 'acima de 3 tentativas não pode reservar'; end if;
  perform public.finance_telegram_claim('payment:t2','payment_paid','payment_charge','cc000000-0000-4000-8000-0000000000a1');
  update public.finance_telegram_dispatches set status='uncertain' where event_key='payment:t2';
  if public.finance_telegram_claim('payment:t2','payment_paid','payment_charge','cc000000-0000-4000-8000-0000000000a1') then raise exception 'incerto nunca é reenviado'; end if;

  -- 2) vencidos: só o título vencido ontem; competência ausente permanece nula; teste, pago e fora da janela ficam de fora.
  select count(*) into v_n from public.finance_telegram_overdue_candidates(current_date, 50) where receivable_id::text like 'cc000000%';
  if v_n <> 1 then raise exception 'esperado 1 candidato vencido, obtido %', v_n; end if;
  select * into v_row from public.finance_telegram_overdue_candidates(current_date, 50) where receivable_id::text like 'cc000000%';
  if v_row.receivable_id <> 'cc000000-0000-4000-8000-0000000000a1' or v_row.competency_date is not null or v_row.amount <> 100 then
    raise exception 'candidato incorreto ou competência presumida: %', v_row; end if;
  perform public.finance_telegram_claim('overdue:cc000000-0000-4000-8000-0000000000a1','overdue','receivable','cc000000-0000-4000-8000-0000000000a1');
  select count(*) into v_n from public.finance_telegram_overdue_candidates(current_date, 50) where receivable_id::text like 'cc000000%';
  if v_n <> 0 then raise exception 'título já reservado não pode voltar como candidato'; end if;

  -- 3) suspensão/restabelecimento: consulta executa sem erro (sem vínculos de serviço aqui, resultado vazio).
  select count(*) into v_n from public.finance_telegram_service_candidates(now() - interval '48 hours', 50);
  if v_n <> 0 then raise exception 'sem vínculos de serviço não deve haver candidato'; end if;

  -- 4) permissões: nenhuma função/tabela é acessível a anon/authenticated.
  select bool_or(has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')) into v_ok
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('finance_telegram_claim','finance_telegram_overdue_candidates','finance_telegram_service_candidates',
     'claim_site_request_telegram','finish_site_request_telegram','notify_site_interest_request');
  if v_ok then raise exception 'função do bot financeiro/avisos exposta a anon/authenticated'; end if;
  if has_table_privilege('authenticated','public.finance_telegram_dispatches','select') or has_table_privilege('authenticated','public.site_request_telegram_dispatches','select') then
    raise exception 'tabela de despacho exposta a authenticated'; end if;

  -- 5) solicitação do portal gravada -> sininho + fila (uma única vez)
  insert into public.site_interest_requests(id,request_type,name,phone,city,company)
    values ('cc000000-0000-4000-8000-0000000000b1','mixed','Maria Teste','5551999990000','Santa Rosa do Sul','Padaria Teste');
  select * into v_notif from public.admin_notifications where event_key = 'site_request:cc000000-0000-4000-8000-0000000000b1';
  if v_notif.id is null or v_notif.kind <> 'site_request' or v_notif.read_at is not null or v_notif.title not like '%Contratação combinada%' then
    raise exception 'sininho da solicitação não foi criado corretamente: %', v_notif; end if;
  select count(*) into v_n from public.site_request_telegram_dispatches where request_id='cc000000-0000-4000-8000-0000000000b1' and status='pending';
  if v_n <> 1 then raise exception 'fila do grupo deveria ter 1 pendente'; end if;

  -- 6) reivindicação atômica: entrega uma vez; incerto/enviado não volta; falha retoma até 3.
  select count(*) into v_n from public.claim_site_request_telegram(10) where request_id='cc000000-0000-4000-8000-0000000000b1';
  if v_n <> 1 then raise exception 'solicitação deveria ser reivindicada uma vez'; end if;
  select count(*) into v_n from public.claim_site_request_telegram(10) where request_id='cc000000-0000-4000-8000-0000000000b1';
  if v_n <> 0 then raise exception 'solicitação em envio não pode ser reivindicada de novo'; end if;
  perform public.finish_site_request_telegram('cc000000-0000-4000-8000-0000000000b1','failed',null,'Telegram HTTP 400');
  select count(*) into v_n from public.claim_site_request_telegram(10) where request_id='cc000000-0000-4000-8000-0000000000b1';
  if v_n <> 1 then raise exception 'falha definitiva deveria ser retomada'; end if;
  perform public.finish_site_request_telegram('cc000000-0000-4000-8000-0000000000b1','uncertain',null,'Telegram HTTP 503');
  select count(*) into v_n from public.claim_site_request_telegram(10) where request_id='cc000000-0000-4000-8000-0000000000b1';
  if v_n <> 0 then raise exception 'incerto nunca é reenviado'; end if;

  -- 7) o pg_cron existente considera o aviso pendente (mesma função, mesma assinatura)
  select pg_get_functiondef('public.invoke_agenda_telegram_cron()'::regprocedure) into v_def;
  if v_def not like '%site_request_telegram_dispatches%' or v_def not like '%agenda_events%' then
    raise exception 'invoke_agenda_telegram_cron deveria considerar agenda E solicitações pendentes'; end if;

  -- 8) o gatilho jamais impede a solicitação: com a fila quebrada a inserção ainda é aceita
  alter table public.site_request_telegram_dispatches rename to site_request_telegram_dispatches_off;
  insert into public.site_interest_requests(id,request_type,name,phone) values ('cc000000-0000-4000-8000-0000000000b2','subscription','Joao Teste','5551988880000');
  alter table public.site_request_telegram_dispatches_off rename to site_request_telegram_dispatches;
  select count(*) into v_n from public.site_interest_requests where id='cc000000-0000-4000-8000-0000000000b2';
  if v_n <> 1 then raise exception 'solicitação deveria ser gravada mesmo com o aviso indisponível'; end if;
  select count(*) into v_n from public.admin_notifications where event_key='site_request:cc000000-0000-4000-8000-0000000000b2';
  if v_n <> 0 then raise exception 'sem fila, o aviso parcial deveria ter sido revertido pelo bloco protegido'; end if;
end;
$check$;

rollback;
