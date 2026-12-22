-- Dados fiscais no pré-cadastro (22/12/2026). Banco DESCARTÁVEL, depois de p-01 e p-02 (reaproveita t_ok/t_try/usuários).
-- Aplicar ANTES: supabase/migrations/20261222100000_pre_registration_fiscal_data.sql
set client_min_messages = notice;
-- Cria um pré-cadastro (equipe) e devolve o link; chaves em t_vars: c_<k> (cliente) e t_<k> (token em claro).
create function public.f_mk(p_k text, p_wa text) returns void language plpgsql as $$
begin
  perform public.t_try(format($q$insert into public.t_vars select 'c_%s', public.create_client_pre_registration('Provisório %s', %L, null)::text$q$, p_k, p_k, p_wa), '00000000-0000-4000-8000-0000000000a1');
  perform public.t_try(format($q$insert into public.t_vars select 't_%s', public.generate_client_pre_registration_link(%L)$q$, p_k, (select v::uuid from public.t_vars where k='c_'||p_k)), '00000000-0000-4000-8000-0000000000a1');
end $$;
create function public.f_submit(p_k text, p_data text) returns text language plpgsql as $$
begin
  return public.t_try(format($q$select public.submit_client_pre_registration(%L, %L::jsonb)$q$,
    encode(extensions.digest((select v from public.t_vars where k='t_'||p_k),'sha256'),'hex'), p_data), null, 'service_role');
end $$;
create function public.f_approve(p_k text, p_data text) returns text language plpgsql as $$
begin
  return public.t_try(format($q$select public.approve_client_pre_registration(%L, %L::jsonb, true)$q$,
    (select v::uuid from public.t_vars where k='c_'||p_k), p_data), '00000000-0000-4000-8000-0000000000a1');
end $$;

