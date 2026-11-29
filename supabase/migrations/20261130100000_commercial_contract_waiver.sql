-- Dispensa de formalização contratual comercial (exceção explícita, justificada, auditável e reversível).
--
-- Reaproveita o pacote de contratação existente (commercial_contract_packages) e a identidade de cada serviço
-- (commercial_contract_services): NÃO cria outra venda, outro serviço, outro cadastro nem outro financeiro.
-- Dispensar a formalização NÃO cancela venda, serviços, recebíveis, histórico nem autorização operacional;
-- apenas registra que aquele conjunto de serviços prossegue SEM documento formal, por decisão de quem tem
-- autoridade de revisão, com motivo, responsável, data e hora.
--
--  * Só para contratação que AINDA NÃO tem documento emitido (nunca altera contrato emitido/assinado).
--  * Não é possível dispensar com aprovação jurídica ativa: reabra a aprovação antes (fluxo existente).
--  * Exige permissão de revisão (publicidade/contratos_revisar), confirmação explícita e justificativa (20-1000).
--  * Enquanto dispensada, a contratação não segue para revisão nem emite documento; "restaurar" volta ao
--    fluxo formal (também com justificativa e registrada). O histórico de eventos é imutável.
--  * Nenhum dado existente é alterado: venda antiga continua sem dispensa (default 'formal').

alter table public.commercial_contract_packages
  add column if not exists formalization text not null default 'formal',
  add column if not exists waived_by uuid references public.profiles(id) on delete restrict,
  add column if not exists waived_at timestamptz,
  add column if not exists waiver_reason text;

alter table public.commercial_contract_packages
  add constraint commercial_package_formalization_check check (formalization in ('formal','waived')),
  add constraint commercial_package_waiver_consistent check (
    (formalization = 'waived' and waived_by is not null and waived_at is not null
      and length(btrim(waiver_reason)) between 20 and 1000)
    or (formalization = 'formal' and waived_by is null and waived_at is null and waiver_reason is null)
  );

-- Histórico imutável: a dispensa e a eventual restauração permanecem mesmo que o estado volte a 'formal'.
create table public.commercial_contract_waiver_events (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.commercial_contract_packages(id) on delete restrict,
  event_type text not null check (event_type in ('waived','restored')),
  reason text not null check (length(btrim(reason)) between 20 and 1000),
  actor_id uuid not null references public.profiles(id) on delete restrict,
  occurred_at timestamptz not null default now()
);
create index commercial_contract_waiver_events_package_idx
  on public.commercial_contract_waiver_events(package_id, occurred_at);
alter table public.commercial_contract_waiver_events enable row level security;
revoke all on public.commercial_contract_waiver_events from public, anon, authenticated;
grant select on public.commercial_contract_waiver_events to authenticated;
create policy commercial_contract_waiver_events_read
  on public.commercial_contract_waiver_events for select to authenticated
  using (public.staff_can_module_action('publicidade','contratos_revisar')
         or public.staff_can_module_action('publicidade','contratos_preparar')
         or public.staff_can_see_module('financeiro'));

create or replace function public.guard_commercial_waiver_events_immutable()
returns trigger language plpgsql set search_path='' as $$
begin
  raise exception 'Histórico de dispensa de contrato é imutável.' using errcode = '42501';
end $$;
create trigger commercial_waiver_events_immutable
  before update or delete on public.commercial_contract_waiver_events
  for each row execute function public.guard_commercial_waiver_events_immutable();

-- Os campos de dispensa só mudam pelas funções abaixo; nunca por UPDATE direto.
create or replace function public.guard_commercial_contract_waiver()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op = 'INSERT' then
    if new.formalization <> 'formal' or new.waived_by is not null
       or new.waived_at is not null or new.waiver_reason is not null then
      raise exception 'A dispensa de contrato só pode ser registrada pela ação própria.' using errcode = '42501';
    end if;
    return new;
  end if;
  if (new.formalization, new.waived_by, new.waived_at, new.waiver_reason)
     is distinct from (old.formalization, old.waived_by, old.waived_at, old.waiver_reason)
     and coalesce(current_setting('ir.commercial_waiver_rpc', true), '') <> 'on' then
    raise exception 'A dispensa de contrato só pode ser alterada pela ação própria.' using errcode = '42501';
  end if;
  if new.formalization = 'waived' and new.status <> 'draft' then
    raise exception 'Contratação com formalização dispensada não segue para revisão jurídica.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger commercial_contract_waiver_guard
  before insert or update on public.commercial_contract_packages
  for each row execute function public.guard_commercial_contract_waiver();

-- Nenhum documento formal pode ser emitido enquanto a formalização estiver dispensada.
create or replace function public.guard_commercial_documents_not_waived()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (select 1 from public.commercial_contract_packages p
             where p.id = new.package_id and p.formalization = 'waived') then
    raise exception 'Formalização dispensada: restaure o contrato formal antes de emitir documentos.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger commercial_documents_waiver_guard
  before insert on public.commercial_contract_documents
  for each row execute function public.guard_commercial_documents_not_waived();

