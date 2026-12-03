-- Jornal IR — validade das credenciais de integrações e aviso de vencimento pelo Telegram (03/12/2026). SOMENTE LOCAL.
--
-- 1) public.integration_credentials: uma linha por credencial (hoje só a Página do Facebook; o CHECK de provider já admite
--    'instagram' para o futuro, sem implementação). Distingue expiração do token, expiração da autorização de acesso aos
--    dados e última renovação. Sem token nem segredo algum: só datas e a identificação pública da conta.
-- 2) Vencimento efetivo = a MENOR das duas datas (nulas = sem vencimento definido). Aviso N dias antes (padrão 7).
-- 3) public.integration_credential_alerts: reserva única por (credencial, tipo, período). Período do aviso de vencimento =
--    a própria data efetiva; renovar (nova data) abre automaticamente o próximo período. "failed" é retomado nos dias
--    seguintes (até 3 tentativas); "uncertain" nunca é reenviado sozinho.
-- 4) Consumo mínimo: um job diário do pg_cron que só executa SQL; a Vercel é chamada SOMENTE se houver aviso pendente.
--    Nenhuma consulta à Meta, nenhum polling. Criado DESATIVADO (ativar depois da publicação, com autorização).
-- 5) Edição: somente owner/admin ativos, pela RPC update_integration_credential (auditada). Leitura: owner/admin.
-- Reaplicável.

create table if not exists public.integration_credentials (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('facebook', 'instagram')),
  account_ref text not null check (char_length(account_ref) between 1 and 100),
  account_label text not null check (char_length(account_label) between 1 and 120),
  token_expires_on date,
  data_access_expires_on date,
  data_access_precision text not null default 'approximate' check (data_access_precision in ('exact', 'approximate')),
  last_renewed_on date,
  alert_days_before integer not null default 7 check (alert_days_before between 1 and 60),
  invalidated_at timestamptz,
  invalidated_reason text check (invalidated_reason is null or char_length(invalidated_reason) <= 300),
  notes text check (notes is null or char_length(notes) <= 500),
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, account_ref),
  check (token_expires_on is null or token_expires_on >= date '2020-01-01'),
  check (data_access_expires_on is null or data_access_expires_on >= date '2020-01-01')
);
comment on table public.integration_credentials is
  'Validade das credenciais de integrações (sem segredos). token_expires_on nulo = token sem expiração definida. Vencimento efetivo = menor data entre token e acesso aos dados. Editar só pela RPC update_integration_credential (owner/admin).';

create table if not exists public.integration_credential_alerts (
  id uuid primary key default gen_random_uuid(),
  credential_id uuid not null references public.integration_credentials(id) on delete cascade,
  kind text not null check (kind in ('expiring', 'invalidated')),
  period_key text not null check (char_length(period_key) between 1 and 64),
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'uncertain')),
  attempts integer not null default 1 check (attempts between 1 and 3),
  provider_message_id text,
  error_message text check (error_message is null or char_length(error_message) <= 300),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (credential_id, kind, period_key)
);
comment on table public.integration_credential_alerts is
  'Um aviso por credencial, tipo e período (expiring: data efetiva de vencimento; invalidated: instante da invalidação). Reserva antes do envio; failed retomado até 3 vezes; uncertain nunca reenviado automaticamente.';

alter table public.integration_credentials enable row level security;
alter table public.integration_credential_alerts enable row level security;
revoke all on public.integration_credentials, public.integration_credential_alerts from public, anon, authenticated;
grant select on public.integration_credentials, public.integration_credential_alerts to authenticated;
grant select, insert, update on public.integration_credentials, public.integration_credential_alerts to service_role;
drop policy if exists integration_credentials_admin_read on public.integration_credentials;
create policy integration_credentials_admin_read on public.integration_credentials
  for select to authenticated using (public.is_active_admin_or_owner());
drop policy if exists integration_credential_alerts_admin_read on public.integration_credential_alerts;
create policy integration_credential_alerts_admin_read on public.integration_credential_alerts
  for select to authenticated using (public.is_active_admin_or_owner());

-- Data de hoje no fuso do jornal (o aviso é por dia civil de Brasília).
create or replace function public.integration_credentials_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- Avisos devidos: vencimento efetivo dentro da antecedência (ou já passado) sem aviso concluído; invalidação sem aviso.
create or replace function public.integration_credential_alerts_due(p_today date default null)
returns table(credential_id uuid, provider text, account_label text, kind text, period_key text, effective_expires_on date,
              data_access_precision text, expiry_source text, invalidated_reason text)