-- F1 pessoa física: não contribuinte, e-mail fiscal; envio e aprovação
select public.f_mk('pf', '48999991001');
select public.t_ok(public.f_submit('pf', '{"kind":"individual","full_name":"Maria da Silva Teste","cpf":"390.533.447-05","email":"MARIA@example.invalid","icms_status":"nao_contribuinte","fiscal_email":"Fiscal.Maria@Example.invalid","municipal_registration":"12.345-6","address_ibge_code":"4216404"}') = '', 'F1 PF envia dados fiscais');
select public.t_ok((select submitted_data->>'icms_status'='nao_contribuinte' and submitted_data->>'fiscal_email'='fiscal.maria@example.invalid' and submitted_data->>'municipal_registration'='12.345-6' and stage='aguardando_conferencia' from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c_pf')), 'F1 PF normalizado e aguardando conferência');
select public.t_ok(public.f_approve('pf', (select submitted_data::text from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c_pf'))) = '', 'F1 PF aprovado');
select public.t_ok((select kind='individual' and icms_status='nao_contribuinte' and state_registration is null and municipal_registration='12.345-6' and fiscal_email='fiscal.maria@example.invalid' and address_ibge_code='4216404' and status='active' from public.clients where id=(select v::uuid from public.t_vars where k='c_pf')), 'F1 PF no cadastro definitivo (sem IE)');

-- F2 pessoa jurídica contribuinte com IE, IM e e-mail fiscal
select public.f_mk('pj', '48999991002');
select public.t_ok(public.f_submit('pj', '{"kind":"company","company_name":"Comércio Teste Ltda","cnpj":"07.526.557/0001-00","email":"contato@example.invalid","icms_status":"contribuinte","state_registration":"255.123.456","municipal_registration":"1000546","fiscal_email":"nfe@example.invalid"}') = '', 'F2 PJ contribuinte envia IE/IM');
select public.t_ok(public.f_approve('pj', (select submitted_data::text from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c_pj'))) = '', 'F2 PJ aprovada');
select public.t_ok((select icms_status='contribuinte' and state_registration='255.123.456' and municipal_registration='1000546' and fiscal_email='nfe@example.invalid' and email='contato@example.invalid' from public.clients where id=(select v::uuid from public.t_vars where k='c_pj')), 'F2 PJ no cadastro definitivo (e-mail principal separado do fiscal)');
select public.t_ok((select (metadata->>'fiscal_data_informed')::boolean from public.audit_events where action='client_pre_registration_approved' and entity_id=(select v::uuid from public.t_vars where k='c_pj')), 'F2 auditoria registra que houve dado fiscal');

-- F3 isento / não contribuinte não possui IE
select public.f_mk('iso', '48999991003');
select public.t_ok(public.f_submit('iso', '{"kind":"company","company_name":"Isento Teste Ltda","cnpj":"45.723.174/0001-10","email":"iso@example.invalid","icms_status":"isento","state_registration":"123456"}') = '22023', 'F3 isento com IE recusado');
select public.t_ok(public.f_submit('iso', '{"kind":"company","company_name":"Isento Teste Ltda","cnpj":"45.723.174/0001-10","email":"iso@example.invalid","icms_status":"isento"}') = '', 'F3 isento sem IE aceito');
select public.t_ok(public.f_approve('iso', (select submitted_data::text from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c_iso'))) = '', 'F3 isento aprovado');
select public.t_ok((select icms_status='isento' and state_registration is null from public.clients where id=(select v::uuid from public.t_vars where k='c_iso')), 'F3 isento gravado como contribuinte isento de IE');
select public.f_mk('nc', '48999991009');
select public.t_ok(public.f_submit('nc', '{"kind":"company","company_name":"Nao Contribuinte Teste Ltda","cnpj":"56.028.316/0001-46","email":"nc@example.invalid","icms_status":"nao_contribuinte","state_registration":"123456"}') = '', 'F3 não contribuinte com IE aceito');
select public.t_ok(public.f_approve('nc', (select submitted_data::text from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c_nc'))) = '', 'F3 não contribuinte com IE aprovado');
select public.t_ok((select icms_status='nao_contribuinte' and state_registration='123456' from public.clients where id=(select v::uuid from public.t_vars where k='c_nc')), 'F3 não contribuinte mantém a inscrição estadual');

-- F4 contribuinte sem IE: envio aceito, aprovação recusada; pendente de conferência é permitido
select public.f_mk('pen', '48999991004');
select public.t_ok(public.f_submit('pen', '{"kind":"company","company_name":"Pendente Teste Ltda","cnpj":"34.028.316/0001-03","email":"pen@example.invalid","icms_status":"contribuinte"}') = '', 'F4 contribuinte sem IE: envio aceito (cliente pode não saber)');
select public.t_ok(public.f_approve('pen', (select submitted_data::text from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c_pen'))) = '22023', 'F4 aprovação recusa contribuinte sem IE');
select public.t_ok((select stage='aguardando_conferencia' and (select status from public.clients where id=client_id)='inactive' from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c_pen')), 'F4 recusa não conclui nem ativa o cadastro');
select public.t_ok(public.f_approve('pen', '{"kind":"company","company_name":"Pendente Teste Ltda","cnpj":"34.028.316/0001-03","email":"pen@example.invalid","icms_status":"pendente_conferencia"}') = '', 'F4 pendente de conferência aprova');
select public.t_ok((select icms_status='pendente_conferencia' and state_registration is null from public.clients where id=(select v::uuid from public.t_vars where k='c_pen')), 'F4 classificação pendente gravada');

-- F5 validações de formato
select public.f_mk('inv', '48999991005');
select public.t_ok(public.f_submit('inv', '{"kind":"individual","full_name":"Teste Inválido","cpf":"529.982.247-25","email":"i@example.invalid","icms_status":"talvez"}') = '22023', 'F5 situação do ICMS inválida');
select public.t_ok(public.f_submit('inv', '{"kind":"individual","full_name":"Teste Inválido","cpf":"529.982.247-25","email":"i@example.invalid","municipal_registration":"1234567890123456789"}') = '22023', 'F5 IM acima de 15 caracteres recusada (limite do XSD)');
select public.t_ok(public.f_submit('inv', '{"kind":"individual","full_name":"Teste Inválido","cpf":"529.982.247-25","email":"i@example.invalid","fiscal_email":"sem-arroba"}') = '22023', 'F5 e-mail fiscal inválido');
select public.t_ok(public.f_submit('inv', '{"kind":"individual","full_name":"Teste Inválido","cpf":"529.982.247-25","email":"i@example.invalid","address_ibge_code":"123"}') = '22023', 'F5 IBGE inválido');
select public.t_ok(public.f_submit('inv', '{"kind":"individual","full_name":"Teste Inválido","cpf":"529.982.247-25","email":"i@example.invalid","state_registration":"@@"}') = '22023', 'F5 IE inválida');

-- F6 preservação: dados já existentes no cadastro não são apagados por um pré-cadastro sem campos fiscais
select public.f_mk('keep', '48999991006');
update public.clients set municipal_registration='999888', icms_status='isento', fiscal_email='antigo@example.invalid' where id=(select v::uuid from public.t_vars where k='c_keep');
select public.t_ok(public.f_submit('keep', '{"kind":"company","company_name":"Preserva Teste Ltda","cnpj":"11.444.777/0001-61","email":"p@example.invalid"}') = '', 'F6 envio sem campos fiscais');
select public.t_ok(public.f_approve('keep', (select submitted_data::text from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c_keep'))) = '', 'F6 aprovação sem campos fiscais');
select public.t_ok((select municipal_registration='999888' and icms_status='isento' and fiscal_email='antigo@example.invalid' from public.clients where id=(select v::uuid from public.t_vars where k='c_keep')), 'F6 dados fiscais existentes preservados');

-- F7 pré-cadastros antigos (sem chaves fiscais) continuam válidos e a restrição original segue valendo
select public.t_ok(public.t_try($q$update public.clients set icms_status='qualquer' where cnpj='07526557000100'$q$, '00000000-0000-4000-8000-0000000000a1') = '23514', 'F7 restrição do banco recusa valor fora da lista');
select public.t_ok((select count(*) from public.t_result where label like 'F%') = 29, 'F todos os 29 cenários registrados (nenhum abortado)');
select 'F-FIM' as resultado, count(*) filter (where ok) as ok, count(*) filter (where not ok) as falhas from public.t_result where label like 'F%';
