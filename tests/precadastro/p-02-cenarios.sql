-- Cenários do pré-cadastro e do contrato antigo (banco DESCARTÁVEL, depois de p-01). Dados fictícios.
set client_min_messages = notice;
create table public.t_result(n serial, label text, ok boolean);
create function public.t_ok(p boolean, l text) returns void language plpgsql as $$
begin insert into public.t_result(label, ok) values (l, coalesce(p, false));
  if not coalesce(p, false) then raise exception 'FALHOU: %', l; end if; end $$;
-- Executa como um papel/usuário e devolve o SQLSTATE ('' = sucesso).
create function public.t_try(p_sql text, p_user uuid, p_role text default 'authenticated') returns text language plpgsql as $$
declare v_state text := '';
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
  perform set_config('request.jwt.claim.role', p_role, true);
  begin
    execute format('set local role %I', p_role);
    execute p_sql;
    reset role;
  exception when others then v_state := sqlstate; reset role; end;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  return v_state;
end $$;
grant execute on function public.t_try(text, uuid, text) to authenticated, service_role, anon;
create table public.t_vars(k text primary key, v text);
grant all on public.t_vars to authenticated, service_role;
grant select on public.clients, public.client_completion_tokens to service_role;
grant insert, select on public.commercial_sales, public.receivables, public.subscriptions, public.payment_charges,
  public.client_digital_export_permissions, public.client_platform_export_permissions to authenticated;
grant update on public.clients to authenticated;
grant select on public.clients to authenticated;
grant insert on public.commercial_contract_documents to authenticated;
grant select, update on public.commercial_contract_packages to authenticated;

insert into auth.users values ('00000000-0000-4000-8000-0000000000a1','equipe@example.invalid'),('00000000-0000-4000-8000-0000000000a2','leitor@example.invalid'),('00000000-0000-4000-8000-0000000000a3','revisor@example.invalid');
insert into public.profiles values ('00000000-0000-4000-8000-0000000000a1','Equipe','operator',true),('00000000-0000-4000-8000-0000000000a2','Leitor','operator',true),('00000000-0000-4000-8000-0000000000a3','Revisor','operator',true);
insert into public.t_grants values
 ('00000000-0000-4000-8000-0000000000a1','clientes','clientes_criar'),('00000000-0000-4000-8000-0000000000a1','clientes','clientes_editar'),
 ('00000000-0000-4000-8000-0000000000a2','financeiro','*'),
 ('00000000-0000-4000-8000-0000000000a3','publicidade','contratos_revisar');

-- P1 permissão e criação
select public.t_ok(public.t_try($q$select public.create_client_pre_registration('Fulano provisório','48999990001',null)$q$,'00000000-0000-4000-8000-0000000000a2') = '42501', 'P1 sem permissão de criar: recusado');
select public.t_ok(public.t_try($q$select public.create_client_pre_registration('Fulano provisório','4899',null)$q$,'00000000-0000-4000-8000-0000000000a1') = '22023', 'P1 WhatsApp inválido: recusado');
select public.t_ok(public.t_try($q$insert into public.t_vars select 'c1', public.create_client_pre_registration('Padaria do Bairro (provisório)','+55 (48) 99999-0001','Indicação da feira')::text$q$,'00000000-0000-4000-8000-0000000000a1') = '', 'P1 criação pela equipe');
select public.t_ok((select kind='individual' and cpf is null and cnpj is null and status='inactive' and whatsapp='48999990001' and full_name='Padaria do Bairro (provisório)'
  from public.clients where id=(select v::uuid from public.t_vars where k='c1')), 'P1 nasce sem documento fictício, inativo, WhatsApp normalizado');
