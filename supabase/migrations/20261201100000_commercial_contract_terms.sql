-- Condições contratuais comerciais (01/12/2026). PREPARADA E VERSIONADA; NÃO aplicada em produção.
--
-- 1) commercial_contract_default_terms: PADRÕES administrativos definidos pelo proprietário. Alteráveis só por
--    administrador/proprietário (RLS) e auditados. Valem apenas para contratações FUTURAS.
-- 2) commercial_contract_package_terms: condições EFETIVAMENTE ACORDADAS em cada contratação (snapshot gravado na
--    etapa de revisão). Os documentos usam só este snapshot; mudar os padrões depois nunca altera um contrato existente.
--    Após sair do rascunho, ou com documento emitido, o snapshot é imutável (trigger).
-- Não cria cron, polling, cobrança, envio nem toca em suspensão/financeiro. Não modifica contratos existentes.

create table public.commercial_contract_default_terms (
  singleton boolean primary key default true check (singleton),
  late_fee_percent numeric(5,2) not null default 0 check (late_fee_percent between 0 and 100),
  monthly_interest_percent numeric(5,2) not null default 0 check (monthly_interest_percent between 0 and 100),
  suspension_grace_days integer not null default 10 check (suspension_grace_days between 0 and 30),
  cancellation_notice_days integer not null default 30 check (cancellation_notice_days between 0 and 365),
  material_lead_hours integer not null default 48 check (material_lead_hours between 0 and 720),
  jurisdiction text not null default 'Santa Rosa do Sul – SC' check (length(btrim(jurisdiction)) between 1 and 200),
  auto_renewal boolean not null default false,
  unavailability_compensation text not null default 'compensação proporcional ao período de indisponibilidade, na forma acordada entre as partes e sem prejuízo dos direitos do CONTRATANTE previstos em lei'
    check (length(btrim(unavailability_compensation)) between 1 and 1000),
  partial_cancellation_rule text not null default 'o valor é recalculado conforme as condições previamente acordadas entre as partes, constantes da cláusula 2 e da proposta comercial, mantendo-se os serviços não cancelados'
    check (length(btrim(partial_cancellation_rule)) between 1 and 1000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.commercial_contract_default_terms (singleton) values (true) on conflict do nothing;

alter table public.commercial_contract_default_terms enable row level security;
revoke all on public.commercial_contract_default_terms from public, anon;
grant select, update on public.commercial_contract_default_terms to authenticated;
create policy commercial_default_terms_admin_select on public.commercial_contract_default_terms
  for select to authenticated using (public.is_active_admin_or_owner());
create policy commercial_default_terms_admin_update on public.commercial_contract_default_terms
  for update to authenticated using (public.is_active_admin_or_owner()) with check (public.is_active_admin_or_owner());

create or replace function public.audit_commercial_default_terms()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_changed text[];
begin
  select coalesce(array_agg(n.key order by n.key), '{}') into v_changed
  from jsonb_each(to_jsonb(new)) n
  where n.key not in ('updated_at', 'updated_by') and n.value is distinct from to_jsonb(old)->n.key;
  if coalesce(array_length(v_changed, 1), 0) = 0 then return new; end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (auth.uid(), 'commercial_contract_default_terms', '00000000-0000-0000-0000-000000000002'::uuid, 'update',
          jsonb_build_object('changed_columns', to_jsonb(v_changed),
                             'previous', (select jsonb_object_agg(k, to_jsonb(old)->k) from unnest(v_changed) k where k not in ('unavailability_compensation','partial_cancellation_rule','jurisdiction')),
                             'current', (select jsonb_object_agg(k, to_jsonb(new)->k) from unnest(v_changed) k where k not in ('unavailability_compensation','partial_cancellation_rule','jurisdiction'))));
  return new;
end $$;
revoke all on function public.audit_commercial_default_terms() from public, anon, authenticated;
create trigger commercial_default_terms_audit before update on public.commercial_contract_default_terms
  for each row execute function public.audit_commercial_default_terms();

-- Leitura estreita para quem prepara/revisa contratos (mesma regra da CONTRATADA). Somente leitura.
create or replace function public.get_commercial_contract_default_terms()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not (
    public.is_active_admin_or_owner()
    or public.staff_can_module_action('publicidade', 'contratos_preparar')
    or public.staff_can_module_action('publicidade', 'contratos_revisar')
  ) then
    raise exception 'Sem permissao para consultar as condicoes contratuais padrao.' using errcode = '42501';
  end if;
  select to_jsonb(t) - 'singleton' - 'updated_by' into v from public.commercial_contract_default_terms t where t.singleton;
  return v;
end $$;
revoke all on function public.get_commercial_contract_default_terms() from public, anon;
grant execute on function public.get_commercial_contract_default_terms() to authenticated;

create table public.commercial_contract_package_terms (
  package_id uuid primary key references public.commercial_contract_packages(id) on delete cascade,
  terms jsonb not null check (jsonb_typeof(terms) = 'object'),
  confirmed_by uuid references auth.users(id) on delete set null,
  confirmed_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check ((confirmed_at is null) = (confirmed_by is null))
);
alter table public.commercial_contract_package_terms enable row level security;
revoke all on public.commercial_contract_package_terms from public, anon, authenticated;
-- Sem policies: leitura e gravação somente pelas funções abaixo.

create or replace function public.guard_commercial_package_terms_frozen()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  select status into v_status from public.commercial_contract_packages where id = old.package_id;
  if v_status is distinct from 'draft'
     or exists (select 1 from public.commercial_contract_documents d where d.package_id = old.package_id)
     or exists (select 1 from public.commercial_contract_addenda a where a.package_id = old.package_id) then
    raise exception 'As condicoes acordadas nao podem ser alteradas depois da revisao ou da emissao; use aditivo.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.guard_commercial_package_terms_frozen() from public, anon, authenticated;
create trigger commercial_package_terms_frozen before update on public.commercial_contract_package_terms
  for each row execute function public.guard_commercial_package_terms_frozen();

create or replace function public.commercial_get_package_terms(p_package uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v record;
begin
  if not (
    public.is_active_admin_or_owner()
    or public.staff_can_module_action('publicidade', 'contratos_preparar')
    or public.staff_can_module_action('publicidade', 'contratos_revisar')
  ) then
    raise exception 'Sem permissao para consultar as condicoes da contratacao.' using errcode = '42501';
  end if;
  select terms, confirmed_at into v from public.commercial_contract_package_terms where package_id = p_package;
  if not found then return null; end if;
  return jsonb_build_object('terms', v.terms, 'confirmedAt', v.confirmed_at);
end $$;
revoke all on function public.commercial_get_package_terms(uuid) from public, anon;
grant execute on function public.commercial_get_package_terms(uuid) to authenticated;

-- Grava (e opcionalmente confirma) as condições acordadas. Só em rascunho, sem documento e sem dispensa.
-- A validação detalhada dos campos é feita na aplicação; aqui ficam os limites que protegem o dado.
create or replace function public.commercial_save_package_terms(p_package uuid, p_terms jsonb, p_confirm boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_pkg record;
  v_n numeric;
  k text;
begin
  if v_actor is null then raise exception 'Autenticacao obrigatoria.' using errcode = '42501'; end if;
  if not (public.is_active_admin_or_owner() or public.staff_can_module_action('publicidade', 'contratos_preparar')) then
    raise exception 'Sem autorizacao para definir as condicoes da contratacao.' using errcode = '42501';
  end if;
  if p_terms is null or jsonb_typeof(p_terms) <> 'object' then
    raise exception 'Condicoes invalidas.' using errcode = '22023';
  end if;
  foreach k in array array['lateFeePercent','monthlyInterestPercent','suspensionGraceDays','cancellationNoticeDays','materialLeadHours'] loop
    if jsonb_typeof(p_terms->k) is distinct from 'number' then
      raise exception 'Condicao % ausente ou invalida.', k using errcode = '22023';
    end if;
  end loop;
  v_n := (p_terms->>'lateFeePercent')::numeric;        if v_n not between 0 and 100 then raise exception 'Multa fora do limite.' using errcode = '23514'; end if;
  v_n := (p_terms->>'monthlyInterestPercent')::numeric; if v_n not between 0 and 100 then raise exception 'Juros fora do limite.' using errcode = '23514'; end if;
  v_n := (p_terms->>'suspensionGraceDays')::numeric;    if v_n not between 0 and 30 or v_n <> trunc(v_n) then raise exception 'Tolerancia fora do limite (0 a 30).' using errcode = '23514'; end if;
  v_n := (p_terms->>'cancellationNoticeDays')::numeric; if v_n not between 0 and 365 or v_n <> trunc(v_n) then raise exception 'Aviso previo fora do limite.' using errcode = '23514'; end if;
  v_n := (p_terms->>'materialLeadHours')::numeric;      if v_n not between 0 and 720 or v_n <> trunc(v_n) then raise exception 'Antecedencia do material fora do limite.' using errcode = '23514'; end if;
  foreach k in array array['jurisdiction','unavailabilityCompensation','partialCancellationRule'] loop
    if jsonb_typeof(p_terms->k) is distinct from 'string' or length(btrim(p_terms->>k)) not between 1 and 1000 then
      raise exception 'Condicao % ausente ou invalida.', k using errcode = '22023';
    end if;
  end loop;
  if jsonb_typeof(p_terms->'autoRenewal') is distinct from 'boolean' then
    raise exception 'Renovacao automatica ausente ou invalida.' using errcode = '22023';
  end if;

  select * into v_pkg from public.commercial_contract_packages where id = p_package for update;
  if not found then raise exception 'Contratacao nao encontrada.' using errcode = 'P0002'; end if;
  if v_pkg.status <> 'draft' then
    raise exception 'As condicoes so podem ser definidas com a contratacao em rascunho.' using errcode = '23514';
  end if;
  if v_pkg.formalization = 'waived' then
    raise exception 'A formalizacao esta dispensada; restaure-a antes de definir condicoes.' using errcode = '23514';
  end if;
  if exists (select 1 from public.commercial_contract_documents d where d.package_id = v_pkg.id) then
    raise exception 'Ja existe documento emitido; use aditivo.' using errcode = '23514';
  end if;

  insert into public.commercial_contract_package_terms as t (package_id, terms, confirmed_by, confirmed_at, updated_by, updated_at)
  values (p_package, p_terms, case when p_confirm then v_actor end, case when p_confirm then now() end, v_actor, now())
  on conflict (package_id) do update
    set terms = excluded.terms, confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_actor, 'commercial_contract_package', p_package,
          case when p_confirm then 'confirm_terms' else 'save_terms' end,
          jsonb_build_object('lateFeePercent', p_terms->'lateFeePercent', 'monthlyInterestPercent', p_terms->'monthlyInterestPercent',
                             'suspensionGraceDays', p_terms->'suspensionGraceDays', 'cancellationNoticeDays', p_terms->'cancellationNoticeDays',
                             'materialLeadHours', p_terms->'materialLeadHours', 'autoRenewal', p_terms->'autoRenewal'));
end $$;
revoke all on function public.commercial_save_package_terms(uuid, jsonb, boolean) from public, anon;
grant execute on function public.commercial_save_package_terms(uuid, jsonb, boolean) to authenticated;

comment on table public.commercial_contract_default_terms is
  'Padroes contratuais definidos pelo proprietario (multa, juros, tolerancia, aviso, material, foro, renovacao, compensacao, cancelamento parcial). Valem para contratacoes futuras; nunca alteram contratos existentes.';
comment on table public.commercial_contract_package_terms is
  'Condicoes efetivamente acordadas em cada contratacao (snapshot). Imutavel apos a revisao/emissao. Independe de mudancas futuras nos padroes.';
