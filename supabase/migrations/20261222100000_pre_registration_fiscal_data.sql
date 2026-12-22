-- 22/12/2026 — Dados fiscais no pré-cadastro (inscrição estadual, inscrição municipal, e-mail fiscal, situação do ICMS e
-- código IBGE do município). Reaproveita as colunas JÁ existentes de public.clients (state_registration, municipal_registration,
-- fiscal_email, icms_status, address_ibge_code); NENHUMA coluna é criada.
-- 1) clients_icms_status_values passa a aceitar também 'pendente_conferencia' (a equipe ainda vai classificar). Valores
--    atuais (contribuinte, isento = contribuinte isento de IE, nao_contribuinte) e todas as linhas existentes continuam válidos.
-- 2) client_pre_registration_clean (recebimento/validação) aceita e valida os campos fiscais. Isento/não contribuinte com
--    inscrição estadual é recusado.
-- 3) approve_client_pre_registration (conferência/aprovação) grava no cadastro definitivo preservando o que já existe
--    (coalesce) e exige IE para contribuinte.
-- submit_client_pre_registration não muda: já usa client_pre_registration_clean.
-- Nada comercial/financeiro é tocado. NÃO aplicada em produção. Rollback: supabase/rollback/20261222100000_pre_registration_fiscal_data.rollback.sql

alter table public.clients drop constraint if exists clients_icms_status_values;
alter table public.clients add constraint clients_icms_status_values
  check (icms_status is null or icms_status in ('contribuinte', 'isento', 'nao_contribuinte', 'pendente_conferencia'));
comment on column public.clients.icms_status is
  'Situação perante o ICMS: contribuinte / isento (contribuinte isento de inscrição estadual) / nao_contribuinte / pendente_conferencia (a equipe ainda vai classificar). Opcional. Nunca vai para a NFS-e (ISSQN).';

create or replace function public.client_pre_registration_clean(p_data jsonb)
 returns jsonb
 language plpgsql
 immutable
 set search_path to ''
