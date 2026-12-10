-- Campainha experimental (04/12/2026): sininho e convites da Agenda por Broadcast privado do banco.
-- NÃO APLICADA. Piloto em produção depende de autorização. Rollback: supabase/rollback/20261212100000_bell_private_signals.rollback.sql
--
-- O acontecimento desperta só quem interessa: em vez de `postgres_changes` (o Realtime consulta o WAL ~2x/s com RLS
-- por mudança enquanto houver assinante), cada gravação relevante grava UM aviso mínimo em `realtime.messages` via
-- `realtime.send`. O slot de replicação dessa tabela (supabase_realtime_messages_replication_slot, pgoutput) já está
-- ativo em produção: nenhuma infraestrutura nova.
--
-- Tópicos (todos privados; autorização por RLS ao entrar no canal):
--   staff-bell              contador de avisos administrativos e solicitações do site (mesma regra de leitura das
--                           tabelas: is_active_staff()).
--   staff-user:<auth.uid()> convites da própria pessoa (só ela entra no próprio tópico).
-- Avisos sem conteúdo: só ids, transição e horário. O conteúdo (título do aviso, reunião) é lido pelo cliente via
-- REST sob o RLS das tabelas, então uma permissão revogada durante a conexão não vaza conteúdo.
-- Clientes NÃO enviam: não há política de INSERT em realtime.messages para authenticated/anon.
-- Gatilhos de instrução (transition tables): uma instrução com muitas linhas gera um aviso "recount" único.
-- Sem laço: os gatilhos só chamam realtime.send (que grava em realtime.messages, fora destas tabelas).
-- Falha do Realtime nunca derruba a gravação: realtime.send já captura erros, e cada gatilho também.
-- Partição diária: realtime.send NÃO cria a partição do dia (o Realtime cria quando um cliente conecta). Sem ela o
-- envio falha só com WARNING e o aviso se perde — a recontagem ao conectar e a de 5 min cobrem.

-- ---------------------------------------------------------------------------------------------------------------
-- Desligamento emergencial SEM deploy (04/12/2026): 1 linha consultada só na entrada no canal / renovação do token
-- e em cada aviso — nenhuma consulta periódica nova.
--   desligar: update public.bell_signal_control set enabled = false where id = 1;
--   efeito:   gatilhos param de enviar; entradas em canal passam a ser recusadas; um aviso "control" final manda os
--             navegadores conectados voltarem já ao modo D1/D2 (e não tentarem de novo por 6 h).
--   religar:  update public.bell_signal_control set enabled = true where id = 1;
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.bell_signal_control(
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  -- último reenvio do aviso "control" desligado (ver bell_signal_send)
  last_off_notice_at timestamptz not null default 'epoch'
);
-- 06/12/2026 (lote local): criada DESLIGADA. Aplicar a migration não ativa nada (nenhum aviso gravado, nenhuma entrada
-- em canal). Ligar o piloto é decisão separada: `update ... set enabled = true` + variável de modo no navegador.
-- updated_at = 'epoch' na instalação: o reaviso de desligamento (abaixo) só existe nas 6 h seguintes a um desligamento
-- real, então instalada e nunca ligada o custo é zero.
insert into public.bell_signal_control(id, enabled, updated_at) values (1, false, 'epoch') on conflict (id) do nothing;
alter table public.bell_signal_control enable row level security;
revoke all on public.bell_signal_control from public, anon, authenticated;

create or replace function public.bell_signals_enabled()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$ select coalesce((select enabled from public.bell_signal_control where id = 1), false) $$;
revoke all on function public.bell_signals_enabled() from public, anon;
-- As políticas de realtime.messages são avaliadas com o papel do usuário: ele só precisa executar esta função (que
-- devolve apenas verdadeiro/falso).
grant execute on function public.bell_signals_enabled() to authenticated;

create or replace function public.bell_signal_control_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.enabled is distinct from old.enabled then
    new.updated_at := now();
    if not new.enabled then new.last_off_notice_at := now(); end if;
    -- Envio direto (não passa por bell_signal_send, que já estaria bloqueado ao desligar).
    perform realtime.send(jsonb_build_object('v', 1, 'enabled', new.enabled,
      'at', floor(extract(epoch from clock_timestamp()) * 1000)::bigint), 'control', 'staff-bell', true);
  end if;
  return new;
