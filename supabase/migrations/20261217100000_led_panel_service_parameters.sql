-- Parâmetros estruturados de serviços de painel LED (17/12/2026).
-- Não aplicar em produção sem autorização do proprietário. Aplicar ANTES do deploy do código correspondente.
-- Aditiva: coluna com default '{}', sem reescrita de dados. O local do painel segue em service_location.

alter table public.commercial_contract_services
  add column if not exists service_parameters jsonb not null default '{}'::jsonb;

alter table public.commercial_contract_services
  drop constraint if exists commercial_contract_services_parameters_object;
alter table public.commercial_contract_services
  add constraint commercial_contract_services_parameters_object
  check (jsonb_typeof(service_parameters) = 'object');

-- Natureza EXPLÍCITA do serviço (17/12/2026): recorrente x veiculação única, e chave de renovação automática por serviço.
-- NULL = serviço anterior à classificação; precisa ser definido antes de ir à revisão jurídica (gatilho abaixo).
alter table public.commercial_contract_services
  add column if not exists service_recurrence text,
  add column if not exists auto_renewal_enabled boolean not null default true;
alter table public.commercial_contract_services
  drop constraint if exists commercial_contract_services_recurrence_check;
alter table public.commercial_contract_services
  add constraint commercial_contract_services_recurrence_check
  check (service_recurrence is null or service_recurrence in ('recurring','single'));

-- Validação independente da aplicação: serviço LED só segue para revisão jurídica com todos os parâmetros válidos.
create or replace function public.commercial_led_parameters_valid(p jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_w numeric; v_h numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  begin
    if (p->>'insertionSeconds') !~ '^\d{1,3}$' or (p->>'insertionSeconds')::int not between 1 and 600 then return false; end if;
    if (p->>'frequencyCount') !~ '^\d{1,5}$' or (p->>'frequencyCount')::int not between 1 and 10000 then return false; end if;
    if coalesce(p->>'frequencyUnit','') not in ('hour','day') then return false; end if;
    if coalesce(p->>'operatingStart','') !~ '^([01]\d|2[0-3]):[0-5]\d$' then return false; end if;
    if coalesce(p->>'operatingEnd','') !~ '^([01]\d|2[0-3]):[0-5]\d$' then return false; end if;
    if p->>'operatingStart' = p->>'operatingEnd' then return false; end if;
    v_w := (p->>'panelWidthMeters')::numeric; v_h := (p->>'panelHeightMeters')::numeric;
    if v_w is null or v_h is null or v_w <= 0 or v_w > 100 or v_h <= 0 or v_h > 100 then return false; end if;
    if (p->>'includedArts') !~ '^\d{1,4}$' or (p->>'includedChanges') !~ '^\d{1,4}$' then return false; end if;
    if (p->>'maxAdvertisers') !~ '^\d{1,4}$' or (p->>'maxAdvertisers')::int < 1 then return false; end if;
  exception when others then
    return false;
  end;
  return true;
end $$;

create or replace function public.enforce_commercial_led_parameters_on_review()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_bad integer;
begin
  if new.status = 'pending_legal_review' and old.status is distinct from 'pending_legal_review' then
    if exists (select 1 from public.commercial_contract_services s where s.package_id = new.id and s.service_recurrence is null) then
      raise exception 'Defina, para cada serviço, se é recorrente ou de veiculação única antes de enviar à revisão.'
        using errcode = '23514';
    end if;
    select count(*) into v_bad from public.commercial_contract_services s
     where s.package_id = new.id and s.service_channel = 'led_panel'
       and not public.commercial_led_parameters_valid(s.service_parameters);
    if v_bad > 0 then
      raise exception 'Serviço de painel LED sem parâmetros de veiculação completos (duração, frequência, horário, dimensões, artes/trocas e máximo de anunciantes).'
        using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists commercial_led_parameters_review_guard on public.commercial_contract_packages;
create trigger commercial_led_parameters_review_guard before update on public.commercial_contract_packages
for each row execute function public.enforce_commercial_led_parameters_on_review();
