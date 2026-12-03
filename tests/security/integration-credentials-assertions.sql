-- Validade de credenciais e avisos (migration 20261203200000) — SOMENTE em banco descartável.
-- Ordem: tests/security/social-publications-harness.sql (auth.uid, Vault, pg_net, pg_cron, perfis, auditoria),
--        supabase/migrations/20261203200000_integration_credentials_expiry_alerts.sql (duas vezes: reaplicável), este arquivo.
\set ON_ERROR_STOP 1

create or replace function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FALHOU % => obtido [%], esperado [%]', p_label, p_got, p_want; end if;
  raise notice 'OK  %: %', p_label, p_got;
end $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
create or replace function pg_temp.as_user(p_uid uuid) returns void language sql as $$ select set_config('test.uid', coalesce(p_uid::text, ''), false) $$;
create or replace function pg_temp.due(p_today date) returns text language sql as $$
  select coalesce(string_agg(kind || ':' || period_key, ',' order by kind), '-') from public.integration_credential_alerts_due(p_today) $$;
create or replace function pg_temp.fb() returns uuid language sql as $$
  select id from public.integration_credentials where provider = 'facebook' and account_ref = '266542863464089' $$;

insert into public.profiles values ('00000000-0000-0000-0000-0000000000ad', 'Admin', 'admin', true),
                                   ('00000000-0000-0000-0000-0000000000e1', 'Editor', 'operator', true)
on conflict (id) do nothing;

select pg_temp.expect('01 credencial do Facebook semeada sem token; acesso aos dados aproximado; aviso 7 dias',
  (select coalesce(token_expires_on::text, 'sem-expiração') || '|' || data_access_expires_on || '|' || data_access_precision || '|'
          || last_renewed_on || '|' || alert_days_before from public.integration_credentials where id = pg_temp.fb()),
  'sem-expiração|2027-03-02|approximate|2026-12-02|7');
select pg_temp.expect('02 job diário criado desativado e único',
  (select count(*) || ':' || bool_and(not active) || ':' || min(schedule) from cron.job where jobname = 'integration-credential-alerts-daily'), '1:true:15 11 * * *');

-- Ausência de trabalho
select pg_temp.expect('03 antes da antecedência: nada devido', pg_temp.due('2027-02-22'), '-');
select public.invoke_integration_credential_alerts_cron();
select pg_temp.expect('04 sem aviso pendente a Vercel NÃO é chamada', (select count(*)::text from net.calls), '0');

-- Sétimo dia
select pg_temp.expect('05 sete dias antes: aviso de vencimento devido', pg_temp.due('2027-02-23'), 'expiring:2027-03-02');
insert into vault.decrypted_secrets values ('edition_materias_cron_secret', repeat('s', 40)) on conflict (name) do nothing;
-- invoke usa a data real; simula o 7º dia reduzindo a data de vencimento para hoje + 7
update public.integration_credentials set data_access_expires_on = public.integration_credentials_today() + 7 where id = pg_temp.fb();
select public.invoke_integration_credential_alerts_cron();
select pg_temp.expect('06 com aviso pendente a Vercel é chamada uma vez, na rota de avisos',
  (select count(*) || ':' || max(url) from net.calls), '1:https://controle.altnix.com.br/api/cron/credential-alerts');
update public.integration_credentials set data_access_expires_on = date '2027-03-02' where id = pg_temp.fb();

-- Falha no 7º dia => recuperação nos dias seguintes, sem duplicidade
select pg_temp.expect('07 reserva do 7º dia', public.integration_credential_alert_claim(pg_temp.fb(), 'expiring', '2027-03-02')::text, 'true');
select pg_temp.expect('08 segunda reserva simultânea recusada (sem duplicidade)', public.integration_credential_alert_claim(pg_temp.fb(), 'expiring', '2027-03-02')::text, 'false');
select pg_temp.expect('09 em envio não aparece como devido', pg_temp.due('2027-02-23'), '-');
select public.integration_credential_alert_finish(pg_temp.fb(), 'expiring', '2027-03-02', 'failed', null, 'Telegram HTTP 400');
select pg_temp.expect('10 falhou no 7º dia: volta a ser devido no 6º', pg_temp.due('2027-02-24'), 'expiring:2027-03-02');
select pg_temp.expect('11 nova reserva no dia seguinte (2ª tentativa)', public.integration_credential_alert_claim(pg_temp.fb(), 'expiring', '2027-03-02')::text, 'true');
select public.integration_credential_alert_finish(pg_temp.fb(), 'expiring', '2027-03-02', 'sent', '555', null);
select pg_temp.expect('12 enviado: não é mais devido, nem depois do vencimento', pg_temp.due('2027-02-25') || '|' || pg_temp.due('2027-03-10'), '-|-');
select pg_temp.expect('13 reenvio do mesmo período recusado', public.integration_credential_alert_claim(pg_temp.fb(), 'expiring', '2027-03-02')::text, 'false');
select pg_temp.expect('14 um único registro para o período',
  (select count(*) || ':' || max(attempts) || ':' || max(status) from public.integration_credential_alerts where credential_id = pg_temp.fb()), '1:2:sent');

