-- Piloto da campainha — retrato de métricas SOMENTE LEITURA (consultas leves de catálogo/estatística).
-- Rodar no início e no fim de cada janela (A, B, F2, C) e comparar as diferenças por hora.
-- Não grava nada, não reinicia estatísticas, não cria eventos.
select json_build_object(
  'tirado_em', now(),
  -- Tempo de banco total e das linhas que interessam (pg_stat_statements é cumulativo: comparar diferenças).
  'banco_total', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 0)) from pg_stat_statements),
  'wal_postgres_changes', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 0))
                             from pg_stat_statements where query ilike '%realtime.list_changes%' or query ilike '%pg_logical_slot_get_changes%'),
  'realtime_messages_sql', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 2))
                              from pg_stat_statements where query ilike '%realtime.messages%'),
  'gatilhos_campainha', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 2))
                           from pg_stat_statements where query ilike '%bell_signal%'),
  'consultas_sininho', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 1))
                          from pg_stat_statements where query ilike '%admin_notifications%' or query ilike '%site_interest_requests%' or query ilike '%agenda_event_invitees%'),
  -- Replicação lógica (os dois slots do Realtime): atraso e se estão ativos.
  'slots', (select json_agg(json_build_object('slot', slot_name, 'ativo', active,
             'atraso_kb', round(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn) / 1024))) from pg_replication_slots),
  'wal_gerado_mb', round(pg_wal_lsn_diff(pg_current_wal_lsn(), '0/0') / 1048576),
  -- Avisos do Broadcast do banco (só existem depois da migration).
  'avisos_campainha', (select json_build_object('total', count(*), 'ultima_hora', count(*) filter (where inserted_at > now() at time zone 'utc' - interval '1 hour'),
                         'por_evento', (select json_object_agg(event, c) from (select event, count(*) c from realtime.messages group by event) x))
                         from realtime.messages),
  'controle', (select json_build_object('enabled', enabled, 'updated_at', updated_at) from public.bell_signal_control where id = 1),
  -- Conexões abertas por aplicação (Realtime, PostgREST, cron...).
  'conexoes', (select json_object_agg(coalesce(nullif(application_name, ''), usename), c)
                 from (select application_name, usename, count(*) c from pg_stat_activity where datname = current_database() group by 1, 2) x),
  'banco', (select json_build_object('commits', xact_commit, 'blocos_lidos', blks_read, 'blocos_cache', blks_hit) from pg_stat_database where datname = current_database())
);
-- Observação: 'controle' falha antes da migration (tabela inexistente); nas janelas A/B, remover essa linha.
-- CPU e memória: painel do Supabase (Reports > Database), mesma janela; Mensagens/conexões do Realtime: Reports > Realtime;
-- invocações da Vercel: painel do projeto jornalir-sistema (Usage > Functions), mesma janela.
