-- Rollback de 20261215130000_pre_registration_related_people.sql (14/12/2026): restaura as definicoes anteriores de\n-- client_pre_registration_clean e approve_client_pre_registration. Nao apaga familiares/pessoas ja integradas.\n-- Registros de pre-cadastro com related_people ja enviados deixam de ser aceitos pela versao antiga (a chave nao e permitida);\n-- remova-a de submitted_data antes, se existir pre-cadastro pendente com a lista.\n\nCREATE OR REPLACE FUNCTION public.approve_client_pre_registration(p_client uuid, p_data jsonb, p_confirm boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.client_pre_registration_clean(p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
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
$function$
;
