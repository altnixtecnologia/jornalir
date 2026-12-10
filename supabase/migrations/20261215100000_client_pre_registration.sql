-- Pré-cadastro de clientes (06/12/2026). Preparada localmente, NÃO aplicada em produção.
--
-- Uma opção ADICIONAL ao cadastro tradicional, exclusiva do Jornal IR:
--  * a equipe registra nome/identificação provisória, WhatsApp e observações internas;
--  * o próprio cliente completa os dados por link individual (o mesmo mecanismo de
--    client_completion_tokens: token só em hash, validade de 72 h, um link ativo por cliente, revogável);
--  * os dados enviados pelo cliente ficam em conferência e só entram no cadastro oficial após a aprovação
--    interna; o ID do cliente (public.clients.id) é o MESMO do início ao fim.
--
-- Restrições atuais do cadastro mestre conferidas em produção (06/12/2026, leitura): cpf e cnpj já aceitam nulo,
-- `clients_identity_by_kind` exige apenas o tipo e o nome correspondente, e cpf/cnpj são únicos quando
-- preenchidos. O pré-cadastro nasce como pessoa física com o nome provisório e SEM documento: nenhum CPF/CNPJ
-- fictício e nenhuma validação existente enfraquecida.
--
-- Enquanto o pré-cadastro não estiver concluído, o banco recusa contratação, venda, assinatura, cobranças,
-- recebíveis, créditos, NFS-e, contratos externos/institucionais, vínculo operacional e liberação para o
-- Informativo/Platform (guarda única abaixo). Nada é gerado automaticamente.
--
-- Rollback: supabase/rollback/20261215100000_client_pre_registration.rollback.sql

-- 1. Finalidade do link (reaproveita client_completion_tokens; o padrão continua 'complement').
alter table public.client_completion_tokens
  add column if not exists purpose text not null default 'complement';
alter table public.client_completion_tokens
  drop constraint if exists client_completion_tokens_purpose_check;
alter table public.client_completion_tokens
  add constraint client_completion_tokens_purpose_check check (purpose in ('complement', 'pre_registration'));
-- O link de pré-cadastro não usa código de verificação: a conclusão não exige usuário verificado.
-- A regra original continua valendo integralmente para a complementação.
alter table public.client_completion_tokens
  drop constraint if exists client_completion_tokens_verified_fields;
alter table public.client_completion_tokens
  add constraint client_completion_tokens_verified_fields check (
    purpose <> 'complement'
    or (status not in ('verified', 'completed'))
    or (verified_user_id is not null and verified_at is not null)
  );
comment on column public.client_completion_tokens.purpose is
  'complement: complementação com verificação de canal (fluxo original). pre_registration: preenchimento do pré-cadastro, sem leitura de dados existentes; os dados vão para conferência interna.';