create or replace function public.commercial_waive_contract(p_package uuid, p_reason text, p_confirm boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_pkg record;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '42501'; end if;
  if not public.staff_can_module_action('publicidade','contratos_revisar') then
    raise exception 'Sem autorização para dispensar a formalização do contrato.' using errcode = '42501';
  end if;
  if p_confirm is not true then
    raise exception 'Confirme expressamente a dispensa do contrato.' using errcode = '22023';
  end if;
  if length(v_reason) not between 20 and 1000 then
    raise exception 'Informe a justificativa da dispensa (20 a 1000 caracteres).' using errcode = '23514';
  end if;
  select * into v_pkg from public.commercial_contract_packages where id = p_package for update;
  if not found then raise exception 'Contratação não encontrada.' using errcode = 'P0002'; end if;
  if v_pkg.formalization = 'waived' then
    raise exception 'A formalização desta contratação já está dispensada.' using errcode = '23505';
  end if;
  if v_pkg.status = 'legal_approved' then
    raise exception 'Há aprovação jurídica ativa. Reabra a aprovação antes de dispensar o contrato.' using errcode = '23514';
  end if;
  if exists (select 1 from public.commercial_contract_documents d where d.package_id = v_pkg.id)
     or exists (select 1 from public.commercial_contract_addenda a where a.package_id = v_pkg.id) then
    raise exception 'Já existe documento emitido: um contrato emitido não pode ser dispensado.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.commercial_contract_services s where s.package_id = v_pkg.id)
     or exists (
       select 1 from public.commercial_contract_services s
       where s.package_id = v_pkg.id
         and (s.starts_on is null or s.ends_on is null
              or nullif(btrim(coalesce(s.service_scope, '')), '') is null
              or (s.service_channel in ('led_panel','equipment_rental')
                  and nullif(btrim(coalesce(s.service_location, '')), '') is null))
     ) then
    raise exception 'Preencha início, término, objeto e local obrigatório de cada serviço antes de dispensar o contrato.' using errcode = '23514';
  end if;
  perform set_config('ir.commercial_waiver_rpc', 'on', true);
  update public.commercial_contract_packages
     set status = 'draft', formalization = 'waived', waived_by = v_actor, waived_at = now(),
         waiver_reason = v_reason, updated_at = now()
   where id = v_pkg.id;
  perform set_config('ir.commercial_waiver_rpc', '', true);
  insert into public.commercial_contract_waiver_events(package_id, event_type, reason, actor_id)
  values (v_pkg.id, 'waived', v_reason, v_actor);
end $$;

create or replace function public.commercial_restore_contract_formalization(p_package uuid, p_reason text, p_confirm boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_pkg record;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '42501'; end if;
  if not public.staff_can_module_action('publicidade','contratos_revisar') then
    raise exception 'Sem autorização para restaurar a formalização do contrato.' using errcode = '42501';
  end if;
  if p_confirm is not true then
    raise exception 'Confirme expressamente a restauração do fluxo formal.' using errcode = '22023';
  end if;
  if length(v_reason) not between 20 and 1000 then
    raise exception 'Informe a justificativa (20 a 1000 caracteres).' using errcode = '23514';
  end if;
  select * into v_pkg from public.commercial_contract_packages where id = p_package for update;
  if not found then raise exception 'Contratação não encontrada.' using errcode = 'P0002'; end if;
  if v_pkg.formalization <> 'waived' then
    raise exception 'Esta contratação não está com a formalização dispensada.' using errcode = '23514';
  end if;
  perform set_config('ir.commercial_waiver_rpc', 'on', true);
  update public.commercial_contract_packages
     set formalization = 'formal', waived_by = null, waived_at = null, waiver_reason = null, updated_at = now()
   where id = v_pkg.id;
  perform set_config('ir.commercial_waiver_rpc', '', true);
  insert into public.commercial_contract_waiver_events(package_id, event_type, reason, actor_id)
  values (v_pkg.id, 'restored', v_reason, v_actor);
end $$;

revoke all on function public.commercial_waive_contract(uuid, text, boolean) from public, anon;
revoke all on function public.commercial_restore_contract_formalization(uuid, text, boolean) from public, anon;
grant execute on function public.commercial_waive_contract(uuid, text, boolean) to authenticated;
grant execute on function public.commercial_restore_contract_formalization(uuid, text, boolean) to authenticated;

-- Identificação posterior: quais serviços têm contrato formal e quais tiveram a formalização dispensada.
-- security_invoker: respeita a RLS de quem consulta (não amplia acesso).
create view public.commercial_contract_service_formalization
with (security_invoker = true) as
select
  s.id as service_id, s.package_id, p.commercial_sale_id as sale_id, p.client_id,
  s.service_channel, s.service_title,
  case
    when p.formalization = 'waived' then 'waived'
    when exists (select 1 from public.commercial_contract_documents d
                 where d.package_id = p.id and d.addendum_id is null) then 'document_issued'
    else 'in_preparation'
  end as formalization_status,
  p.status as package_status, p.waived_by, p.waived_at, p.waiver_reason
from public.commercial_contract_services s
join public.commercial_contract_packages p on p.id = s.package_id;
revoke all on public.commercial_contract_service_formalization from public, anon;
grant select on public.commercial_contract_service_formalization to authenticated;

comment on column public.commercial_contract_packages.formalization is
  'formal (padrão) ou waived: serviços prosseguem sem documento formal por decisão justificada; não cancela venda, serviços nem financeiro.';