exception when others then
  raise warning 'bell_signal_control_changed: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.bell_signal_control_changed() from public, anon, authenticated;
drop trigger if exists bell_signal_control_changed on public.bell_signal_control;
create trigger bell_signal_control_changed before update on public.bell_signal_control
  for each row execute function public.bell_signal_control_changed();

-- ---------------------------------------------------------------------------------------------------------------
-- Autorização dos canais privados (somente leitura/entrada; nenhuma política de envio).
-- ---------------------------------------------------------------------------------------------------------------
drop policy if exists bell_signals_staff_bell_read on realtime.messages;
create policy bell_signals_staff_bell_read on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'staff-bell'
    and (select public.bell_signals_enabled())
    and (select public.is_active_staff())
  );

drop policy if exists bell_signals_staff_user_read on realtime.messages;
create policy bell_signals_staff_user_read on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'staff-user:' || (select auth.uid())::text
    and (select public.bell_signals_enabled())
    and (select public.is_active_staff())
  );

-- ---------------------------------------------------------------------------------------------------------------
-- Envio interno.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.bell_signal_send(p_topic text, p_event text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_renotify integer;
begin
  -- Desligamento emergencial sem deploy (tabela de controle, 1 leitura por chave primária).
  if not public.bell_signals_enabled() then
    -- Navegador que perdeu o aviso "control" e continua inscrito: o próximo acontecimento real reenvia o desligamento
    -- (no máximo 1 por minuto; sem consulta periódica). Quem estava desconectado é recusado ao reentrar.
    update public.bell_signal_control set last_off_notice_at = now()
     where id = (select id from public.bell_signal_control
                  where id = 1 and last_off_notice_at < now() - interval '60 seconds'
                    and updated_at > now() - interval '6 hours'  -- só após um desligamento real e recente
                  for update skip locked);
    get diagnostics v_renotify = row_count;
    if v_renotify > 0 then
      perform realtime.send(jsonb_build_object('v', 1, 'enabled', false,
        'at', floor(extract(epoch from clock_timestamp()) * 1000)::bigint), 'control', 'staff-bell', true);
    end if;
    return;
  end if;
  -- `v` versiona o contrato; `at` (horário do relógio do banco, ms) ordena transições da mesma linha no cliente.
  perform realtime.send(
    p_payload || jsonb_build_object('v', 1, 'at', floor(extract(epoch from clock_timestamp()) * 1000)::bigint),
    p_event, p_topic, true);
exception when others then
  raise warning 'bell_signal_send: %', sqlerrm;
end;
$$;
revoke all on function public.bell_signal_send(text, text, jsonb) from public, anon, authenticated;

-- Limite de linhas por instrução acima do qual vira um único "recount".
create or replace function public.bell_signal_batch_limit()
returns integer language sql immutable as $$ select 20 $$;
revoke all on function public.bell_signal_batch_limit() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Avisos administrativos (admin_notifications) → staff-bell
--   n+ : novo não lido (ou voltou a não lido)   n- : lido (ou removido não lido)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.bell_signal_admin_notifications()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_changes jsonb;
  v_count integer;
begin
  if tg_op = 'INSERT' then
    select coalesce(jsonb_agg(jsonb_build_object('k', 'n+', 'rid', n.id)), '[]'::jsonb), count(*)
      into v_changes, v_count
      from new_rows n where n.read_at is null;
  elsif tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(jsonb_build_object('k', case when n.read_at is null then 'n+' else 'n-' end, 'rid', n.id)), '[]'::jsonb), count(*)
      into v_changes, v_count
      from new_rows n join old_rows o on o.id = n.id
     where (o.read_at is null) <> (n.read_at is null);
  else
    select coalesce(jsonb_agg(jsonb_build_object('k', 'n-', 'rid', o.id)), '[]'::jsonb), count(*)
      into v_changes, v_count
      from old_rows o where o.read_at is null;
  end if;

  if v_count = 0 then return null; end if;
  if v_count > public.bell_signal_batch_limit() then
    perform public.bell_signal_send('staff-bell', 'recount', jsonb_build_object('scope', 'notifications'));
  else
    perform public.bell_signal_send('staff-bell', 'delta', jsonb_build_object('changes', v_changes));
  end if;
  return null;