-- A verificação por código pertence somente à complementação.
create or replace function public.verify_client_completion_channel(
  p_token_sha256 text,
  p_auth_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row record;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Somente serviço.' using errcode = '42501';
  end if;
  select id, status, expires_at, purpose into v_row
    from public.client_completion_tokens
    where token_sha256 = p_token_sha256
    for update;
  if not found or v_row.purpose <> 'complement' or v_row.status <> 'pending' or v_row.expires_at <= now() then
    raise exception 'Link indisponível ou já utilizado.' using errcode = '23514';
  end if;

  update public.client_completion_tokens
    set status = 'verified', verified_user_id = p_auth_user_id, verified_at = now()
    where id = v_row.id;
end;
$$;
revoke all on function public.verify_client_completion_channel(text, uuid) from public, anon, authenticated;
grant execute on function public.verify_client_completion_channel(text, uuid) to service_role;

-- 2. Situação do pré-cadastro (satélite de clients; não duplica o cadastro).
create table public.client_pre_registrations (
  client_id uuid primary key references public.clients (id) on delete restrict,
  stage text not null default 'pre_cadastro'
    check (stage in ('pre_cadastro', 'aguardando_preenchimento', 'aguardando_conferencia', 'completo')),
  internal_notes text check (internal_notes is null or char_length(internal_notes) <= 2000),
  submitted_data jsonb check (submitted_data is null or jsonb_typeof(submitted_data) = 'object'),
  submitted_at timestamptz,
  duplicate_client_id uuid references public.clients (id) on delete restrict,
  reviewed_by uuid references public.profiles (id) on delete restrict,
  reviewed_at timestamptz,
  created_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_pre_registrations_review_pair check ((stage = 'completo') = (reviewed_at is not null and reviewed_by is not null)),
  constraint client_pre_registrations_not_self_duplicate check (duplicate_client_id is distinct from client_id),
  constraint client_pre_registrations_submission_pair check ((submitted_data is null) = (submitted_at is null))
);
create index client_pre_registrations_open_idx on public.client_pre_registrations (stage, created_at desc)
  where stage <> 'completo';
comment on table public.client_pre_registrations is
  'Pré-cadastro: estágios pre_cadastro → aguardando_preenchimento → aguardando_conferencia → completo. O cliente (public.clients) mantém o mesmo ID. Dados enviados pelo cliente ficam em submitted_data até a conferência interna. Escrita somente pelas funções abaixo.';
comment on column public.client_pre_registrations.internal_notes is 'Observações internas. Nunca exibidas na página pública.';
comment on column public.client_pre_registrations.duplicate_client_id is 'Cadastro oficial com o mesmo CPF/CNPJ informado pelo cliente: encaminha para conferência; nada é mesclado automaticamente.';

alter table public.client_pre_registrations enable row level security;
revoke all on public.client_pre_registrations from public, anon, authenticated;
grant select on public.client_pre_registrations to authenticated;
create policy client_pre_registrations_select_staff on public.client_pre_registrations
  for select to authenticated
  using (public.is_active_staff() and public.staff_can_see_module('clientes'));

-- 3. Guarda única: pré-cadastro em aberto não contrata, não cobra, não libera serviço nem integração.
create or replace function public.client_pre_registration_pending(p_client uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.client_pre_registrations r
    where r.client_id = p_client and r.stage <> 'completo'
  );
$$;
revoke all on function public.client_pre_registration_pending(uuid) from public, anon;
grant execute on function public.client_pre_registration_pending(uuid) to authenticated, service_role;

create or replace function public.guard_client_pre_registration_pending()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
  v_client uuid := nullif(v_row->>'client_id', '')::uuid;
begin
  if v_client is null then return new; end if;
  -- Nas tabelas de permissão, só a liberação (enabled = true) é recusada; revogar continua possível.
  if v_row ? 'enabled' and not coalesce((v_row->>'enabled')::boolean, false) then return new; end if;
  if public.client_pre_registration_pending(v_client) then
    raise exception 'Pré-cadastro em conferência: conclua o cadastro antes de contratar, cobrar ou liberar serviços.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

do $guards$
declare
  v_table text;
  v_name text;
begin
  foreach v_table in array array[
    'public.commercial_sales', 'public.commercial_contract_packages', 'public.subscriptions',
    'public.receivables', 'public.payment_charges', 'public.client_credits',
    'public.external_contract_records', 'public.institutional_contracts', 'public.nfse_drafts',
    'public.altnix_client_write_grants', 'altnix_operational.service_binding'
  ] loop
    if to_regclass(v_table) is not null then
      v_name := 'zz_pre_registration_guard_' || replace(split_part(v_table, '.', 2), '.', '_');
      execute format('drop trigger if exists %I on %s', v_name, v_table);
      execute format('create trigger %I before insert or update of client_id on %s for each row execute function public.guard_client_pre_registration_pending()', v_name, v_table);
    end if;
  end loop;
  foreach v_table in array array['public.client_digital_export_permissions', 'public.client_platform_export_permissions'] loop
    if to_regclass(v_table) is not null then
      v_name := 'zz_pre_registration_guard_' || split_part(v_table, '.', 2);
      execute format('drop trigger if exists %I on %s', v_name, v_table);
      execute format('create trigger %I before insert or update on %s for each row execute function public.guard_client_pre_registration_pending()', v_name, v_table);
    end if;
  end loop;
end
$guards$;

-- Identidade (tipo e documento) de um pré-cadastro em aberto só muda pela conferência.
create or replace function public.guard_clients_pre_registration_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.kind, new.cpf, new.cnpj) is distinct from (old.kind, old.cpf, old.cnpj)
     and coalesce(current_setting('ir.pre_registration_review', true), '') <> 'on'
     and public.client_pre_registration_pending(old.id) then
    raise exception 'Pré-cadastro em aberto: tipo e CPF/CNPJ são definidos na conferência do pré-cadastro.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists clients_pre_registration_identity_guard on public.clients;
