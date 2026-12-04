-- Reproduz o defeito com a função anterior (aplicar 20261201120000 antes).
-- DEFEITO (função anterior): entrega de push do portal pendente e nada da Agenda/Telegram => rota NÃO é chamada.
insert into notification_events(id,app_kind,kind) values ('11111111-1111-4111-8111-111111111111','site','ordinary');
insert into site_push_deliveries(event_id) values ('11111111-1111-4111-8111-111111111111');
select public.invoke_agenda_telegram_cron();
do $$ begin
  if (select count(*) from net.calls) <> 0 then raise exception 'esperava 0 chamadas na função antiga'; end if;
  raise notice 'DEFEITO REPRODUZIDO: push pendente e função antiga fez % chamadas', (select count(*) from net.calls);
end $$;
truncate notification_events, site_push_deliveries, net.calls;
