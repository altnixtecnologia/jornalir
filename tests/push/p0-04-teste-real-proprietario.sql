-- Teste controlado REAL da P0 — SOMENTE para o proprietário. NÃO EXECUTAR sem autorização expressa.
-- Objetivo: provar de ponta a ponta que um evento da equipe desperta o worker (gatilho), sem esperar lembrete da
-- Agenda, e chega ao aparelho do proprietário com som/vibração.
-- Executar em 3 passos separados, conferindo cada resultado.

-- PASSO 1 (somente leitura): quem é o proprietário, se tem aparelho ativo e preferência ligada, e se a fila está vazia
-- (para que NADA além do teste seja enviado).
select json_build_object(
  'proprietarios', (select count(*) from public.profiles where role = 'owner' and active),
  'aparelhos_ativos', (select count(*) from public.notification_devices d join public.profiles p on p.id = d.profile_id
                         where p.role = 'owner' and p.active and d.app_kind = 'sistema' and d.enabled),
  'preferencia_comum', (select bool_and(n.ordinary_enabled) from public.notification_preferences n join public.profiles p on p.id = n.profile_id
                          where p.role = 'owner' and n.app_kind = 'sistema'),
  'equipe', (select count(*) from public.staff_memberships s join public.profiles p on p.id = s.profile_id where p.role = 'owner'),
  'fila_pendente', public.push_work_pending(),
  'ultimo_despertar', (select last_kick_at from public.push_worker_kicks where id = 1)
);
-- Seguir só se: proprietarios = 1, aparelhos_ativos >= 1, preferencia_comum = true, equipe = 1, fila_pendente = false.

-- PASSO 2 (ESCRITA — só com autorização): 1 evento comum direcionado ao proprietário, com chave única do dia.
-- insert into public.notification_events(app_kind, kind, title, body, href, target_profile_id, dedupe_key)
-- select 'sistema', 'ordinary', 'Teste controlado', 'Confirmação da entrega imediata (P0).', '/sistema/notificacoes', p.id,
--        'teste-p0:' || to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
--   from public.profiles p where p.role = 'owner' and p.active
-- on conflict (dedupe_key) do nothing
-- returning id, created_at;

-- PASSO 3 (somente leitura, ~30 s depois): despertar, chamada HTTP e entrega.
-- select json_build_object(
--   'despertar', (select json_build_object('em', last_kick_at, 'origem', last_origin) from public.push_worker_kicks where id = 1),
--   'chamadas_http_5min', (select count(*) from net._http_response where created > now() - interval '5 minutes'),
--   'entregas', (select json_agg(json_build_object('status', d.status, 'tentativas', d.attempts, 'erro', left(d.last_error, 80)))
--                  from public.notification_deliveries d join public.notification_events e on e.id = d.event_id
--                 where e.dedupe_key = 'teste-p0:' || to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')),
--   'fila_pendente', public.push_work_pending()
-- );
-- Esperado: despertar com origem do gatilho em segundos; 1 chamada HTTP; entrega 'sent'; fila_pendente = false;
-- o proprietário confirma o recebimento com som/vibração. Sem limpeza: o evento fica registrado (chave do dia evita repetição).
