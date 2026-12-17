-- Renovação automática por prazo indeterminado e aviso prévio de cancelamento de 0 dia (16/12/2026).
--
-- Decisão do proprietário para o modelo de painel LED v4. PREPARADA; NÃO aplicada em produção sem autorização.
--  1) Retira "not auto_renewal" da política dos PADRÕES administrativos (multa até 2% e juros até 1% ao mês continuam
--     valendo). Constraint NOT VALID, como a original: não revalida nem altera linhas existentes.
--  2) Ajusta o padrão para contratações FUTURAS: renovação automática ligada e aviso prévio de 0 dia.
-- Nada muda em contrato, snapshot de contratação (commercial_contract_package_terms) ou documento já emitido: eles usam
-- só as condições acordadas e gravadas na revisão de cada contratação. Auditoria registrada pelo gatilho existente.

alter table public.commercial_contract_default_terms drop constraint if exists commercial_default_terms_policy_20261202;
alter table public.commercial_contract_default_terms
  add constraint commercial_default_terms_policy_20261202
  check (late_fee_percent <= 2 and monthly_interest_percent <= 1) not valid;

update public.commercial_contract_default_terms
   set auto_renewal = true, cancellation_notice_days = 0
 where singleton;
