-- Registro central de contratos assinados/elaborados fora do sistema (assinador próprio, Gov.br, cartório ou documento
-- externo), para contratos comerciais e institucionais. Preparada localmente, NÃO aplicada em produção.
--
-- O Jornal IR é o repositório central: o PDF original fica no bucket privado já existente (contract-documents) e aqui
-- ficam apenas os metadados verificáveis (hash, tamanho, data de assinatura, vigência, partes). O registro é APPEND-ONLY:
-- nenhuma atualização/remoção; uma correção cria novo registro e marca o anterior como substituído (histórico preservado).
-- origin_system/origin_reference preparam o vínculo com contratos manuais já existentes no Platform SEM copiar, mover,
-- sobrescrever ou apagar documentos reais. Não cria cobrança, serviço, licença nem altera a formalização da contratação.

create table public.external_contract_records (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('commercial','institutional')),
  client_id uuid not null references public.clients(id) on delete restrict,
  commercial_sale_id uuid references public.commercial_sales(id) on delete restrict,
  institutional_contract_id uuid references public.institutional_contracts(id) on delete restrict,
  signature_method text not null check (signature_method in ('own_signer','govbr','notary','external_document')),
  signed_on date not null,
  valid_from date,
  valid_until date,
  parties jsonb not null check (jsonb_typeof(parties) = 'array' and jsonb_array_length(parties) between 1 and 20),
  document_path text not null unique check (char_length(document_path) between 10 and 300),
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer not null check (size_bytes between 1 and 15728640),
  original_filename text check (original_filename is null or char_length(original_filename) <= 200),
  origin_system text not null default 'jornalir' check (origin_system in ('jornalir','altnix_platform')),
  origin_reference text check (origin_reference is null or char_length(origin_reference) between 1 and 120),
  notes text check (notes is null or char_length(notes) <= 1000),
  registered_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  superseded_at timestamptz,
  superseded_by uuid references public.external_contract_records(id),
  constraint external_contract_target check (
    (scope = 'commercial' and commercial_sale_id is not null and institutional_contract_id is null)
    or (scope = 'institutional' and institutional_contract_id is not null and commercial_sale_id is null)),
  constraint external_contract_validity check (valid_until is null or valid_from is null or valid_until >= valid_from),
  constraint external_contract_supersede_pair check ((superseded_at is null) = (superseded_by is null)),
  constraint external_contract_origin_ref check (origin_system = 'jornalir' or origin_reference is not null)
);
comment on table public.external_contract_records is
  'Contratos externos (assinador próprio, Gov.br, cartório, documento externo) centralizados no Jornal IR. Append-only: correção = novo registro que substitui o anterior; nunca UPDATE/DELETE de conteúdo.';
create unique index external_contract_origin_unique on public.external_contract_records (origin_system, origin_reference)
  where origin_reference is not null and superseded_at is null;
create index external_contract_client_idx on public.external_contract_records (client_id, created_at desc);
create index external_contract_sale_idx on public.external_contract_records (commercial_sale_id) where commercial_sale_id is not null;
create index external_contract_inst_idx on public.external_contract_records (institutional_contract_id) where institutional_contract_id is not null;

-- Imutabilidade: só o vínculo de substituição pode ser preenchido (uma vez); nada é apagado.
create function public.guard_external_contract_records()
returns trigger language plpgsql set search_path = '' as $g$
begin
  if tg_op = 'DELETE' then raise exception 'Registros de contrato externo não podem ser apagados.' using errcode = '42501'; end if;
  if old.superseded_at is not null
     or (to_jsonb(new) - 'superseded_at' - 'superseded_by') is distinct from (to_jsonb(old) - 'superseded_at' - 'superseded_by') then
    raise exception 'Registros de contrato externo são imutáveis (apenas a substituição pode ser registrada).' using errcode = '42501';
  end if;
  return new;
end;$g$;
create trigger external_contract_records_guard before update or delete on public.external_contract_records
  for each row execute function public.guard_external_contract_records();

alter table public.external_contract_records enable row level security;
revoke all on public.external_contract_records from public, anon, authenticated;
grant select on public.external_contract_records to authenticated;
create policy external_contract_records_read on public.external_contract_records for select to authenticated
  using (public.is_active_admin_or_owner() or public.staff_can_module_action('publicidade', 'contratos_preparar'));

create function public.register_external_contract(
  p_scope text, p_client uuid, p_sale uuid, p_institutional uuid, p_method text, p_signed_on date,
  p_valid_from date, p_valid_until date, p_parties jsonb, p_path text, p_sha256 text, p_size integer, p_filename text,
  p_origin_system text, p_origin_reference text, p_notes text, p_replaces uuid)