-- Incerto nunca é reenviado; 3 falhas encerram
update public.integration_credentials set data_access_expires_on = date '2027-04-10' where id = pg_temp.fb();
select public.integration_credential_alert_claim(pg_temp.fb(), 'expiring', '2027-04-10');
select public.integration_credential_alert_finish(pg_temp.fb(), 'expiring', '2027-04-10', 'uncertain', null, 'sem resposta');
select pg_temp.expect('15 incerto não volta como devido', pg_temp.due('2027-04-05'), '-');
update public.integration_credentials set data_access_expires_on = date '2027-05-10' where id = pg_temp.fb();
do $$ begin
  for i in 1..3 loop
    perform public.integration_credential_alert_claim(pg_temp.fb(), 'expiring', '2027-05-10');
    perform public.integration_credential_alert_finish(pg_temp.fb(), 'expiring', '2027-05-10', 'failed', null, 'x');
  end loop;
end $$;
select pg_temp.expect('16 após 3 falhas para de tentar', pg_temp.due('2027-05-05') || '|' || public.integration_credential_alert_claim(pg_temp.fb(), 'expiring', '2027-05-10')::text, '-|false');

-- Vencimento efetivo = menor data (token com data antes do acesso aos dados)
update public.integration_credentials set token_expires_on = date '2027-01-15', data_access_expires_on = date '2027-03-02' where id = pg_temp.fb();
select pg_temp.expect('17 vale a menor data (token)', (select kind || ':' || period_key || ':' || expiry_source from public.integration_credential_alerts_due('2027-01-08')), 'expiring:2027-01-15:token');
update public.integration_credentials set token_expires_on = null, data_access_expires_on = date '2027-03-02' where id = pg_temp.fb();

-- Administração: somente owner/admin; renovação prepara o próximo aviso e limpa a recusa
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e1');
select pg_temp.expect('18 operador não altera => 42501', pg_temp.err(format(
  'select public.update_integration_credential(%L, null, %L, %L, null, 7, null, true)', pg_temp.fb(), '2027-06-01', 'exact')), '42501');
select pg_temp.as_user(null);
select pg_temp.expect('19 sem sessão não altera => 42501', pg_temp.err(format(
  'select public.update_integration_credential(%L, null, %L, %L, null, 7, null, true)', pg_temp.fb(), '2027-06-01', 'exact')), '42501');

-- Recusa antecipada detectada no compartilhamento
select pg_temp.expect('20 recusa marcada uma vez e devolve o período',
  (select count(*)::text from public.mark_integration_credential_invalidated('facebook', '266542863464089', 'Token inválido (190)')), '1');
select pg_temp.expect('21 segunda recusa não marca de novo (sem aviso duplicado)',
  (select count(*)::text from public.mark_integration_credential_invalidated('facebook', '266542863464089', 'Token inválido (190)')), '0');
select pg_temp.expect('22 recusa vira aviso devido (recuperação diária se o envio imediato falhar)',
  (select count(*)::text from public.integration_credential_alerts_due('2026-12-10') where kind = 'invalidated'), '1');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000ad');
select pg_temp.expect('23 admin registra renovação: nova data exata, recusa limpa, renovação = hoje',
  (select data_access_expires_on || '|' || data_access_precision || '|' || (invalidated_at is null)::text || '|' || (last_renewed_on = public.integration_credentials_today())::text
     from public.update_integration_credential(pg_temp.fb(), null, date '2027-06-01', 'exact', null, 7, 'Renovado', true)),
  '2027-06-01|exact|true|true');
select pg_temp.as_user(null);
select pg_temp.expect('24 próximo aviso preparado para a nova data', pg_temp.due('2027-05-25'), 'expiring:2027-06-01');
select pg_temp.expect('25 renovação auditada sem token',
  (select action || ':' || (metadata ? 'token')::text from public.audit_events where entity_type = 'integration_credentials' order by created_at desc limit 1),
  'integration_credential_renewed:false');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ad');
select pg_temp.expect('26 dados inválidos recusados => 22023', pg_temp.err(format(
  'select public.update_integration_credential(%L, null, %L, %L, null, 0, null, false)', pg_temp.fb(), '2027-06-01', 'exact')), '22023');
select pg_temp.as_user(null);

-- Privilégios
select pg_temp.expect('27 navegador não executa funções da rotina nem escreve nas tabelas',
  (select (has_function_privilege('authenticated', 'public.integration_credential_alerts_due(date)', 'execute')
        or has_function_privilege('authenticated', 'public.integration_credential_alert_claim(uuid,text,text)', 'execute')
        or has_function_privilege('authenticated', 'public.mark_integration_credential_invalidated(text,text,text)', 'execute')
        or has_function_privilege('authenticated', 'public.invoke_integration_credential_alerts_cron()', 'execute')
        or has_function_privilege('anon', 'public.update_integration_credential(uuid,date,date,text,date,integer,text,boolean)', 'execute')
        or has_table_privilege('authenticated', 'public.integration_credentials', 'update')
        or has_table_privilege('authenticated', 'public.integration_credential_alerts', 'insert'))::text), 'false');
select pg_temp.expect('28 nenhuma coluna de token/segredo na estrutura',
  (select count(*)::text from information_schema.columns where table_schema = 'public'
     and table_name in ('integration_credentials', 'integration_credential_alerts') and column_name ~ '(token|secret|password)$'), '0');
