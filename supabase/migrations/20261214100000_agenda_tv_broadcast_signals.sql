-- Agenda e Pauta TV por Broadcast privado do banco (06/12/2026) — extensão da campainha (20261212100000).
-- NÃO APLICADA. Piloto depende de autorização própria, separada da publicação do login.
-- Rollback: supabase/rollback/20261214100000_agenda_tv_broadcast_signals.rollback.sql
--
-- Hoje a Agenda (AgendaWorkspace) e a Pauta TV com sessão da equipe (PautaTvBoard) assinam `postgres_changes` em
-- 8 tabelas: enquanto houver um assinante, o Realtime lê o WAL e avalia RLS por mudança. Aqui cada TRANSAÇÃO que
-- altera essas tabelas grava UM aviso mínimo no tópico privado `staff-agenda` ("algo mudou"; sem conteúdo, sem ids).
-- O cliente continua fazendo o que já faz ao receber um evento: recarrega a página sob o RLS das tabelas (com o
-- limite de 1/min da Agenda, sem tocar em formulário aberto). Nenhuma permissão nova de leitura de dados.
--
-- Autorização: mesma regra de leitura da Agenda e da Pauta (has_staff_module_access('agenda'|'pauta', false) =
-- is_active_staff()). Sem política de INSERT: clientes não enviam.
-- TV pareada (dispositivo, sem login): NÃO usa este canal; continua com a consulta própria de 15 s.
-- Falha do Realtime nunca derruba a gravação (exceções capturadas). Partição diária ausente = aviso perdido; o
-- cliente reconcilia ao (re)conectar, ao focar e — na TV — pela consulta de 60 s já existente.
--
-- Desligamento emergencial SEM deploy, independente da campainha:
--   desligar: update public.agenda_signal_control set enabled = false where id = 1;
--   efeito:   gatilhos param de enviar; entradas no canal são recusadas; aviso "control" manda os navegadores
--             conectados voltarem já ao `postgres_changes` (e não tentarem de novo por 6 h).
--   religar:  update public.agenda_signal_control set enabled = true where id = 1;
-- Depende de: is_active_staff(), realtime.send/realtime.topic (Supabase). Não depende da tabela da campainha.

create table if not exists public.agenda_signal_control(
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  last_off_notice_at timestamptz not null default 'epoch'
);
-- 06/12/2026 (lote local): criada DESLIGADA. Aplicar a migration não ativa nada (nenhum aviso gravado, nenhuma entrada
-- em canal). Ligar o piloto é decisão separada: `update ... set enabled = true` + variável de modo no navegador.
-- updated_at = 'epoch' na instalação: o reaviso de desligamento (abaixo) só existe nas 6 h seguintes a um desligamento
-- real, então instalada e nunca ligada o custo é zero.
insert into public.agenda_signal_control(id, enabled, updated_at) values (1, false, 'epoch') on conflict (id) do nothing;
alter table public.agenda_signal_control enable row level security;
revoke all on public.agenda_signal_control from public, anon, authenticated;

create or replace function public.agenda_signals_enabled()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$ select coalesce((select enabled from public.agenda_signal_control where id = 1), false) $$;
revoke all on function public.agenda_signals_enabled() from public, anon;
grant execute on function public.agenda_signals_enabled() to authenticated;

create or replace function public.agenda_signal_control_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.enabled is distinct from old.enabled then
    new.updated_at := now();
    if not new.enabled then new.last_off_notice_at := now(); end if;
    perform realtime.send(jsonb_build_object('v', 1, 'enabled', new.enabled,
      'at', floor(extract(epoch from clock_timestamp()) * 1000)::bigint), 'control', 'staff-agenda', true);
  end if;
  return new;
exception when others then
  raise warning 'agenda_signal_control_changed: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.agenda_signal_control_changed() from public, anon, authenticated;
drop trigger if exists agenda_signal_control_changed on public.agenda_signal_control;
create trigger agenda_signal_control_changed before update on public.agenda_signal_control
  for each row execute function public.agenda_signal_control_changed();

drop policy if exists agenda_signals_staff_read on realtime.messages;
create policy agenda_signals_staff_read on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'staff-agenda'
    and (select public.agenda_signals_enabled())
    and (select public.is_active_staff())
  );

-- Envio interno: no máximo UM aviso por transação (várias tabelas/linhas na mesma gravação = 1 recarga).
create or replace function public.agenda_signal_send(p_table text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_renotify integer;
begin
  if not public.agenda_signals_enabled() then
    -- Quem perdeu o "control" e continua inscrito recebe o desligamento no próximo acontecimento (máx. 1/min).
    update public.agenda_signal_control set last_off_notice_at = now()
     where id = (select id from public.agenda_signal_control
                  where id = 1 and last_off_notice_at < now() - interval '60 seconds'
                    and updated_at > now() - interval '6 hours'  -- só após um desligamento real e recente
                  for update skip locked);
    get diagnostics v_renotify = row_count;
    if v_renotify > 0 then
      perform realtime.send(jsonb_build_object('v', 1, 'enabled', false,
        'at', floor(extract(epoch from clock_timestamp()) * 1000)::bigint), 'control', 'staff-agenda', true);
    end if;
    return;
  end if;
  -- Variável local da transação (não está na cláusula SET da função, então vale até o fim da transação).
  if coalesce(current_setting('ir.agenda_signal_sent', true), '') = '1' then return; end if;
  perform set_config('ir.agenda_signal_sent', '1', true);
  perform realtime.send(jsonb_build_object('v', 1, 't', p_table,
    'at', floor(extract(epoch from clock_timestamp()) * 1000)::bigint), 'changed', 'staff-agenda', true);
exception when others then
  raise warning 'agenda_signal_send: %', sqlerrm;
end;
$$;
revoke all on function public.agenda_signal_send(text) from public, anon, authenticated;

-- Gatilho de instrução: só avisa se a instrução realmente alterou linhas (UPDATE/DELETE sem linhas não avisa).
create or replace function public.agenda_signal_statement()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from changed_rows) then
    perform public.agenda_signal_send(tg_table_name);
  end if;
  return null;
exception when others then
  raise warning 'agenda_signal_statement: %', sqlerrm;
  return null;
end;
$$;
revoke all on function public.agenda_signal_statement() from public, anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['agenda_events', 'agenda_event_assignees', 'weekly_pauta_items', 'pauta_week_overrides',
    'event_coverages', 'event_coverage_members', 'event_coverage_member_transfers', 'event_coverage_transfers']
  loop
    execute format('drop trigger if exists %I on public.%I', v_table || '_agenda_signal_ins', v_table);
    execute format('create trigger %I after insert on public.%I referencing new table as changed_rows '
      'for each statement execute function public.agenda_signal_statement()', v_table || '_agenda_signal_ins', v_table);
    execute format('drop trigger if exists %I on public.%I', v_table || '_agenda_signal_upd', v_table);
    execute format('create trigger %I after update on public.%I referencing new table as changed_rows '
      'for each statement execute function public.agenda_signal_statement()', v_table || '_agenda_signal_upd', v_table);
    execute format('drop trigger if exists %I on public.%I', v_table || '_agenda_signal_del', v_table);
    execute format('create trigger %I after delete on public.%I referencing old table as changed_rows '
      'for each statement execute function public.agenda_signal_statement()', v_table || '_agenda_signal_del', v_table);
  end loop;
end $$;