as $function$
declare
  v_allowed text[] := array[
    'kind','full_name','company_name','trade_name','cpf','cnpj','birth_date','founding_date','responsible_name',
    'email','phone_primary','whatsapp','address_zip','address_street','address_number','address_complement',
    'address_neighborhood','address_city','address_state',
    'state_registration','municipal_registration','fiscal_email','icms_status','address_ibge_code'
  ];
  v_key text;
  v_out jsonb := '{}'::jsonb;
  v_core jsonb;
  v_value text;
  v_kind text;
  v_count int;
  v_codes text[];
  v_person jsonb;
  v_name text;
  v_birth text;
  v_norm jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_dupkey text;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Dados inválidos.' using errcode = '22023';
  end if;
  v_core := p_data - 'related_people' - 'related_people_authorization';
  for v_key in select jsonb_object_keys(v_core) loop
    if not (v_key = any(v_allowed)) then
      raise exception 'Campo não permitido: %', v_key using errcode = '22023';
    end if;
    if jsonb_typeof(v_core->v_key) not in ('string', 'null') then
      raise exception 'Campo inválido: %', v_key using errcode = '22023';
    end if;
    v_value := nullif(btrim(coalesce(v_core->>v_key, '')), '');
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

  -- Dados fiscais (opcionais no envio; a conferência decide). Situação do ICMS: contribuinte, isento (contribuinte
  -- isento de inscrição estadual), nao_contribuinte ou pendente_conferencia (a equipe ainda vai classificar).
  if v_out ? 'icms_status' and (v_out->>'icms_status') <> all (array['contribuinte','isento','nao_contribuinte','pendente_conferencia']) then
    raise exception 'Situação perante o ICMS inválida.' using errcode = '22023';
  end if;
  if v_out ? 'state_registration' then
    v_value := upper(btrim(regexp_replace(v_out->>'state_registration', '[[:space:]]+', ' ', 'g')));
    if v_value !~ '^[0-9A-Z./ -]{2,30}$' or regexp_replace(v_value, '[^0-9A-Z]', '', 'g') !~ '^[0-9A-Z]{2,20}$' then
      raise exception 'Inscrição estadual inválida.' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('state_registration', v_value);
  end if;
  if v_out ? 'municipal_registration' then
    v_value := upper(btrim(regexp_replace(v_out->>'municipal_registration', '[[:space:]]+', ' ', 'g')));
    if v_value !~ '^[0-9A-Z./ -]{1,30}$' or regexp_replace(v_value, '[^0-9A-Z]', '', 'g') !~ '^[0-9A-Z]{1,15}$' then
      raise exception 'Inscrição municipal inválida (no máximo 15 caracteres, sem contar pontos e traços).' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('municipal_registration', v_value);
  end if;
  if v_out ? 'fiscal_email' then
    if (v_out->>'fiscal_email') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or char_length(v_out->>'fiscal_email') > 80 then
      raise exception 'Informe um e-mail fiscal válido (até 80 caracteres).' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('fiscal_email', lower(v_out->>'fiscal_email'));
  end if;
  if v_out ? 'address_ibge_code' and (v_out->>'address_ibge_code') !~ '^[0-9]{7}$' then
    raise exception 'Código IBGE do município inválido (7 dígitos).' using errcode = '22023';
  end if;
  -- Contribuinte isento de IE não possui inscrição estadual: dado contraditório nunca entra calado. Não contribuinte
  -- PODE ter inscrição estadual (ex.: cadastro mantido); a classificação nunca apaga a inscrição.
  if (v_out->>'icms_status') = 'isento' and v_out ? 'state_registration' then
    raise exception 'Contribuinte isento de inscrição estadual não possui inscrição estadual. Remova a inscrição ou ajuste a situação.' using errcode = '22023';
  end if;

  -- Familiares / pessoas vinculadas (opcional).
  if p_data ? 'related_people' and jsonb_typeof(p_data->'related_people') <> 'null' then
    if jsonb_typeof(p_data->'related_people') <> 'array' then
      raise exception 'Lista de pessoas inválida.' using errcode = '22023';
    end if;
    v_count := jsonb_array_length(p_data->'related_people');
    if v_count > 20 then
      raise exception 'Informe no máximo 20 pessoas.' using errcode = '22023';
    end if;
    if v_count > 0 then
      if (p_data->'related_people_authorization') is distinct from 'true'::jsonb then
        raise exception 'Confirme a autorização para informar os dados dessas pessoas.' using errcode = '22023';
      end if;
      v_codes := case when v_kind = 'individual'
        then array['conjuge','filho','pai','mae','irmao','avo','neto','outro_familiar']
        else array['responsavel','socio','colaborador','outro'] end;
      for v_person in select value from jsonb_array_elements(p_data->'related_people') loop
        if jsonb_typeof(v_person) <> 'object'
           or exists (select 1 from jsonb_object_keys(v_person) k where k <> all (array['name','relationship','birth_date']))
           or jsonb_typeof(v_person->'name') is distinct from 'string'
           or jsonb_typeof(v_person->'relationship') is distinct from 'string'
           or jsonb_typeof(v_person->'birth_date') is distinct from 'string' then
          raise exception 'Pessoa informada inválida.' using errcode = '22023';
        end if;
        v_name := btrim(regexp_replace(v_person->>'name', '[[:space:]]+', ' ', 'g'));
        if char_length(v_name) not between 2 and 160 or v_name ~ '[[:cntrl:]]' then
          raise exception 'Informe o nome completo de cada pessoa (2 a 160 caracteres).' using errcode = '22023';
        end if;
        if not ((v_person->>'relationship') = any(v_codes)) then
          raise exception 'Vínculo inválido para %.', v_name using errcode = '22023';
        end if;
        v_birth := v_person->>'birth_date';
        begin
          if v_birth !~ '^\d{4}-\d{2}-\d{2}$' or to_char(v_birth::date, 'YYYY-MM-DD') <> v_birth
             or v_birth::date > current_date or substr(v_birth, 1, 4)::int < 1900 then
            raise exception 'invalid';
          end if;
        exception when others then
          raise exception 'Data de nascimento inválida para %.', v_name using errcode = '22023';
        end;
        v_dupkey := lower(v_name) || '|' || v_birth;
        if v_dupkey = any(v_seen) then
          raise exception '% foi informado mais de uma vez com a mesma data.', v_name using errcode = '22023';
        end if;
        v_seen := v_seen || v_dupkey;
        v_norm := v_norm || jsonb_build_array(jsonb_build_object(
          'name', v_name, 'relationship', v_person->>'relationship', 'birth_date', v_birth));
      end loop;
      v_out := v_out || jsonb_build_object('related_people', v_norm, 'related_people_authorization', true);
    end if;
  end if;
  return v_out;