exception when others then
  raise warning 'bell_signal_admin_notifications: %', sqlerrm;
  return null;
end;
$$;
revoke all on function public.bell_signal_admin_notifications() from public, anon, authenticated;

drop trigger if exists admin_notifications_bell_signal_ins on public.admin_notifications;
create trigger admin_notifications_bell_signal_ins after insert on public.admin_notifications
  referencing new table as new_rows for each statement execute function public.bell_signal_admin_notifications();
drop trigger if exists admin_notifications_bell_signal_upd on public.admin_notifications;
create trigger admin_notifications_bell_signal_upd after update on public.admin_notifications
  referencing new table as new_rows old table as old_rows for each statement execute function public.bell_signal_admin_notifications();
drop trigger if exists admin_notifications_bell_signal_del on public.admin_notifications;
create trigger admin_notifications_bell_signal_del after delete on public.admin_notifications
  referencing old table as old_rows for each statement execute function public.bell_signal_admin_notifications();

-- ---------------------------------------------------------------------------------------------------------------
-- Solicitações do site (site_interest_requests) → staff-bell
--   r+ : nova não atendida (ou reaberta)   r- : atendida (ou removida não atendida)
-- Sem nome/telefone/e-mail no aviso (dados pessoais ficam só na tabela).
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.bell_signal_site_requests()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_changes jsonb;
  v_count integer;
begin
  if tg_op = 'INSERT' then
    select coalesce(jsonb_agg(jsonb_build_object('k', 'r+', 'rid', n.id)), '[]'::jsonb), count(*)
      into v_changes, v_count
      from new_rows n where n.attended_at is null;
  elsif tg_op = 'UPDATE' then
    select coalesce(jsonb_agg(jsonb_build_object('k', case when n.attended_at is null then 'r+' else 'r-' end, 'rid', n.id)), '[]'::jsonb), count(*)
      into v_changes, v_count
      from new_rows n join old_rows o on o.id = n.id
     where (o.attended_at is null) <> (n.attended_at is null);
  else
    select coalesce(jsonb_agg(jsonb_build_object('k', 'r-', 'rid', o.id)), '[]'::jsonb), count(*)
      into v_changes, v_count
      from old_rows o where o.attended_at is null;
  end if;

  if v_count = 0 then return null; end if;
  if v_count > public.bell_signal_batch_limit() then
    perform public.bell_signal_send('staff-bell', 'recount', jsonb_build_object('scope', 'requests'));
  else
    perform public.bell_signal_send('staff-bell', 'delta', jsonb_build_object('changes', v_changes));
  end if;
  return null;
exception when others then
  raise warning 'bell_signal_site_requests: %', sqlerrm;
  return null;
end;
$$;
revoke all on function public.bell_signal_site_requests() from public, anon, authenticated;

drop trigger if exists site_interest_requests_bell_signal_ins on public.site_interest_requests;
create trigger site_interest_requests_bell_signal_ins after insert on public.site_interest_requests
  referencing new table as new_rows for each statement execute function public.bell_signal_site_requests();
drop trigger if exists site_interest_requests_bell_signal_upd on public.site_interest_requests;
create trigger site_interest_requests_bell_signal_upd after update on public.site_interest_requests
  referencing new table as new_rows old table as old_rows for each statement execute function public.bell_signal_site_requests();
drop trigger if exists site_interest_requests_bell_signal_del on public.site_interest_requests;
create trigger site_interest_requests_bell_signal_del after delete on public.site_interest_requests
  referencing old table as old_rows for each statement execute function public.bell_signal_site_requests();

