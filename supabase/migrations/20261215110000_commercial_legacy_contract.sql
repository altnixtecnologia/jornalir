-- "Contrato já existente (antigo)" na formalização da contratação (06/12/2026). Preparada localmente, NÃO aplicada.
--
-- Reaproveita a formalização de 20261130100000 (commercial_contract_packages.formalization, histórico imutável
-- commercial_contract_waiver_events e as mesmas guardas). Acrescenta o estado 'legacy':
--  * reconhece que o cliente já tem contrato assinado anteriormente;
--  * não emite novo contrato nem pede nova assinatura (documentos novos ficam bloqueados, como na dispensa);
--  * observações internas opcionais (até 1000 caracteres);
--  * anexar o documento antigo é OPCIONAL e usa o registro de contratos externos já existente
--    (register_external_contract, signature_method 'external_document'); nada é duplicado;
--  * a venda, os serviços, os recebíveis e todas as obrigações financeiras continuam exatamente iguais.
--    'legacy' NÃO é comodato, cortesia, permuta nem isenção: nenhuma regra financeira lê a formalização.
--
-- Reversível pela ação existente "Restaurar contrato formal" (justificativa obrigatória, registrada).
-- Rollback: supabase/rollback/20261215110000_commercial_legacy_contract.rollback.sql

alter table public.commercial_contract_packages drop constraint if exists commercial_package_formalization_check;
alter table public.commercial_contract_packages
  add constraint commercial_package_formalization_check check (formalization in ('formal', 'waived', 'legacy'));
alter table public.commercial_contract_packages drop constraint if exists commercial_package_waiver_consistent;
alter table public.commercial_contract_packages
  add constraint commercial_package_waiver_consistent check (
    (formalization = 'waived' and waived_by is not null and waived_at is not null
      and length(btrim(waiver_reason)) between 20 and 1000)
    or (formalization = 'legacy' and waived_by is not null and waived_at is not null
      and (waiver_reason is null or length(btrim(waiver_reason)) between 1 and 1000))
    or (formalization = 'formal' and waived_by is null and waived_at is null and waiver_reason is null)
  );
comment on column public.commercial_contract_packages.formalization is
  'formal (padrão); waived: prossegue sem documento por decisão justificada; legacy: contrato antigo já assinado (sem novo documento nem nova assinatura). Nenhum dos estados cancela venda, serviços ou financeiro.';
comment on column public.commercial_contract_packages.waiver_reason is
  'Motivo da dispensa (waived, obrigatório) ou observações internas do contrato antigo (legacy, opcional).';

alter table public.commercial_contract_waiver_events drop constraint if exists commercial_contract_waiver_events_event_type_check;
alter table public.commercial_contract_waiver_events
  add constraint commercial_contract_waiver_events_event_type_check check (event_type in ('waived', 'restored', 'legacy'));

-- Mesma guarda da dispensa, agora para qualquer estado diferente de 'formal'.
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
  if new.formalization <> 'formal' and new.status <> 'draft' then
    raise exception 'Contratação sem novo documento formal não segue para revisão jurídica.' using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function public.guard_commercial_documents_not_waived()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_formalization text;
