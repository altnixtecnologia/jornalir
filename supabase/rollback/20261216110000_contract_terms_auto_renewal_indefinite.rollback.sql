-- Reversão: restaura o padrão anterior (renovação automática desligada, aviso prévio de 30 dias) e a política anterior.
-- Valores anteriores conferidos em produção em 16/12/2026: auto_renewal = false, cancellation_notice_days = 30.
-- Condições já acordadas em contratações (snapshots) NÃO são alteradas por esta reversão.
update public.commercial_contract_default_terms set auto_renewal = false, cancellation_notice_days = 30 where singleton;
alter table public.commercial_contract_default_terms drop constraint if exists commercial_default_terms_policy_20261202;
alter table public.commercial_contract_default_terms
  add constraint commercial_default_terms_policy_20261202
  check (late_fee_percent <= 2 and monthly_interest_percent <= 1 and not auto_renewal) not valid;
delete from supabase_migrations.schema_migrations where version = '20261216110000';