-- ---------------------------------------------------------------------------------------------------------------
-- Convites (agenda_event_invitees) → staff-user:<profile_id>
-- Um aviso por pessoa por instrução (eventos agrupados). O cliente recalcula só os próprios convites.
-- ---------------------------------------------------------------------------------------------------------------
-- Agrupa pares (pessoa, reunião) e envia UM aviso por pessoa.
create or replace function public.bell_signal_invite_pairs(p_pairs jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  if p_pairs is null or jsonb_array_length(p_pairs) = 0 then return; end if;
  for r in
    select x.p as profile_id, jsonb_agg(distinct x.e) as events, count(distinct x.e) as n
      from jsonb_to_recordset(p_pairs) as x(p uuid, e uuid)
     group by x.p
  loop
    perform public.bell_signal_send('staff-user:' || r.profile_id::text, 'invites',
      case when r.n > public.bell_signal_batch_limit() then jsonb_build_object('events', '[]'::jsonb, 'more', true)
           else jsonb_build_object('events', r.events) end);
  end loop;
end;
$$;
revoke all on function public.bell_signal_invite_pairs(jsonb) from public, anon, authenticated;

create or replace function public.bell_signal_invitees()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pairs jsonb;
begin
  -- Cada ramo só referencia as transition tables que existem para a operação.
  if tg_op = 'INSERT' then
    select jsonb_agg(jsonb_build_object('p', n.profile_id, 'e', n.event_id)) into v_pairs from new_rows n;
  elsif tg_op = 'UPDATE' then
    select jsonb_agg(jsonb_build_object('p', n.profile_id, 'e', n.event_id)) into v_pairs
      from new_rows n join old_rows o on o.event_id = n.event_id and o.profile_id = n.profile_id
     where o.status is distinct from n.status or o.invited_at is distinct from n.invited_at;
  else
    select jsonb_agg(jsonb_build_object('p', o.profile_id, 'e', o.event_id)) into v_pairs from old_rows o;
  end if;
  perform public.bell_signal_invite_pairs(v_pairs);
  return null;
exception when others then
  raise warning 'bell_signal_invitees: %', sqlerrm;
  return null;
end;
$$;
revoke all on function public.bell_signal_invitees() from public, anon, authenticated;

drop trigger if exists agenda_event_invitees_bell_signal_ins on public.agenda_event_invitees;
create trigger agenda_event_invitees_bell_signal_ins after insert on public.agenda_event_invitees
  referencing new table as new_rows for each statement execute function public.bell_signal_invitees();
drop trigger if exists agenda_event_invitees_bell_signal_upd on public.agenda_event_invitees;
create trigger agenda_event_invitees_bell_signal_upd after update on public.agenda_event_invitees
  referencing new table as new_rows old table as old_rows for each statement execute function public.bell_signal_invitees();
drop trigger if exists agenda_event_invitees_bell_signal_del on public.agenda_event_invitees;
create trigger agenda_event_invitees_bell_signal_del after delete on public.agenda_event_invitees
  referencing old table as old_rows for each statement execute function public.bell_signal_invitees();

-- Reunião com convites pendentes cancelada/remarcada/mudada de tipo: avisa só os convidados pendentes dela
-- (consulta pela chave primária do convite; só roda quando um desses campos mudou).
create or replace function public.bell_signal_invite_events()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pairs jsonb;
begin
  select jsonb_agg(jsonb_build_object('p', i.profile_id, 'e', i.event_id)) into v_pairs
    from new_rows n
    join old_rows o on o.id = n.id
    join public.agenda_event_invitees i on i.event_id = n.id and i.status = 'pending'
   where o.status is distinct from n.status
      or o.event_date is distinct from n.event_date
      or o.event_kind is distinct from n.event_kind;
  perform public.bell_signal_invite_pairs(v_pairs);
  return null;
exception when others then
  raise warning 'bell_signal_invite_events: %', sqlerrm;
  return null;
end;
$$;
revoke all on function public.bell_signal_invite_events() from public, anon, authenticated;

drop trigger if exists agenda_events_bell_signal_upd on public.agenda_events;
create trigger agenda_events_bell_signal_upd after update on public.agenda_events
  referencing new table as new_rows old table as old_rows for each statement execute function public.bell_signal_invite_events();
