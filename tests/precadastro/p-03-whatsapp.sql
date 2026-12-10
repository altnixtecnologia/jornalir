-- Envio do link do pré-cadastro pela API oficial (20261215101000). Depois de p-01 e p-02. Dados fictícios; nenhuma
-- chamada à Meta (o envio é simulado pelo registro do resultado).
-- a1 = equipe com clientes_editar; a2 = equipe sem clientes_editar.
select public.t_ok(public.t_try($q$insert into public.t_vars select 'w1', public.create_client_pre_registration('Contato WhatsApp','48977776666',null)::text$q$,'00000000-0000-4000-8000-0000000000a1') = '', 'W0 pré-cadastro para envio');

-- W1 permissão
select public.t_ok(public.t_try(format($q$select public.begin_client_pre_registration_whatsapp(%L, gen_random_uuid())$q$,(select v from public.t_vars where k='w1')),'00000000-0000-4000-8000-0000000000a2') = '42501', 'W1 sem clientes_editar não envia');
select public.t_ok(public.t_try(format($q$select public.begin_client_pre_registration_whatsapp(%L, gen_random_uuid())$q$,(select v from public.t_vars where k='w1')), null, 'anon') <> '', 'W1 anônimo não envia');

-- W2 reserva: link novo, só hash, 72 h, estado "sending"
insert into public.t_vars values ('r1', gen_random_uuid()::text);
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 'b1', public.begin_client_pre_registration_whatsapp(%L, %L)::text$q$,(select v from public.t_vars where k='w1'),(select v from public.t_vars where k='r1')),'00000000-0000-4000-8000-0000000000a1') = '', 'W2 reserva do envio');
select public.t_ok((select (v::jsonb->>'token') ~ '^[0-9a-f]{64}$' and (v::jsonb->>'replay')::boolean = false and v::jsonb->>'whatsapp' = '48977776666' from public.t_vars where k='b1'), 'W2 token devolvido uma vez e destino gravado');
select public.t_ok((select whatsapp_status='sending' and status='pending' and expires_at between now()+interval '71 hours' and now()+interval '73 hours'
  and token_sha256 = encode(extensions.digest((select v::jsonb->>'token' from public.t_vars where k='b1'),'sha256'),'hex')
  from public.client_completion_tokens where id=(select (v::jsonb->>'token_id')::uuid from public.t_vars where k='b1')), 'W2 só hash, 72 h, em andamento');

-- W3 mesmo pedido (duplo clique): nenhuma nova reserva nem novo link
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 'b1r', public.begin_client_pre_registration_whatsapp(%L, %L)::text$q$,(select v from public.t_vars where k='w1'),(select v from public.t_vars where k='r1')),'00000000-0000-4000-8000-0000000000a1') = '', 'W3 repetição aceita sem efeito');
select public.t_ok((select (v::jsonb->>'replay')::boolean and v::jsonb->>'token' is null from public.t_vars where k='b1r'), 'W3 repetição não devolve token');
select public.t_ok((select count(*)=1 from public.client_completion_tokens where client_id=(select v::uuid from public.t_vars where k='w1')), 'W3 um único link');

-- W4 outro pedido enquanto o primeiro está em andamento: recusado
select public.t_ok(public.t_try(format($q$select public.begin_client_pre_registration_whatsapp(%L, gen_random_uuid())$q$,(select v from public.t_vars where k='w1')),'00000000-0000-4000-8000-0000000000a1') = '55P03', 'W4 envio concorrente recusado');

