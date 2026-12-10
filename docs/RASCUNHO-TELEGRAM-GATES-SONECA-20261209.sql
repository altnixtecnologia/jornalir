-- RASCUNHO PREPARADO, NAO APLICADO. Exige autorizacao do proprietario.
-- Objetivo: manter o modo soneca. Os crons existentes continuam iguais (5 min / 1 min);
-- a funcao invocadora so chama a Vercel quando ha trabalho efetivo.
-- Nenhum cron novo, nenhuma frequencia maior, nenhum valor de secret aqui.

-- A) INFORMATIVO (projeto vzrywxsslnrusiucshva) - invoke_screen_connectivity_monitor
-- Acorda a Vercel somente se: (1) tela ativa sem heartbeat alem da tolerancia (>= 720 s) e
-- ainda sem incidente offline; (2) incidente offline/recuperacao com alerta pendente;
-- (3) tela voltou a responder com incidente ainda 'offline' (recuperacao a notificar).
-- Tolerancia: mesma da rota (minimo 720 s). CONFERIR colunas antes de aplicar.
create or replace function public.invoke_screen_connectivity_monitor()
returns void language plpgsql security definer set search_path = public, vault, net as $$
declare monitor_url text; monitor_secret text; has_work boolean;
begin
  select exists (
    select 1 from public.screens s
    left join public.screen_connectivity_incidents i on i.screen_id = s.id
    where s.status = 'active' and s.last_seen_at is not null
      and (
        (s.last_seen_at < now() - interval '720 seconds' and coalesce(i.connection_status,'online') <> 'offline')
        or (s.last_seen_at < now() - interval '720 seconds' and i.connection_status = 'offline' and i.alert_sent_at is null)
        or (s.last_seen_at >= now() - interval '720 seconds' and i.connection_status = 'offline')
        or (i.connection_status = 'online' and i.recovered_at is not null and i.recovery_alert_sent_at is null)
        or i.screen_id is null
      )
  ) into has_work;
  if not has_work then return; end if;   -- modo soneca: nada a fazer, Vercel nao e acionada

  select decrypted_secret into monitor_url from vault.decrypted_secrets where name='screen_monitor_url' limit 1;
  select decrypted_secret into monitor_secret from vault.decrypted_secrets where name='screen_monitor_cron_secret' limit 1;
  if coalesce(monitor_url,'')='' or coalesce(monitor_secret,'')='' then
    raise warning 'Monitoramento de telas aguardando secrets no Supabase Vault.'; return;
  end if;
  perform net.http_get(url := monitor_url,
    headers := jsonb_build_object('Authorization','Bearer '||monitor_secret), timeout_milliseconds := 10000);
end $$;
revoke all on function public.invoke_screen_connectivity_monitor() from public, anon, authenticated;

-- B) IR CONTROLE (projeto iqnzrpdccecgalqboeyf) - invoke_agenda_telegram_cron
-- Gate sugerido: so chama se houver compromisso 'scheduled' ontem..amanha com lembrete,
-- ou entrega push pendente. CONFERIR nomes/valores de status de site_push_deliveries e
-- native_push_deliveries no schema real antes de ativar (rascunho).
--   select exists (select 1 from public.agenda_events
--                  where status='scheduled' and reminder_minutes is not null and start_time is not null
--                    and event_date between (now() at time zone 'America/Sao_Paulo')::date - 1
--                                       and (now() at time zone 'America/Sao_Paulo')::date + 1)
--       or exists (select 1 from public.site_push_deliveries where status in ('pending','sending'))
--       or exists (select 1 from public.native_push_deliveries where status in ('pending','sending'));
-- Se falso: return antes do net.http_get. Mantem a URL https://controle.altnix.com.br/api/cron/agenda-telegram.

-- C) Correcoes de CONFIGURACAO (Vault, sem SQL de schema):
--   screen_monitor_url -> https://painel.altnix.com.br/api/internal/monitor/screens   (se ainda no alias antigo: 402)
--   presentation_readings_monitor_url -> https://painel.altnix.com.br/api/internal/monitor/presentation-readings
--   screen_monitor_cron_secret / agenda_telegram_cron_secret = mesmo valor do CRON_SECRET da Vercel do projeto.