select public.t_ok((select stage='pre_cadastro' and internal_notes='Indicação da feira' from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c1')), 'P1 estágio pré-cadastro');
select public.t_ok(exists(select 1 from public.audit_events where action='client_pre_registration_created'), 'P1 auditoria registrada');

-- P2 guarda: nada comercial/financeiro/operacional enquanto aberto
select public.t_ok(public.t_try(format($q$insert into public.commercial_sales(client_id) values (%L)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'P2 venda recusada');
select public.t_ok(public.t_try(format($q$insert into public.receivables(client_id,amount) values (%L,10)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'P2 recebível recusado');
select public.t_ok(public.t_try(format($q$insert into public.subscriptions(client_id) values (%L)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'P2 assinatura recusada');
select public.t_ok(public.t_try(format($q$insert into public.payment_charges(client_id) values (%L)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'P2 cobrança recusada');
select public.t_ok(public.t_try(format($q$insert into public.client_digital_export_permissions(client_id,enabled) values (%L,true)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'P2 liberação para o Informativo recusada');
select public.t_ok(public.t_try(format($q$insert into public.client_platform_export_permissions(client_id,enabled) values (%L,false)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '', 'P2 registro desligado continua permitido');
select public.t_ok(public.t_try(format($q$update public.clients set cpf='52998224725' where id=%L$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '42501', 'P2 CPF só pela conferência');

-- P3 link: token em hash, 72 h, um ativo, reenvio revoga o anterior
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 't1', public.generate_client_pre_registration_link(%L)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '', 'P3 link gerado');
select public.t_ok((select v ~ '^[0-9a-f]{64}$' from public.t_vars where k='t1'), 'P3 token de 256 bits');
select public.t_ok((select count(*)=1 from public.client_completion_tokens where token_sha256=encode(extensions.digest((select v from public.t_vars where k='t1'),'sha256'),'hex')
  and purpose='pre_registration' and channel='whatsapp' and channel_value='48999990001' and status='pending' and expires_at between now()+interval '71 hours' and now()+interval '73 hours'), 'P3 só o hash é guardado; canal e validade');
select public.t_ok(not exists(select 1 from public.client_completion_tokens where token_sha256=(select v from public.t_vars where k='t1')), 'P3 token em claro nunca gravado');
select public.t_ok((select stage='aguardando_preenchimento' from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c1')), 'P3 aguardando preenchimento');
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 't2', public.generate_client_pre_registration_link(%L)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '', 'P3 reenvio');
select public.t_ok((select status='revoked' from public.client_completion_tokens where token_sha256=encode(extensions.digest((select v from public.t_vars where k='t1'),'sha256'),'hex')), 'P3 link anterior revogado');
select public.t_ok(exists(select 1 from public.audit_events where action='client_pre_registration_link_resent'), 'P3 reenvio auditado');
select public.t_ok(public.t_try(format($q$select public.generate_client_pre_registration_link(%L)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a2') = '42501', 'P3 sem permissão não gera link');

-- P4 verificação por código é só da complementação
select public.t_ok(public.t_try(format($q$select public.verify_client_completion_channel(%L, '00000000-0000-4000-8000-0000000000a1')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t2'),'sha256'),'hex')), null, 'service_role') = '23514', 'P4 link de pré-cadastro não entra no fluxo de código');

-- P5 envio pelo cliente
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{}')$q$, encode(extensions.digest((select v from public.t_vars where k='t2'),'sha256'),'hex')),'00000000-0000-4000-8000-0000000000a1') = '42501', 'P5 sessão comum não envia (só serviço)');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"company","company_name":"Padaria do Bairro Ltda","cnpj":"11.222.333/0001-81","email":"contato@example.invalid"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t1'),'sha256'),'hex')), null, 'service_role') = '23514', 'P5 link revogado recusado');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"company","company_name":"Padaria do Bairro Ltda","cnpj":"11222333000181","email":"contato@example.invalid","plan":"premium"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t2'),'sha256'),'hex')), null, 'service_role') = '22023', 'P5 campo comercial (plano) recusado');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"company","company_name":"Padaria do Bairro Ltda","cnpj":"11222333000181","email":"contato@example.invalid","discount":"10"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t2'),'sha256'),'hex')), null, 'service_role') = '22023', 'P5 desconto recusado');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"company","company_name":"Padaria do Bairro Ltda","cnpj":"1122","email":"contato@example.invalid"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t2'),'sha256'),'hex')), null, 'service_role') = '22023', 'P5 CNPJ inválido recusado');
select public.t_ok((select stage='aguardando_preenchimento' from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c1')), 'P5 recusa não muda o estágio');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"company","company_name":"Padaria do Bairro Ltda","trade_name":"Padaria do Bairro","cnpj":"11.222.333/0001-81","email":"Contato@Example.invalid","whatsapp":"(48) 99999-0001","address_zip":"88000-000","address_city":"Florianópolis","address_state":"sc"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t2'),'sha256'),'hex')), null, 'service_role') = '', 'P5 envio válido');
select public.t_ok((select stage='aguardando_conferencia' and submitted_data->>'cnpj'='11222333000181' and submitted_data->>'email'='contato@example.invalid' and submitted_data->>'address_state'='SC' and duplicate_client_id is null
  from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c1')), 'P5 aguardando conferência, dados normalizados');
select public.t_ok((select cnpj is null and kind='individual' and status='inactive' from public.clients where id=(select v::uuid from public.t_vars where k='c1')), 'P5 cadastro oficial intocado até a conferência');
select public.t_ok((select count(*)=1 and bool_and(href='/sistema/clientes/'||(select v from public.t_vars where k='c1') and message not like '%Padaria%' and kind='system') from public.admin_notifications), 'P5 aviso interno, sem dados pessoais');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"individual","full_name":"Outro","cpf":"52998224725","email":"x@example.invalid"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t2'),'sha256'),'hex')), null, 'service_role') = '23514', 'P5 uso único');
select public.t_ok(public.t_try(format($q$select public.generate_client_pre_registration_link(%L)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'P5 depois do envio não há novo link (conferência)');

-- P6 conferência: permissão, confirmação, mesmo ID
select public.t_ok(public.t_try(format($q$select public.approve_client_pre_registration(%L, (select submitted_data from public.client_pre_registrations where client_id=%L), true)$q$,(select v from public.t_vars where k='c1'),(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a2') = '42501', 'P6 sem permissão não aprova');
grant select on public.client_pre_registrations to authenticated;
select public.t_ok(public.t_try(format($q$select public.approve_client_pre_registration(%L, '{"kind":"company","company_name":"Padaria do Bairro Ltda","cnpj":"11222333000181","email":"contato@example.invalid"}', false)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '22023', 'P6 exige confirmação');
select public.t_ok(public.t_try(format($q$select public.approve_client_pre_registration(%L, '{"kind":"company","company_name":"Padaria do Bairro Ltda","trade_name":"Padaria do Bairro","cnpj":"11222333000181","email":"contato@example.invalid","address_city":"Florianópolis","address_state":"SC"}', true)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '', 'P6 aprovação');
select public.t_ok((select kind='company' and company_name='Padaria do Bairro Ltda' and full_name is null and cnpj='11222333000181' and status='active' and whatsapp='48999990001'
  from public.clients where id=(select v::uuid from public.t_vars where k='c1')), 'P6 MESMO ID vira cadastro completo de empresa');
select public.t_ok((select stage='completo' and reviewed_by='00000000-0000-4000-8000-0000000000a1' from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c1')), 'P6 estágio completo com responsável');
select public.t_ok(public.t_try(format($q$insert into public.commercial_sales(client_id) values (%L)$q$,(select v from public.t_vars where k='c1')),'00000000-0000-4000-8000-0000000000a1') = '', 'P6 após conclusão a contratação é permitida (manual)');
select public.t_ok((select count(*)=0 from public.receivables) and (select count(*)=0 from public.subscriptions) and (select count(*)=1 from public.commercial_sales), 'P6 nada foi gerado automaticamente');

-- P7 duplicidade com cadastro oficial: conferência, nada mesclado
insert into public.clients(kind, full_name, cpf, status, email) values ('individual','Cliente Oficial','52998224725','active','oficial@example.invalid');
select public.t_ok(public.t_try($q$insert into public.t_vars select 'c2', public.create_client_pre_registration('Maria (WhatsApp)','48988887777',null)::text$q$,'00000000-0000-4000-8000-0000000000a1') = '', 'P7 segundo pré-cadastro');
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 't3', public.generate_client_pre_registration_link(%L)$q$,(select v from public.t_vars where k='c2')),'00000000-0000-4000-8000-0000000000a1') = '', 'P7 link');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"individual","full_name":"Maria da Silva","cpf":"529.982.247-25","email":"maria@example.invalid"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t3'),'sha256'),'hex')), null, 'service_role') = '', 'P7 envio com CPF já existente é aceito para conferência');
select public.t_ok((select duplicate_client_id=(select id from public.clients where cpf='52998224725') and stage='aguardando_conferencia' from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c2')), 'P7 duplicidade apontada');
select public.t_ok(exists(select 1 from public.admin_notifications where message like '%já existe em outro cadastro%'), 'P7 aviso de duplicidade');
select public.t_ok(public.t_try(format($q$select public.approve_client_pre_registration(%L, '{"kind":"individual","full_name":"Maria da Silva","cpf":"52998224725","email":"maria@example.invalid"}', true)$q$,(select v from public.t_vars where k='c2')),'00000000-0000-4000-8000-0000000000a1') = '23505', 'P7 aprovação com documento duplicado recusada');
select public.t_ok((select cpf is null and full_name='Maria (WhatsApp)' from public.clients where id=(select v::uuid from public.t_vars where k='c2'))
  and (select full_name='Cliente Oficial' and email='oficial@example.invalid' from public.clients where cpf='52998224725'), 'P7 nada sobrescrito em nenhum dos dois');

-- P8 completar manualmente (sem link), revogação e validade
select public.t_ok(public.t_try($q$insert into public.t_vars select 'c3', public.create_client_pre_registration('João','48977776666','Completar no balcão')::text$q$,'00000000-0000-4000-8000-0000000000a1') = '', 'P8 terceiro pré-cadastro');
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 't4', public.generate_client_pre_registration_link(%L)$q$,(select v from public.t_vars where k='c3')),'00000000-0000-4000-8000-0000000000a1') = '', 'P8 link');
select public.t_ok(public.t_try(format($q$select public.revoke_client_pre_registration_link(%L)$q$,(select v from public.t_vars where k='c3')),'00000000-0000-4000-8000-0000000000a1') = '', 'P8 revogar');
select public.t_ok((select stage='pre_cadastro' from public.client_pre_registrations where client_id=(select v::uuid from public.t_vars where k='c3')), 'P8 volta a pré-cadastro');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"individual","full_name":"João Souza","cpf":"11144477735","email":"joao@example.invalid"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t4'),'sha256'),'hex')), null, 'service_role') = '23514', 'P8 link revogado não aceita envio');
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 't5', public.generate_client_pre_registration_link(%L)$q$,(select v from public.t_vars where k='c3')),'00000000-0000-4000-8000-0000000000a1') = '', 'P8 novo link');
update public.client_completion_tokens set expires_at = now() - interval '1 minute' where token_sha256=encode(extensions.digest((select v from public.t_vars where k='t5'),'sha256'),'hex');
select public.t_ok(public.t_try(format($q$select public.submit_client_pre_registration(%L, '{"kind":"individual","full_name":"João Souza","cpf":"11144477735","email":"joao@example.invalid"}')$q$,
  encode(extensions.digest((select v from public.t_vars where k='t5'),'sha256'),'hex')), null, 'service_role') = '23514', 'P8 link vencido não aceita envio');
select public.t_ok(public.t_try(format($q$select public.approve_client_pre_registration(%L, '{"kind":"individual","full_name":"João Souza","cpf":"11144477735","email":"joao@example.invalid","birth_date":"1980-05-02"}', true)$q$,(select v from public.t_vars where k='c3')),'00000000-0000-4000-8000-0000000000a1') = '', 'P8 completar manualmente');
select public.t_ok((select cpf='11144477735' and birth_date='1980-05-02' and status='active' from public.clients where id=(select v::uuid from public.t_vars where k='c3')), 'P8 mesmo ID completo');
select public.t_ok((select count(*)=0 from public.client_completion_tokens where client_id=(select v::uuid from public.t_vars where k='c3') and status in ('pending','verified')), 'P8 nenhum link ativo após concluir');

-- P9 leitura (RLS) e regra original da complementação
select public.t_ok(public.t_try($q$do $d$ begin if (select count(*) from public.client_pre_registrations) <> 0 then raise exception 'viu'; end if; end $d$$q$,'00000000-0000-4000-8000-0000000000a3') = '', 'P9 sem módulo Clientes não vê pré-cadastros');
select public.t_ok(public.t_try($q$do $d$ begin if (select count(*) from public.client_pre_registrations) <> 3 then raise exception 'não viu'; end if; end $d$$q$,'00000000-0000-4000-8000-0000000000a1') = '', 'P9 equipe de Clientes vê');
select public.t_ok(public.t_try($q$select count(*) from public.client_pre_registrations$q$, null, 'anon') = '42501', 'P9 anônimo sem acesso');
select public.t_ok(public.t_try($q$insert into public.client_pre_registrations(client_id) select id from public.clients limit 1$q$,'00000000-0000-4000-8000-0000000000a1') = '42501', 'P9 sem escrita direta');
do $d$ begin
  begin
    insert into public.client_completion_tokens(client_id, channel, channel_value, token_sha256, status, expires_at)
    values ((select v::uuid from public.t_vars where k='c3'), 'email', 'x@example.invalid', repeat('a',64), 'completed', now()+interval '1 day');
    perform public.t_ok(false, 'P9 complementação concluída sem verificação deveria falhar');
  exception when check_violation then perform public.t_ok(true, 'P9 regra original da complementação preservada');
  end;
end $d$;

-- L contrato antigo (formalização), sem tocar no financeiro
insert into public.commercial_sales(id, client_id) values ('00000000-0000-4000-8000-0000000000e1', (select id from public.clients where cpf='52998224725'));
insert into public.commercial_contract_packages(id, commercial_sale_id, client_id) values ('00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000e1',(select id from public.clients where cpf='52998224725'));
insert into public.commercial_contract_services(package_id, service_channel, service_title, starts_on, ends_on, service_scope, service_location)
values ('00000000-0000-4000-8000-0000000000f1','led_panel','Painel LED',current_date,current_date+365,'Exibição','Centro');
select public.t_ok(public.t_try($q$select public.commercial_mark_legacy_contract('00000000-0000-4000-8000-0000000000f1', null, true)$q$,'00000000-0000-4000-8000-0000000000a1') = '42501', 'L1 sem permissão de revisão: recusado');
select public.t_ok(public.t_try($q$select public.commercial_mark_legacy_contract('00000000-0000-4000-8000-0000000000f1', null, false)$q$,'00000000-0000-4000-8000-0000000000a3') = '22023', 'L1 exige confirmação');
select public.t_ok(public.t_try($q$select public.commercial_mark_legacy_contract('00000000-0000-4000-8000-0000000000f1', repeat('x',1001), true)$q$,'00000000-0000-4000-8000-0000000000a3') = '23514', 'L1 observação acima de 1000: recusada');
update public.commercial_contract_services set service_location = null where package_id='00000000-0000-4000-8000-0000000000f1';
select public.t_ok(public.t_try($q$select public.commercial_mark_legacy_contract('00000000-0000-4000-8000-0000000000f1', null, true)$q$,'00000000-0000-4000-8000-0000000000a3') = '23514', 'L1 condições do serviço incompletas: recusado');
update public.commercial_contract_services set service_location = 'Centro' where package_id='00000000-0000-4000-8000-0000000000f1';
select public.t_ok(public.t_try($q$select public.commercial_mark_legacy_contract('00000000-0000-4000-8000-0000000000f1', null, true)$q$,'00000000-0000-4000-8000-0000000000a3') = '', 'L2 contrato antigo sem observações');
select public.t_ok((select formalization='legacy' and waived_by='00000000-0000-4000-8000-0000000000a3' and waiver_reason is null and status='draft' from public.commercial_contract_packages where id='00000000-0000-4000-8000-0000000000f1'), 'L2 estado legacy registrado');
select public.t_ok(exists(select 1 from public.commercial_contract_waiver_events where event_type='legacy' and package_id='00000000-0000-4000-8000-0000000000f1'), 'L2 histórico imutável registra');
select public.t_ok((select formalization_status='legacy_contract' from public.commercial_contract_service_formalization where package_id='00000000-0000-4000-8000-0000000000f1'), 'L2 visão identifica contrato antigo');
select public.t_ok(public.t_try($q$insert into public.commercial_contract_documents(package_id) values ('00000000-0000-4000-8000-0000000000f1')$q$,'00000000-0000-4000-8000-0000000000a3') = '23514', 'L3 sem emissão de novo contrato');
select public.t_ok(public.t_try($q$update public.commercial_contract_packages set status='pending_legal_review' where id='00000000-0000-4000-8000-0000000000f1'$q$,'00000000-0000-4000-8000-0000000000a3') = '23514', 'L3 sem nova revisão/assinatura');
select public.t_ok(public.t_try($q$update public.commercial_contract_packages set formalization='formal', waived_by=null, waived_at=null where id='00000000-0000-4000-8000-0000000000f1'$q$,'00000000-0000-4000-8000-0000000000a3') = '42501', 'L3 sem alteração direta');
select public.t_ok(public.t_try($q$select public.commercial_waive_contract('00000000-0000-4000-8000-0000000000f1', 'Tentativa de trocar contrato antigo por dispensa direto.', true)$q$,'00000000-0000-4000-8000-0000000000a3') = '23505', 'L3 dispensa não sobrescreve contrato antigo');
select public.t_ok(public.t_try(format($q$insert into public.receivables(client_id, amount) values (%L, 150)$q$,(select id from public.clients where cpf='52998224725')),'00000000-0000-4000-8000-0000000000a3') = '', 'L4 obrigações financeiras seguem normalmente');
select public.t_ok(public.t_try($q$select public.commercial_restore_contract_formalization('00000000-0000-4000-8000-0000000000f1', 'Cliente pediu contrato novo com as condições atuais.', true)$q$,'00000000-0000-4000-8000-0000000000a3') = '', 'L5 restaurar contrato formal');
select public.t_ok((select formalization='formal' and waived_by is null and waiver_reason is null from public.commercial_contract_packages where id='00000000-0000-4000-8000-0000000000f1')
  and (select count(*)=2 from public.commercial_contract_waiver_events where package_id='00000000-0000-4000-8000-0000000000f1'), 'L5 volta ao formal com histórico preservado');
select public.t_ok(public.t_try($q$select public.commercial_mark_legacy_contract('00000000-0000-4000-8000-0000000000f1', 'Contrato assinado em papel em 2019, arquivo na pasta 12.', true)$q$,'00000000-0000-4000-8000-0000000000a3') = '', 'L6 contrato antigo com observações');
select public.t_ok(public.t_try($q$select public.commercial_restore_contract_formalization('00000000-0000-4000-8000-0000000000f1', 'Voltar ao formal para testar dispensa na sequência.', true)$q$,'00000000-0000-4000-8000-0000000000a3') = '', 'L6 restaurar');
select public.t_ok(public.t_try($q$select public.commercial_waive_contract('00000000-0000-4000-8000-0000000000f1', 'Dispensa continua funcionando como antes da mudança.', true)$q$,'00000000-0000-4000-8000-0000000000a3') = '', 'L7 dispensa (opção existente) preservada');
select public.t_ok(public.t_try($q$select public.commercial_mark_legacy_contract('00000000-0000-4000-8000-0000000000f1', null, true)$q$,'00000000-0000-4000-8000-0000000000a3') = '23505', 'L7 contrato antigo não sobrescreve dispensa');
insert into public.commercial_sales(id, client_id) values ('00000000-0000-4000-8000-0000000000e2', (select id from public.clients where cpf='52998224725'));
insert into public.commercial_contract_packages(id, commercial_sale_id, client_id) values ('00000000-0000-4000-8000-0000000000f2','00000000-0000-4000-8000-0000000000e2',(select id from public.clients where cpf='52998224725'));
insert into public.commercial_contract_services(package_id, service_channel, service_title, starts_on, ends_on, service_scope) values ('00000000-0000-4000-8000-0000000000f2','newspaper','Jornal',current_date,current_date+30,'Anúncio');
insert into public.commercial_contract_documents(package_id) values ('00000000-0000-4000-8000-0000000000f2');
select public.t_ok(public.t_try($q$select public.commercial_mark_legacy_contract('00000000-0000-4000-8000-0000000000f2', null, true)$q$,'00000000-0000-4000-8000-0000000000a3') = '23514', 'L8 contrato já emitido é preservado (recusa)');

select count(*) filter (where ok) || '/' || count(*) || ' OK' as resultado from public.t_result;