begin
  select p.formalization into v_formalization from public.commercial_contract_packages p where p.id = new.package_id;
  if v_formalization = 'waived' then
    raise exception 'Formalização dispensada: restaure o contrato formal antes de emitir documentos.' using errcode = '23514';
  elsif v_formalization = 'legacy' then
    raise exception 'Contrato antigo reconhecido: não há emissão de novo contrato. Restaure o contrato formal para emitir.' using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function public.commercial_mark_legacy_contract(p_package uuid, p_notes text, p_confirm boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_pkg record;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception 'Autenticação obrigatória.' using errcode = '42501'; end if;
  if not public.staff_can_module_action('publicidade','contratos_revisar') then
    raise exception 'Sem autorização para registrar contrato antigo.' using errcode = '42501';
  end if;
  if p_confirm is not true then
    raise exception 'Confirme que o cliente já possui contrato assinado anteriormente.' using errcode = '22023';
  end if;
  if v_notes is not null and length(v_notes) > 1000 then
    raise exception 'Observações internas: até 1000 caracteres.' using errcode = '23514';
  end if;
  select * into v_pkg from public.commercial_contract_packages where id = p_package for update;
  if not found then raise exception 'Contratação não encontrada.' using errcode = 'P0002'; end if;
  if v_pkg.formalization <> 'formal' then
    raise exception 'A formalização desta contratação já foi definida. Restaure o contrato formal antes de alterar.' using errcode = '23505';
  end if;
  if v_pkg.status = 'legal_approved' then
    raise exception 'Há aprovação jurídica ativa. Reabra a aprovação antes de registrar contrato antigo.' using errcode = '23514';
  end if;
  if exists (select 1 from public.commercial_contract_documents d where d.package_id = v_pkg.id)
     or exists (select 1 from public.commercial_contract_addenda a where a.package_id = v_pkg.id) then
    raise exception 'Já existe documento emitido nesta contratação: ele é preservado e não é substituído.' using errcode = '23514';
  end if;
  -- As mesmas condições de serviço exigidas pela dispensa: vigência, objeto e local continuam definidos
  -- (são a base dos serviços e do financeiro, que seguem normalmente).
  if not exists (select 1 from public.commercial_contract_services s where s.package_id = v_pkg.id)
     or exists (
       select 1 from public.commercial_contract_services s
       where s.package_id = v_pkg.id
         and (s.starts_on is null or s.ends_on is null
              or nullif(btrim(coalesce(s.service_scope, '')), '') is null
              or (s.service_channel in ('led_panel','equipment_rental')
                  and nullif(btrim(coalesce(s.service_location, '')), '') is null))
     ) then
    raise exception 'Preencha início, término, objeto e local obrigatório de cada serviço antes de registrar o contrato antigo.' using errcode = '23514';
  end if;
  perform set_config('ir.commercial_waiver_rpc', 'on', true);
  update public.commercial_contract_packages
     set status = 'draft', formalization = 'legacy', waived_by = v_actor, waived_at = now(),
         waiver_reason = v_notes, updated_at = now()
   where id = v_pkg.id;
  perform set_config('ir.commercial_waiver_rpc', '', true);
  insert into public.commercial_contract_waiver_events(package_id, event_type, reason, actor_id)
  values (v_pkg.id, 'legacy', coalesce(v_notes, 'Contrato antigo reconhecido (sem observações).'), v_actor);
end $$;
revoke all on function public.commercial_mark_legacy_contract(uuid, text, boolean) from public, anon;
grant execute on function public.commercial_mark_legacy_contract(uuid, text, boolean) to authenticated;

-- A dispensa continua igual, mas não sobrescreve um contrato antigo já reconhecido (exige restaurar antes).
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
  elsif v_pkg.formalization <> 'formal' then
    raise exception 'A formalização desta contratação já foi definida (contrato antigo). Restaure o contrato formal antes de alterar.' using errcode = '23505';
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

-- "Restaurar contrato formal" passa a valer para dispensa e para contrato antigo.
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
  if v_pkg.formalization not in ('waived', 'legacy') then
    raise exception 'Esta contratação já está no fluxo de contrato formal.' using errcode = '23514';
  end if;
  perform set_config('ir.commercial_waiver_rpc', 'on', true);
  update public.commercial_contract_packages
     set formalization = 'formal', waived_by = null, waived_at = null, waiver_reason = null, updated_at = now()
   where id = v_pkg.id;
  perform set_config('ir.commercial_waiver_rpc', '', true);
  insert into public.commercial_contract_waiver_events(package_id, event_type, reason, actor_id)
  values (v_pkg.id, 'restored', v_reason, v_actor);
end $$;
revoke all on function public.commercial_restore_contract_formalization(uuid, text, boolean) from public, anon;
grant execute on function public.commercial_restore_contract_formalization(uuid, text, boolean) to authenticated;

-- A visão de formalização identifica também o contrato antigo (mesmas colunas, novo valor possível).
create or replace view public.commercial_contract_service_formalization
with (security_invoker = true) as
select
  s.id as service_id, s.package_id, p.commercial_sale_id as sale_id, p.client_id,
  s.service_channel, s.service_title,
  case
    when p.formalization = 'waived' then 'waived'
    when p.formalization = 'legacy' then 'legacy_contract'
    when exists (select 1 from public.commercial_contract_documents d
                 where d.package_id = p.id and d.addendum_id is null) then 'document_issued'
    else 'in_preparation'
  end as formalization_status,
  p.status as package_status, p.waived_by, p.waived_at, p.waiver_reason
from public.commercial_contract_services s
join public.commercial_contract_packages p on p.id = s.package_id;
revoke all on public.commercial_contract_service_formalization from public, anon;
grant select on public.commercial_contract_service_formalization to authenticated;