-- W5 resultado incerto: registrado; novo envio exige confirmação explícita
select public.t_ok(public.t_try(format($q$select public.finish_client_pre_registration_whatsapp(%L, %L, 'uncertain', null, 'timeout')$q$,(select v::jsonb->>'token_id' from public.t_vars where k='b1'),(select v from public.t_vars where k='r1')),'00000000-0000-4000-8000-0000000000a1') = '', 'W5 incerto registrado');
select public.t_ok(public.t_try(format($q$select public.finish_client_pre_registration_whatsapp(%L, %L, 'accepted', 'wamid.X', null)$q$,(select v::jsonb->>'token_id' from public.t_vars where k='b1'),(select v from public.t_vars where k='r1')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'W5 resultado não é sobrescrito');
select public.t_ok(public.t_try(format($q$select public.begin_client_pre_registration_whatsapp(%L, gen_random_uuid())$q$,(select v from public.t_vars where k='w1')),'00000000-0000-4000-8000-0000000000a1') = '55000', 'W5 sem confirmação não reenvia após incerto');

-- W6 com confirmação: link anterior revogado, novo envio aceito
insert into public.t_vars values ('r2', gen_random_uuid()::text);
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 'b2', public.begin_client_pre_registration_whatsapp(%L, %L, true)::text$q$,(select v from public.t_vars where k='w1'),(select v from public.t_vars where k='r2')),'00000000-0000-4000-8000-0000000000a1') = '', 'W6 reenvio confirmado após incerto');
select public.t_ok((select status='revoked' from public.client_completion_tokens where id=(select (v::jsonb->>'token_id')::uuid from public.t_vars where k='b1')), 'W6 link anterior revogado');
select public.t_ok(public.t_try(format($q$select public.finish_client_pre_registration_whatsapp(%L, %L, 'accepted', null, null)$q$,(select v::jsonb->>'token_id' from public.t_vars where k='b2'),(select v from public.t_vars where k='r2')),'00000000-0000-4000-8000-0000000000a1') = '22023', 'W6 aceito exige identificador da Meta');
select public.t_ok(public.t_try(format($q$select public.finish_client_pre_registration_whatsapp(%L, %L, 'accepted', 'wamid.TESTE', null)$q$,(select v::jsonb->>'token_id' from public.t_vars where k='b2'),(select v from public.t_vars where k='r2')),'00000000-0000-4000-8000-0000000000a1') = '', 'W6 aceito registrado');
select public.t_ok(public.t_try(format($q$select public.finish_client_pre_registration_whatsapp(%L, gen_random_uuid(), 'failed', null, 'x')$q$,(select v::jsonb->>'token_id' from public.t_vars where k='b2')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'W6 pedido errado não altera resultado');

-- W7 falha da Meta: registrada; novo envio liberado sem confirmação extra (nada foi aceito)
insert into public.t_vars values ('r3', gen_random_uuid()::text);
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 'b3', public.begin_client_pre_registration_whatsapp(%L, %L)::text$q$,(select v from public.t_vars where k='w1'),(select v from public.t_vars where k='r3')),'00000000-0000-4000-8000-0000000000a1') = '', 'W7 novo envio após aceito');
select public.t_ok(public.t_try(format($q$select public.finish_client_pre_registration_whatsapp(%L, %L, 'failed', null, 'Meta 131026')$q$,(select v::jsonb->>'token_id' from public.t_vars where k='b3'),(select v from public.t_vars where k='r3')),'00000000-0000-4000-8000-0000000000a1') = '', 'W7 falha registrada');
insert into public.t_vars values ('r4', gen_random_uuid()::text);
select public.t_ok(public.t_try(format($q$insert into public.t_vars select 'b4', public.begin_client_pre_registration_whatsapp(%L, %L)::text$q$,(select v from public.t_vars where k='w1'),(select v from public.t_vars where k='r4')),'00000000-0000-4000-8000-0000000000a1') = '', 'W7 após falha o envio é permitido');
select public.t_ok(public.t_try(format($q$select public.finish_client_pre_registration_whatsapp(%L, %L, 'accepted', 'wamid.TESTE2', null)$q$,(select v::jsonb->>'token_id' from public.t_vars where k='b4'),(select v from public.t_vars where k='r4')),'00000000-0000-4000-8000-0000000000a1') = '', 'W7 aceito registrado');

-- W8 auditoria e restrições
select public.t_ok((select count(*) >= 6 from public.audit_events where entity_id=(select v::uuid from public.t_vars where k='w1') and action like 'client_pre_registration_whatsapp_%'), 'W8 auditoria de início e resultado');
select public.t_ok(public.t_try($q$update public.client_completion_tokens set whatsapp_status='accepted' where whatsapp_status is null$q$, null, 'postgres') <> '', 'W8 estado sem pedido é recusado pela restrição');
select public.t_ok(not exists(select 1 from public.client_completion_tokens where purpose='complement' and whatsapp_status is not null), 'W8 link de complemento intocado');

-- W9 após o cliente preencher, não se envia mais link
select public.t_ok(public.t_try(format($q$update public.client_pre_registrations set stage='aguardando_conferencia' where client_id=%L$q$,(select v from public.t_vars where k='w1')), null, 'postgres') = '', 'W9 (preparo) estágio de conferência');
select public.t_ok(public.t_try(format($q$select public.begin_client_pre_registration_whatsapp(%L, gen_random_uuid(), true)$q$,(select v from public.t_vars where k='w1')),'00000000-0000-4000-8000-0000000000a1') = '23514', 'W9 sem envio depois do preenchimento');

select count(*) filter (where ok) || '/' || count(*) || ' OK' as resultado from public.t_result;
