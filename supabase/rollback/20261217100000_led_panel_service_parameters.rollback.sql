-- Reverte os parâmetros estruturados de painel LED. ATENÇÃO: descarta os parâmetros já gravados.
-- Recusa quando já existe serviço LED com parâmetros preenchidos em pacote fora de rascunho (histórico contratual).
do $$ begin
  if exists (
    select 1 from public.commercial_contract_services s join public.commercial_contract_packages p on p.id = s.package_id
     where p.status <> 'draft' and (s.service_parameters <> '{}'::jsonb or s.service_recurrence is not null)
  ) then
    raise exception 'Há serviços com parâmetros LED em pacotes já encaminhados; reversão recusada para preservar o histórico.';
  end if;
end $$;
drop trigger if exists commercial_led_parameters_review_guard on public.commercial_contract_packages;
drop function if exists public.enforce_commercial_led_parameters_on_review();
drop function if exists public.commercial_led_parameters_valid(jsonb);
alter table public.commercial_contract_services drop constraint if exists commercial_contract_services_parameters_object;
alter table public.commercial_contract_services drop constraint if exists commercial_contract_services_recurrence_check;
alter table public.commercial_contract_services drop column if exists service_recurrence;
alter table public.commercial_contract_services drop column if exists auto_renewal_enabled;
alter table public.commercial_contract_services drop column if exists service_parameters;