create trigger clients_pre_registration_identity_guard
  before update of kind, cpf, cnpj on public.clients
  for each row execute function public.guard_clients_pre_registration_identity();

-- 4. Validação comum dos dados (cliente e conferência). Só campos permitidos; nada comercial.
create or replace function public.client_pre_registration_clean(p_data jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_allowed text[] := array[
    'kind','full_name','company_name','trade_name','cpf','cnpj','birth_date','founding_date','responsible_name',
    'email','phone_primary','whatsapp','address_zip','address_street','address_number','address_complement',
    'address_neighborhood','address_city','address_state'
  ];
  v_key text;
  v_out jsonb := '{}'::jsonb;
  v_value text;
  v_kind text;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Dados inválidos.' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_data) loop
    if not (v_key = any(v_allowed)) then
      raise exception 'Campo não permitido: %', v_key using errcode = '22023';
    end if;
    if jsonb_typeof(p_data->v_key) not in ('string', 'null') then
      raise exception 'Campo inválido: %', v_key using errcode = '22023';
    end if;
    v_value := nullif(btrim(coalesce(p_data->>v_key, '')), '');
    if v_value is not null then
      if char_length(v_value) > 200 or v_value ~ '[[:cntrl:]]' then
        raise exception 'Campo inválido: %', v_key using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_key, v_value);
    end if;
  end loop;

  v_kind := v_out->>'kind';
  if v_kind = 'individual' then
    v_out := v_out || jsonb_build_object('cpf', regexp_replace(coalesce(v_out->>'cpf', ''), '[^0-9]', '', 'g'));
    if coalesce(v_out->>'full_name', '') = '' or char_length(v_out->>'full_name') < 3 then
      raise exception 'Informe o nome completo.' using errcode = '22023';
    end if;
    if (v_out->>'cpf') !~ '^[0-9]{11}$' or (v_out->>'cpf') ~ '^(.)\1{10}$' then
      raise exception 'Informe um CPF válido.' using errcode = '22023';
    end if;
    if v_out ?| array['company_name','trade_name','cnpj','founding_date','responsible_name'] then
      raise exception 'Pessoa física não possui dados de empresa.' using errcode = '22023';
    end if;
  elsif v_kind = 'company' then
    v_out := v_out || jsonb_build_object('cnpj', regexp_replace(upper(coalesce(v_out->>'cnpj', '')), '[^A-Z0-9]', '', 'g'));
    if coalesce(v_out->>'company_name', '') = '' or char_length(v_out->>'company_name') < 2 then
      raise exception 'Informe a razão social.' using errcode = '22023';
    end if;
    if (v_out->>'cnpj') !~ '^[A-Z0-9]{12}[0-9]{2}$' or (v_out->>'cnpj') ~ '^(.)\1{13}$' then
      raise exception 'Informe um CNPJ válido.' using errcode = '22023';
    end if;
    if v_out ?| array['full_name','cpf','birth_date'] then
      raise exception 'Empresa não possui dados de pessoa física.' using errcode = '22023';
    end if;
  else
    raise exception 'Informe se o cadastro é de pessoa física ou empresa.' using errcode = '22023';
  end if;

  if v_out ? 'birth_date' and ((v_out->>'birth_date') !~ '^\d{4}-\d{2}-\d{2}$' or (v_out->>'birth_date')::date > current_date) then
    raise exception 'Data de nascimento inválida.' using errcode = '22023';
  end if;
  if v_out ? 'founding_date' and ((v_out->>'founding_date') !~ '^\d{4}-\d{2}-\d{2}$' or (v_out->>'founding_date')::date > current_date) then
    raise exception 'Data de fundação inválida.' using errcode = '22023';
  end if;
  if coalesce(v_out->>'email', '') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Informe um e-mail válido.' using errcode = '22023';
  end if;
  v_out := v_out || jsonb_build_object('email', lower(v_out->>'email'));
  foreach v_key in array array['phone_primary','whatsapp'] loop
    if v_out ? v_key then
      v_value := regexp_replace(v_out->>v_key, '[^0-9]', '', 'g');
      if v_value ~ '^55[0-9]{10,11}$' then v_value := substr(v_value, 3); end if;
      if v_value !~ '^[1-9][0-9]{9,10}$' then
        raise exception 'Telefone inválido.' using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_key, v_value);
    end if;
  end loop;
  if v_out ? 'address_zip' then
    v_value := regexp_replace(v_out->>'address_zip', '[^0-9]', '', 'g');
    if v_value !~ '^[0-9]{8}$' then raise exception 'CEP inválido.' using errcode = '22023'; end if;
    v_out := v_out || jsonb_build_object('address_zip', v_value);
  end if;
  if v_out ? 'address_state' then
    v_out := v_out || jsonb_build_object('address_state', upper(v_out->>'address_state'));
    if (v_out->>'address_state') !~ '^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$' then
      raise exception 'UF inválida.' using errcode = '22023';
    end if;
  end if;
  return v_out;
