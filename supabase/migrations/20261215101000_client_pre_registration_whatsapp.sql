-- Pré-cadastro: envio do link pela API oficial do WhatsApp (06/12/2026). Preparada localmente, NÃO aplicada.
-- Depende de 20261215100000_client_pre_registration.sql.
--
-- O envio é uma ação manual da equipe (sem cron, fila periódica ou nova tentativa automática). O resultado fica no
-- próprio registro do link (client_completion_tokens), no mesmo padrão do convite de assinatura comercial:
--   sending   → reservado, chamada à Meta em andamento;
--   accepted  → a Meta devolveu o identificador da mensagem;
--   failed    → a Meta recusou (a mensagem NÃO foi aceita);
--   uncertain → sem resposta conclusiva; NUNCA se reenvia sozinho. Novo envio só com confirmação explícita.
-- Idempotência: cada abertura do modal gera um request_id; o mesmo request_id nunca dispara duas mensagens, e só
-- um envio por cliente pode estar em andamento. O token continua só como hash; validade, uso único e revogação
-- são os de 20261215100000 (cada envio gera link novo e revoga o anterior).

alter table public.client_completion_tokens
  add column if not exists whatsapp_request_id uuid,
  add column if not exists whatsapp_status text,
  add column if not exists whatsapp_message_id text,
  add column if not exists whatsapp_attempted_at timestamptz,
  add column if not exists whatsapp_finished_at timestamptz,
  add column if not exists whatsapp_error text;

alter table public.client_completion_tokens drop constraint if exists client_completion_tokens_whatsapp_status_check;
alter table public.client_completion_tokens add constraint client_completion_tokens_whatsapp_status_check check (
  (whatsapp_status is null and whatsapp_request_id is null)
  or (purpose = 'pre_registration' and whatsapp_request_id is not null and whatsapp_attempted_at is not null
      and whatsapp_status in ('sending', 'accepted', 'failed', 'uncertain')
      and (whatsapp_message_id is null or length(whatsapp_message_id) between 1 and 200)
      and (whatsapp_error is null or length(whatsapp_error) <= 300))
);
create unique index if not exists client_completion_tokens_whatsapp_request_uq
  on public.client_completion_tokens (whatsapp_request_id) where whatsapp_request_id is not null;

comment on column public.client_completion_tokens.whatsapp_status is
  'Envio do link do pré-cadastro pela API oficial: sending/accepted/failed/uncertain. uncertain nunca é reenviado automaticamente.';

-- Reserva o envio e gera o link (revoga o anterior). Devolve o token UMA vez; o banco guarda só o hash.
create or replace function public.begin_client_pre_registration_whatsapp(p_client uuid, p_request uuid, p_after_uncertain boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_prev record;
  v_last record;
  v_token text;
  v_row record;
begin
  if v_actor is null or not public.is_active_staff() or not public.staff_can_module_action('clientes', 'clientes_editar') then
    raise exception 'Sem permissão para enviar o link do pré-cadastro.' using errcode = '42501';
  end if;
  if p_request is null then raise exception 'Envio sem identificador.' using errcode = '22023'; end if;
  -- Mesmo pedido repetido (duplo clique, nova tentativa da rede): nada é enviado de novo.
  select id, client_id, whatsapp_status into v_prev from public.client_completion_tokens where whatsapp_request_id = p_request;
  if found then
    if v_prev.client_id <> p_client then raise exception 'Envio sem identificador válido.' using errcode = '22023'; end if;
    return jsonb_build_object('replay', true, 'status', v_prev.whatsapp_status, 'token_id', v_prev.id);
  end if;
  perform 1 from public.client_pre_registrations where client_id = p_client for update;
  select id, whatsapp_status, whatsapp_attempted_at into v_last from public.client_completion_tokens
   where client_id = p_client and purpose = 'pre_registration' and whatsapp_status is not null
   order by whatsapp_attempted_at desc limit 1;
  if found and v_last.whatsapp_status = 'sending' and v_last.whatsapp_attempted_at > now() - interval '2 minutes' then
    raise exception 'Já existe um envio em andamento para este cadastro. Aguarde o resultado.' using errcode = '55P03';
  end if;
  if found and v_last.whatsapp_status in ('uncertain', 'sending') and not coalesce(p_after_uncertain, false) then
    raise exception 'O último envio ficou com resultado incerto. Confira no WhatsApp do cliente antes de enviar de novo.' using errcode = '55000';
  end if;
  v_token := public.generate_client_pre_registration_link(p_client);
  update public.client_completion_tokens
     set whatsapp_request_id = p_request, whatsapp_status = 'sending', whatsapp_attempted_at = now()
   where token_sha256 = encode(extensions.digest(v_token, 'sha256'), 'hex')
  returning id, channel_value into v_row;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'client', p_client, 'client_pre_registration_whatsapp_started',
          jsonb_build_object('token_id', v_row.id, 'after_uncertain', coalesce(p_after_uncertain, false)));
  return jsonb_build_object('replay', false, 'status', 'sending', 'token_id', v_row.id, 'token', v_token, 'whatsapp', v_row.channel_value);
end;
$$;

-- Registra o resultado (uma única vez, só a partir de "sending").
create or replace function public.finish_client_pre_registration_whatsapp(
  p_token_id uuid, p_request uuid, p_status text, p_message_id text default null, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_client uuid;
begin
  if v_actor is null or not public.is_active_staff() or not public.staff_can_module_action('clientes', 'clientes_editar') then
    raise exception 'Sem permissão para registrar o envio.' using errcode = '42501';
  end if;
  if p_status not in ('accepted', 'failed', 'uncertain') then raise exception 'Resultado inválido.' using errcode = '22023'; end if;
  if p_status = 'accepted' and (p_message_id is null or btrim(p_message_id) = '') then
    raise exception 'Envio aceito exige o identificador da Meta.' using errcode = '22023';
  end if;
  update public.client_completion_tokens
     set whatsapp_status = p_status,
         whatsapp_message_id = case when p_status = 'accepted' then left(btrim(p_message_id), 200) end,
         whatsapp_error = case when p_status = 'accepted' then null else left(p_error, 300) end,
         whatsapp_finished_at = now()
   where id = p_token_id and whatsapp_request_id = p_request and whatsapp_status = 'sending'
  returning client_id into v_client;
  if v_client is null then raise exception 'Envio não localizado ou já registrado.' using errcode = '23514'; end if;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'client', v_client, 'client_pre_registration_whatsapp_' || p_status, jsonb_build_object('token_id', p_token_id));
end;
$$;

revoke all on function public.begin_client_pre_registration_whatsapp(uuid, uuid, boolean) from public, anon;
revoke all on function public.finish_client_pre_registration_whatsapp(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.begin_client_pre_registration_whatsapp(uuid, uuid, boolean) to authenticated;
grant execute on function public.finish_client_pre_registration_whatsapp(uuid, uuid, text, text, text) to authenticated;