end;
$function$;

create or replace function public.approve_client_pre_registration(p_client uuid, p_data jsonb, p_confirm boolean)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_reg record;
  v_clean jsonb;
  v_duplicate uuid;
  v_individual boolean;
  v_person jsonb;
  v_name text;
  v_birth date;
  v_label text;
  v_minor boolean;
  v_integrated int := 0;
  v_skipped int := 0;
  v_people_count int := 0;
  v_did boolean;
  v_minors_out int := 0;
  v_current record;
  v_ie text;
  v_icms text;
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

  -- Dados fiscais: o que a conferência não informa preserva o cadastro atual (nunca apaga). Resultado final coerente:
  -- contribuinte exige inscrição estadual; isento não pode ter inscrição estadual informada agora (não contribuinte pode).
  select state_registration, icms_status into v_current from public.clients where id = p_client;
  v_ie := coalesce(v_clean->>'state_registration', v_current.state_registration);
  v_icms := coalesce(v_clean->>'icms_status', v_current.icms_status);
  if v_icms = 'contribuinte' and nullif(btrim(coalesce(v_ie, '')), '') is null then
    raise exception 'Contribuinte do ICMS exige a inscrição estadual. Informe a inscrição ou marque a situação como pendente de conferência.'
      using errcode = '22023';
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
    state_registration = coalesce(v_clean->>'state_registration', state_registration),
    municipal_registration = coalesce(v_clean->>'municipal_registration', municipal_registration),
    fiscal_email = coalesce(v_clean->>'fiscal_email', fiscal_email),
    icms_status = coalesce(v_clean->>'icms_status', icms_status),
    address_ibge_code = coalesce(v_clean->>'address_ibge_code', address_ibge_code),
    status = 'active'
  where id = p_client;
  perform set_config('ir.pre_registration_review', '', true);

  -- Familiares / pessoas vinculadas conferidos pela equipe: vão para o cadastro existente do MESMO cliente.
  -- Consentimento editorial pendente e sem publicação; duplicidades são ignoradas (nunca duplicam nem falham a conclusão).
  if jsonb_typeof(v_clean->'related_people') = 'array' then
    v_people_count := jsonb_array_length(v_clean->'related_people');
    for v_person in select value from jsonb_array_elements(v_clean->'related_people') loop
      v_name := v_person->>'name';
      v_birth := (v_person->>'birth_date')::date;
      if v_individual then
        if exists (
          select 1 from public.birthday_entries b
          where b.source_client_id is null and b.active and b.group_client_id = p_client
            and b.birth_month = extract(month from v_birth)::int and b.birth_day = extract(day from v_birth)::int
            and lower(regexp_replace(btrim(b.display_name), '[[:space:]]+', ' ', 'g')) = lower(v_name)
        ) then
          v_skipped := v_skipped + 1;
        else
          v_label := case v_person->>'relationship'
            when 'conjuge' then 'Cônjuge ou companheiro(a)' when 'filho' then 'Filho(a)' when 'pai' then 'Pai'
            when 'mae' then 'Mãe' when 'irmao' then 'Irmão(ã)' when 'avo' then 'Avô ou avó'
            when 'neto' then 'Neto(a)' else 'Outro familiar' end;
          v_minor := extract(year from age(current_date, v_birth)) < 18;
          insert into public.birthday_entries (
            group_client_id, origin, display_name, relationship, birth_month, birth_day,
            consent_status, publish_in_print, is_minor, guardian_name, notes
          ) values (
            p_client, 'familiar', v_name, v_label, extract(month from v_birth)::int, extract(day from v_birth)::int,
            'pending', false, v_minor, case when v_minor then v_clean->>'full_name' end,
            'Informado pelo titular no pré-cadastro; publicação depende de autorização própria.'
          );
          v_integrated := v_integrated + 1;
        end if;
      else
        -- Empresa: a pessoa entra no cadastro de pessoas vinculadas (já exibido na ficha) e, se for maior de idade, também
        -- no módulo Aniversariantes (origem familiar, grupo = a própria empresa), sem consentimento e sem publicação.
        -- Menores de 18 anos vinculados a empresa ficam só em pessoas vinculadas: o módulo exige responsável legal.
        v_did := false;
        v_minor := extract(year from age(current_date, v_birth)) < 18;
        if not exists (
          select 1 from public.client_related_persons r
          where r.client_id = p_client and r.active and r.role_type = v_person->>'relationship'
            and lower(regexp_replace(btrim(r.full_name), '[[:space:]]+', ' ', 'g')) = lower(v_name)
        ) then
          insert into public.client_related_persons (client_id, full_name, role_type, birth_month, birth_day, notes)
          values (p_client, v_name, v_person->>'relationship', extract(month from v_birth)::int, extract(day from v_birth)::int,
                  'Informado no pré-cadastro.');
          v_did := true;
        else
          -- Vínculo já existente sem data: completa dia e mês, sem tocar em mais nada.
          update public.client_related_persons r set birth_month = extract(month from v_birth)::int, birth_day = extract(day from v_birth)::int
          where r.client_id = p_client and r.active and r.role_type = v_person->>'relationship' and r.birth_month is null
            and lower(regexp_replace(btrim(r.full_name), '[[:space:]]+', ' ', 'g')) = lower(v_name);
        end if;
        if v_minor then
          v_minors_out := v_minors_out + 1;
        elsif not exists (
          select 1 from public.birthday_entries b
          where b.source_client_id is null and b.active and b.group_client_id = p_client
            and b.birth_month = extract(month from v_birth)::int and b.birth_day = extract(day from v_birth)::int
            and lower(regexp_replace(btrim(b.display_name), '[[:space:]]+', ' ', 'g')) = lower(v_name)
        ) then
          v_label := case v_person->>'relationship'
            when 'responsavel' then 'Responsável' when 'socio' then 'Sócio(a)' when 'colaborador' then 'Colaborador(a)' else 'Outro' end;
          insert into public.birthday_entries (
            group_client_id, origin, display_name, relationship, birth_month, birth_day,
            consent_status, publish_in_print, is_minor, notes
          ) values (
            p_client, 'familiar', v_name, v_label, extract(month from v_birth)::int, extract(day from v_birth)::int,
            'pending', false, false,
            'Informado pelo titular no pré-cadastro; publicação depende de autorização própria.'
          );
          v_did := true;
        end if;
        if v_did then v_integrated := v_integrated + 1; else v_skipped := v_skipped + 1; end if;
      end if;
    end loop;
    if v_integrated > 0 and v_individual then
      update public.clients set family_members_confirmed_empty = false where id = p_client;
    end if;
  end if;

  update public.client_completion_tokens set status = 'revoked', revoked_at = now()
   where client_id = p_client and purpose = 'pre_registration' and status in ('pending', 'verified');
  -- A lista enviada (com a data completa) não permanece no pré-cadastro concluído: o que vale está nas tabelas de destino.
  update public.client_pre_registrations
     set stage = 'completo', reviewed_by = v_actor, reviewed_at = now(), duplicate_client_id = null, updated_at = now(),
         submitted_data = case when submitted_data is null then null
                               else submitted_data - 'related_people' - 'related_people_authorization' end
   where client_id = p_client;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'client', p_client, 'client_pre_registration_approved',
          jsonb_build_object('from_stage', v_reg.stage, 'kind', v_clean->>'kind', 'client_submitted', v_reg.submitted_at is not null,
                             'fiscal_data_informed', v_clean ?| array['state_registration','municipal_registration','fiscal_email','icms_status'],
                             'icms_status', v_icms,
                             'related_people_informed', v_people_count, 'related_people_integrated', v_integrated,
                             'related_people_duplicates_skipped', v_skipped, 'related_people_minors_not_in_birthdays', v_minors_out,
                             'related_people_authorization', coalesce((v_clean->>'related_people_authorization')::boolean, false)));
end;
$function$;