end;
$$;
revoke all on function public.client_pre_registration_clean(jsonb) from public, anon;
grant execute on function public.client_pre_registration_clean(jsonb) to authenticated, service_role;

create or replace function public.client_pre_registration_normalize_whatsapp(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when v ~ '^55[0-9]{10,11}$' then substr(v, 3)
    when v ~ '^[1-9][0-9]{9,10}$' then v
    else null
  end
  from (select regexp_replace(coalesce(p_value, ''), '[^0-9]', '', 'g') as v) s;
$$;

-- 5. Ações da equipe.
create or replace function public.create_client_pre_registration(p_name text, p_whatsapp text, p_notes text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_whatsapp text := public.client_pre_registration_normalize_whatsapp(p_whatsapp);
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_id uuid;
begin
  if v_actor is null or not public.is_active_staff() or not public.staff_can_module_action('clientes', 'clientes_criar') then
    raise exception 'Sem permissão para criar pré-cadastro.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 160 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Informe o nome ou uma identificação provisória (2 a 160 caracteres).' using errcode = '22023';
  end if;
  if v_whatsapp is null then
    raise exception 'Informe um WhatsApp válido com DDD.' using errcode = '22023';
  end if;
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'Observações internas: até 2000 caracteres.' using errcode = '22023';
  end if;
  insert into public.clients (kind, status, full_name, whatsapp)
  values ('individual', 'inactive', v_name, v_whatsapp)
  returning id into v_id;
  insert into public.client_pre_registrations (client_id, stage, internal_notes, created_by)
  values (v_id, 'pre_cadastro', v_notes, v_actor);
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'client', v_id, 'client_pre_registration_created', jsonb_build_object('stage', 'pre_cadastro'));
  return v_id;
end;
$$;

create or replace function public.update_client_pre_registration(p_client uuid, p_name text, p_whatsapp text, p_notes text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reg record;
  v_name text := btrim(coalesce(p_name, ''));
  v_whatsapp text := public.client_pre_registration_normalize_whatsapp(p_whatsapp);
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  if v_actor is null or not public.is_active_staff() or not public.staff_can_module_action('clientes', 'clientes_editar') then
    raise exception 'Sem permissão para editar o pré-cadastro.' using errcode = '42501';
  end if;
  select * into v_reg from public.client_pre_registrations where client_id = p_client for update;
  if not found or v_reg.stage = 'completo' then
    raise exception 'Pré-cadastro não encontrado ou já concluído.' using errcode = 'P0002';
  end if;
  if char_length(v_name) not between 2 and 160 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Informe o nome ou uma identificação provisória (2 a 160 caracteres).' using errcode = '22023';
  end if;
  if v_whatsapp is null then raise exception 'Informe um WhatsApp válido com DDD.' using errcode = '22023'; end if;
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'Observações internas: até 2000 caracteres.' using errcode = '22023';
  end if;
  update public.clients set full_name = v_name, whatsapp = v_whatsapp
   where id = p_client and kind = 'individual' and cpf is null;
  update public.client_pre_registrations set internal_notes = v_notes, updated_at = now() where client_id = p_client;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'client', p_client, 'client_pre_registration_updated', jsonb_build_object('stage', v_reg.stage));
end;
$$;

-- Gera (ou reenvia) o link. Revoga qualquer link ativo anterior. Retorna o token em claro UMA vez.
create or replace function public.generate_client_pre_registration_link(p_client uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reg record;
  v_whatsapp text;
  v_token text;
  v_resend boolean;
begin
  if v_actor is null or not public.is_active_staff() or not public.staff_can_module_action('clientes', 'clientes_editar') then
    raise exception 'Sem permissão para enviar o link do pré-cadastro.' using errcode = '42501';
  end if;
  select * into v_reg from public.client_pre_registrations where client_id = p_client for update;
  if not found or v_reg.stage not in ('pre_cadastro', 'aguardando_preenchimento') then
    raise exception 'O link só pode ser enviado antes do preenchimento pelo cliente.' using errcode = '23514';
  end if;
  select public.client_pre_registration_normalize_whatsapp(c.whatsapp) into v_whatsapp from public.clients c where c.id = p_client;
  if v_whatsapp is null then raise exception 'Cadastre um WhatsApp válido antes de enviar o link.' using errcode = '23514'; end if;
  v_resend := exists (select 1 from public.client_completion_tokens t where t.client_id = p_client and t.purpose = 'pre_registration');
  update public.client_completion_tokens set status = 'revoked', revoked_at = now()
   where client_id = p_client and status in ('pending', 'verified');
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.client_completion_tokens (client_id, channel, channel_value, token_sha256, expires_at, created_by, purpose)
  values (p_client, 'whatsapp', v_whatsapp, encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '72 hours', v_actor, 'pre_registration');
  update public.client_pre_registrations set stage = 'aguardando_preenchimento', updated_at = now() where client_id = p_client;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'client', p_client, case when v_resend then 'client_pre_registration_link_resent' else 'client_pre_registration_link_created' end,
          jsonb_build_object('expires_in_hours', 72));
  return v_token;
end;
$$;

create or replace function public.revoke_client_pre_registration_link(p_client uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reg record;
begin
  if v_actor is null or not public.is_active_staff() or not public.staff_can_module_action('clientes', 'clientes_editar') then
    raise exception 'Sem permissão para revogar o link.' using errcode = '42501';
  end if;
  select * into v_reg from public.client_pre_registrations where client_id = p_client for update;
  if not found then raise exception 'Pré-cadastro não encontrado.' using errcode = 'P0002'; end if;
  update public.client_completion_tokens set status = 'revoked', revoked_at = now()
   where client_id = p_client and purpose = 'pre_registration' and status in ('pending', 'verified');
  if v_reg.stage = 'aguardando_preenchimento' then
    update public.client_pre_registrations set stage = 'pre_cadastro', updated_at = now() where client_id = p_client;
  end if;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'client', p_client, 'client_pre_registration_link_revoked', '{}'::jsonb);
end;
$$;

-- 6. Envio pelo cliente (página pública, via camada de serviço). Uso único; os dados vão para conferência.
create or replace function public.submit_client_pre_registration(p_token_sha256 text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token record;
  v_reg record;
  v_clean jsonb;
  v_duplicate uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Somente serviço.' using errcode = '42501';
  end if;
  if coalesce(p_token_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Link indisponível.' using errcode = '23514';
  end if;
  select id, client_id, status, expires_at, purpose into v_token
    from public.client_completion_tokens where token_sha256 = p_token_sha256 for update;
  if not found or v_token.purpose <> 'pre_registration' or v_token.status <> 'pending' or v_token.expires_at <= now() then
    raise exception 'Link indisponível, expirado ou já utilizado.' using errcode = '23514';
  end if;
  select * into v_reg from public.client_pre_registrations where client_id = v_token.client_id for update;
  if not found or v_reg.stage <> 'aguardando_preenchimento' then
    raise exception 'Link indisponível, expirado ou já utilizado.' using errcode = '23514';
  end if;
  v_clean := public.client_pre_registration_clean(p_data);
  select c.id into v_duplicate from public.clients c
   where c.id <> v_token.client_id
     and ((v_clean->>'kind' = 'individual' and c.cpf = v_clean->>'cpf')
       or (v_clean->>'kind' = 'company' and c.cnpj = v_clean->>'cnpj'))
   limit 1;
  update public.client_pre_registrations
     set submitted_data = v_clean, submitted_at = now(), duplicate_client_id = v_duplicate,
         stage = 'aguardando_conferencia', updated_at = now()
   where client_id = v_token.client_id;
  update public.client_completion_tokens set status = 'completed', completed_at = now() where id = v_token.id;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (null, 'client', v_token.client_id, 'client_pre_registration_submitted',
          jsonb_build_object('origin', 'link', 'possible_duplicate', v_duplicate is not null));
  -- Aviso interno pela infraestrutura existente (sininho/notificações). Sem dados pessoais no texto.
  insert into public.admin_notifications (kind, title, message, href, entity_type, entity_id, event_key)
  values ('system', 'Pré-cadastro preenchido pelo cliente',
          case when v_duplicate is null
            then 'Os dados enviados aguardam conferência interna.'
            else 'Os dados enviados aguardam conferência: o CPF/CNPJ informado já existe em outro cadastro.' end,
          '/sistema/clientes/' || v_token.client_id::text, 'client', v_token.client_id,
          'client_pre_registration_submitted:' || v_token.id::text)
  on conflict (event_key) do nothing;
end;
$$;

-- 7. Conferência e aprovação interna (também serve para "completar manualmente"). Mantém o mesmo ID.
create or replace function public.approve_client_pre_registration(p_client uuid, p_data jsonb, p_confirm boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reg record;
  v_clean jsonb;
  v_duplicate uuid;
  v_individual boolean;
begin
  if v_actor is null or not public.is_active_staff() or not public.staff_can_module_action('clientes', 'clientes_editar') then
    raise exception 'Sem permissão para concluir o pré-cadastro.' using errcode = '42501';
  end if;
  if p_confirm is not true then
    raise exception 'Confirme a conferência dos dados antes de concluir.' using errcode = '22023';
  end if;
  select * into v_reg from public.client_pre_registrations where client_id = p_client for update;
  if not found or v_reg.stage = 'completo' then
    raise exception 'Pré-cadastro não encontrado ou já concluído.' using errcode = 'P0002';
  end if;
  v_clean := public.client_pre_registration_clean(p_data);
  v_individual := v_clean->>'kind' = 'individual';
  select c.id into v_duplicate from public.clients c
   where c.id <> p_client
     and ((v_individual and c.cpf = v_clean->>'cpf') or (not v_individual and c.cnpj = v_clean->>'cnpj'))
   limit 1;
  if v_duplicate is not null then
    raise exception 'Este CPF/CNPJ já pertence a outro cadastro. Confira o cadastro existente; nada foi alterado.'
      using errcode = '23505', detail = v_duplicate::text;
  end if;

  perform set_config('ir.pre_registration_review', 'on', true);
  update public.clients set
    kind = v_clean->>'kind',
    full_name = case when v_individual then v_clean->>'full_name' end,
    cpf = case when v_individual then v_clean->>'cpf' end,
    birth_date = case when v_individual then (v_clean->>'birth_date')::date end,
    company_name = case when not v_individual then v_clean->>'company_name' end,
    trade_name = case when not v_individual then v_clean->>'trade_name' end,
    cnpj = case when not v_individual then v_clean->>'cnpj' end,
    founding_date = case when not v_individual then (v_clean->>'founding_date')::date end,
    responsible_name = case when not v_individual then v_clean->>'responsible_name' end,
    email = v_clean->>'email',
    phone_primary = coalesce(v_clean->>'phone_primary', phone_primary),
    whatsapp = coalesce(v_clean->>'whatsapp', whatsapp),
    address_zip = coalesce(v_clean->>'address_zip', address_zip),
    address_street = coalesce(v_clean->>'address_street', address_street),
    address_number = coalesce(v_clean->>'address_number', address_number),
    address_complement = coalesce(v_clean->>'address_complement', address_complement),
    address_neighborhood = coalesce(v_clean->>'address_neighborhood', address_neighborhood),
    address_city = coalesce(v_clean->>'address_city', address_city),
    address_state = coalesce(v_clean->>'address_state', address_state),
    status = 'active'
  where id = p_client;
  perform set_config('ir.pre_registration_review', '', true);

  update public.client_completion_tokens set status = 'revoked', revoked_at = now()
   where client_id = p_client and purpose = 'pre_registration' and status in ('pending', 'verified');
  update public.client_pre_registrations
     set stage = 'completo', reviewed_by = v_actor, reviewed_at = now(), duplicate_client_id = null, updated_at = now()
   where client_id = p_client;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'client', p_client, 'client_pre_registration_approved',
          jsonb_build_object('from_stage', v_reg.stage, 'kind', v_clean->>'kind', 'client_submitted', v_reg.submitted_at is not null));
end;
$$;

revoke all on function public.create_client_pre_registration(text, text, text) from public, anon;
revoke all on function public.update_client_pre_registration(uuid, text, text, text) from public, anon;
revoke all on function public.generate_client_pre_registration_link(uuid) from public, anon;
revoke all on function public.revoke_client_pre_registration_link(uuid) from public, anon;
revoke all on function public.approve_client_pre_registration(uuid, jsonb, boolean) from public, anon;
revoke all on function public.submit_client_pre_registration(text, jsonb) from public, anon, authenticated;
revoke all on function public.client_pre_registration_normalize_whatsapp(text) from public, anon;
grant execute on function public.create_client_pre_registration(text, text, text) to authenticated;
grant execute on function public.update_client_pre_registration(uuid, text, text, text) to authenticated;
grant execute on function public.generate_client_pre_registration_link(uuid) to authenticated;
grant execute on function public.revoke_client_pre_registration_link(uuid) to authenticated;
grant execute on function public.approve_client_pre_registration(uuid, jsonb, boolean) to authenticated;
grant execute on function public.submit_client_pre_registration(text, jsonb) to service_role;
grant execute on function public.client_pre_registration_normalize_whatsapp(text) to authenticated, service_role;