language sql stable security definer set search_path = '' as $$
  with base as (
    select c.*, least(c.token_expires_on, c.data_access_expires_on) as eff,
           coalesce(p_today, public.integration_credentials_today()) as today
      from public.integration_credentials c
  )
  select b.id, b.provider, b.account_label, 'expiring', b.eff::text, b.eff, b.data_access_precision,
         case when b.token_expires_on is not null and b.token_expires_on <= coalesce(b.data_access_expires_on, b.token_expires_on)
              then 'token' else 'data_access' end,
         null::text
    from base b
   where b.eff is not null and b.today >= b.eff - b.alert_days_before
     and not exists (select 1 from public.integration_credential_alerts a
                      where a.credential_id = b.id and a.kind = 'expiring' and a.period_key = b.eff::text
                        and (a.status in ('sent', 'uncertain', 'sending') or a.attempts >= 3))
  union all
  select b.id, b.provider, b.account_label, 'invalidated', to_char(b.invalidated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'),
         b.eff, b.data_access_precision, null, b.invalidated_reason
    from base b
   where b.invalidated_at is not null
     and not exists (select 1 from public.integration_credential_alerts a
                      where a.credential_id = b.id and a.kind = 'invalidated'
                        and a.period_key = to_char(b.invalidated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS')
                        and (a.status in ('sent', 'uncertain', 'sending') or a.attempts >= 3));
$$;

-- Reserva atômica (mesmo padrão do bot financeiro). true = este chamador deve enviar.
create or replace function public.integration_credential_alert_claim(p_credential_id uuid, p_kind text, p_period_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_rows integer;
begin
  insert into public.integration_credential_alerts(credential_id, kind, period_key)
  values (p_credential_id, p_kind, p_period_key)
  on conflict (credential_id, kind, period_key) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then return true; end if;
  update public.integration_credential_alerts
     set status = 'sending', attempts = attempts + 1, error_message = null, finished_at = null
   where credential_id = p_credential_id and kind = p_kind and period_key = p_period_key
     and status = 'failed' and attempts < 3;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end $$;

create or replace function public.integration_credential_alert_finish(
  p_credential_id uuid, p_kind text, p_period_key text, p_status text, p_message_id text default null, p_error text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('sent', 'failed', 'uncertain') then
    raise exception 'Situação inválida.' using errcode = '22023';
  end if;
  update public.integration_credential_alerts
     set status = p_status, provider_message_id = left(p_message_id, 100), error_message = left(p_error, 300), finished_at = now()
   where credential_id = p_credential_id and kind = p_kind and period_key = p_period_key and status = 'sending';
end $$;

-- Operação normal de compartilhamento detectou credencial recusada (código de autenticação/permissão da Meta).
-- Marca a invalidação UMA vez (até a próxima renovação) e devolve o período para o aviso; nulo se já estava marcada.
create or replace function public.mark_integration_credential_invalidated(p_provider text, p_account_ref text, p_reason text)
returns table(credential_id uuid, account_label text, period_key text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.integration_credentials c
     set invalidated_at = now(), invalidated_reason = left(p_reason, 300), updated_at = now()
   where c.provider = p_provider and c.account_ref = p_account_ref and c.invalidated_at is null
  returning c.id, c.account_label, to_char(c.invalidated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS');
end $$;

-- Administração: atualizar validade / registrar renovação (sem código nem deploy).
create or replace function public.update_integration_credential(
  p_id uuid,
  p_token_expires_on date,
  p_data_access_expires_on date,
  p_data_access_precision text,
  p_last_renewed_on date,
  p_alert_days_before integer,
  p_notes text,
  p_renewed boolean default false
) returns public.integration_credentials
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.integration_credentials;
begin
  if v_uid is null or not public.is_active_admin_or_owner() then
    raise exception 'Somente a administração pode alterar a validade das credenciais.' using errcode = '42501';
  end if;
  if p_data_access_precision not in ('exact', 'approximate') then
    raise exception 'Precisão inválida.' using errcode = '22023';
  end if;
  if p_alert_days_before is null or p_alert_days_before not between 1 and 60 then
    raise exception 'Antecedência do aviso deve ficar entre 1 e 60 dias.' using errcode = '22023';
  end if;
  if (p_token_expires_on is not null and p_token_expires_on < date '2020-01-01')
     or (p_data_access_expires_on is not null and p_data_access_expires_on < date '2020-01-01')
     or (p_last_renewed_on is not null and p_last_renewed_on > public.integration_credentials_today()) then
    raise exception 'Confira as datas informadas.' using errcode = '22023';
  end if;
  update public.integration_credentials
     set token_expires_on = p_token_expires_on,
         data_access_expires_on = p_data_access_expires_on,
         data_access_precision = p_data_access_precision,
         last_renewed_on = case when coalesce(p_renewed, false) then coalesce(p_last_renewed_on, public.integration_credentials_today()) else p_last_renewed_on end,
         alert_days_before = p_alert_days_before,
         notes = nullif(left(btrim(coalesce(p_notes, '')), 500), ''),
         -- Renovação registrada: a credencial volta a valer e o próximo aviso fica preparado (novo período).
         invalidated_at = case when coalesce(p_renewed, false) then null else invalidated_at end,
         invalidated_reason = case when coalesce(p_renewed, false) then null else invalidated_reason end,
         updated_by = v_uid,
         updated_at = now()
   where id = p_id
  returning * into v_row;
  if not found then
    raise exception 'Credencial não encontrada.' using errcode = 'P0002';
  end if;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_uid, 'integration_credentials', p_id,
          case when coalesce(p_renewed, false) then 'integration_credential_renewed' else 'integration_credential_updated' end,
          jsonb_build_object('provider', v_row.provider, 'tokenExpiresOn', v_row.token_expires_on,
                             'dataAccessExpiresOn', v_row.data_access_expires_on, 'precision', v_row.data_access_precision,
                             'lastRenewedOn', v_row.last_renewed_on, 'alertDaysBefore', v_row.alert_days_before));
  return v_row;
end $$;

-- Acionador: só SQL; chama a Vercel apenas com aviso pendente (mesmo padrão de invoke_social_publications_cron).
create or replace function public.invoke_integration_credential_alerts_cron()
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  bearer text;
  request_id bigint;
begin
  if not exists (select 1 from public.integration_credential_alerts_due(null)) then
    return null;
  end if;
  select decrypted_secret into bearer from vault.decrypted_secrets where name = 'edition_materias_cron_secret' limit 1;
  if bearer is null or length(bearer) < 32 then
    raise exception 'Aviso de credenciais sem segredo no Vault (edition_materias_cron_secret).';
  end if;
  select net.http_get(
    url := 'https://controle.altnix.com.br/api/cron/credential-alerts',
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer),
    timeout_milliseconds := 30000
  ) into request_id;
  return request_id;
end $$;

revoke all on function public.integration_credentials_today() from public, anon;
grant execute on function public.integration_credentials_today() to authenticated, service_role;
revoke all on function public.integration_credential_alerts_due(date) from public, anon, authenticated;
grant execute on function public.integration_credential_alerts_due(date) to service_role;
revoke all on function public.integration_credential_alert_claim(uuid, text, text) from public, anon, authenticated;
grant execute on function public.integration_credential_alert_claim(uuid, text, text) to service_role;
revoke all on function public.integration_credential_alert_finish(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.integration_credential_alert_finish(uuid, text, text, text, text, text) to service_role;
revoke all on function public.mark_integration_credential_invalidated(text, text, text) from public, anon, authenticated;
grant execute on function public.mark_integration_credential_invalidated(text, text, text) to service_role;
revoke all on function public.update_integration_credential(uuid, date, date, text, date, integer, text, boolean) from public, anon;
grant execute on function public.update_integration_credential(uuid, date, date, text, date, integer, text, boolean) to authenticated;
revoke all on function public.invoke_integration_credential_alerts_cron() from public, anon, authenticated;

-- Credencial atual: Página Informativo Regional. Token sem expiração definida; acesso aos dados ~02/03/2027 (depurador
-- da Meta, cerca de 90 dias após a autorização de 02/12/2026) — registrado como APROXIMADO. Não sobrescreve se já existir.
insert into public.integration_credentials
  (provider, account_ref, account_label, token_expires_on, data_access_expires_on, data_access_precision, last_renewed_on, notes)
values
  ('facebook', '266542863464089', 'Página Informativo Regional', null, date '2027-03-02', 'approximate', date '2026-12-02',
   'Aplicativo Painel IR. Data de acesso aos dados aproximada (depurador da Meta). Conferir no depurador e marcar como exata.')
on conflict (provider, account_ref) do nothing;

-- Job diário único (sem duplicar se reaplicado), criado desativado. 11:15 UTC = 08:15 em Brasília.
do $$
declare v_job bigint;
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'integration-credential-alerts-daily';
  v_job := cron.schedule('integration-credential-alerts-daily', '15 11 * * *', 'select public.invoke_integration_credential_alerts_cron();');
  perform cron.alter_job(job_id := v_job, active := false);
end $$;