returns uuid language plpgsql security definer set search_path = '' as $reg$
declare
  v_actor uuid := auth.uid(); v_id uuid; v_old record; v_party jsonb;
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '42501'; end if;
  if not (public.is_active_admin_or_owner() or public.staff_can_module_action('publicidade', 'contratos_preparar')) then
    raise exception 'Sem autorização para registrar contrato externo.' using errcode = '42501';
  end if;
  if p_signed_on is null or p_signed_on > current_date then
    raise exception 'A data de assinatura é obrigatória e não pode ser futura.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_parties) is distinct from 'array' then raise exception 'Partes inválidas.' using errcode = '22023'; end if;
  for v_party in select * from jsonb_array_elements(p_parties) loop
    if jsonb_typeof(v_party) <> 'object' or length(btrim(coalesce(v_party->>'name',''))) not between 2 and 160
       or length(btrim(coalesce(v_party->>'role',''))) not between 2 and 60 then
      raise exception 'Cada parte exige nome e papel.' using errcode = '22023';
    end if;
  end loop;
  if p_scope = 'commercial' then
    perform 1 from public.commercial_sales s where s.id = p_sale and s.client_id = p_client;
    if not found then raise exception 'Venda não pertence ao cliente informado.' using errcode = '22023'; end if;
  elsif p_scope = 'institutional' then
    perform 1 from public.institutional_contracts c where c.id = p_institutional and c.client_id = p_client;
    if not found then raise exception 'Contrato institucional não pertence ao cliente informado.' using errcode = '22023'; end if;
  else
    raise exception 'Escopo inválido.' using errcode = '22023';
  end if;
  if p_replaces is not null then
    select * into v_old from public.external_contract_records where id = p_replaces for update;
    if not found or v_old.superseded_at is not null or v_old.client_id <> p_client or v_old.scope <> p_scope
       or v_old.commercial_sale_id is distinct from p_sale or v_old.institutional_contract_id is distinct from p_institutional then
      raise exception 'Registro a substituir inválido ou já substituído.' using errcode = '22023';
    end if;
  end if;
  insert into public.external_contract_records(scope, client_id, commercial_sale_id, institutional_contract_id, signature_method, signed_on,
    valid_from, valid_until, parties, document_path, document_sha256, size_bytes, original_filename, origin_system, origin_reference, notes, registered_by)
  values (p_scope, p_client, p_sale, p_institutional, p_method, p_signed_on, p_valid_from, p_valid_until, p_parties, p_path, p_sha256, p_size,
    p_filename, coalesce(p_origin_system, 'jornalir'), nullif(btrim(coalesce(p_origin_reference, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''), v_actor)
  returning id into v_id;
  if p_replaces is not null then
    update public.external_contract_records set superseded_at = now(), superseded_by = v_id where id = p_replaces;
  end if;
  return v_id;
end;$reg$;
revoke all on function public.register_external_contract(text, uuid, uuid, uuid, text, date, date, date, jsonb, text, text, integer, text, text, text, text, uuid) from public, anon;
grant execute on function public.register_external_contract(text, uuid, uuid, uuid, text, date, date, date, jsonb, text, text, integer, text, text, text, text, uuid) to authenticated;

-- Consulta de metadados por cliente e sistema (somente service_role; o PDF nunca sai por aqui).
create function public.external_contracts_for_system(p_client uuid, p_system text)
returns table(id uuid, scope text, commercial_sale_id uuid, institutional_contract_id uuid, signature_method text, signed_on date,
  valid_from date, valid_until date, parties jsonb, document_sha256 text, size_bytes integer, origin_system text, created_at timestamptz, superseded boolean)
language plpgsql stable security invoker set search_path = '' as $q$
begin
  if p_system not in ('altnix_informativo','altnix_platform') then return; end if;
  -- só clientes disponibilizados para ESTE sistema (cada sistema vê apenas os seus)
  if p_system = 'altnix_informativo' then
    perform 1 from public.client_digital_export_permissions e where e.client_id = p_client and e.enabled;
  else
    perform 1 from public.client_platform_export_permissions e where e.client_id = p_client and e.enabled;
  end if;
  if not found then return; end if;
  return query
  select r.id, r.scope, r.commercial_sale_id, r.institutional_contract_id, r.signature_method, r.signed_on, r.valid_from, r.valid_until,
         r.parties, r.document_sha256, r.size_bytes, r.origin_system, r.created_at, (r.superseded_at is not null)
    from public.external_contract_records r where r.client_id = p_client
   order by r.created_at desc limit 100;
end;$q$;
revoke all on function public.external_contracts_for_system(uuid, text) from public, anon, authenticated;
grant execute on function public.external_contracts_for_system(uuid, text) to service_role;
