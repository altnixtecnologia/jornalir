-- Jornal IR — Instagram em etapas duráveis + quantidade de fotos na listagem (03/12/2026). SOMENTE LOCAL até autorização.
--
-- Motivo: o carrossel de 20 fotos excedeu os 60 s da Server Action do editor (HTTP 504, pedido 2b51a2d7, 03/12 17:03h);
-- a Meta não recebeu a publicação. A partir daqui o editor apenas registra o pedido e o processamento acontece fora da
-- requisição, em etapas recuperáveis com o progresso gravado no próprio pedido (coluna progress):
--   * Acionamento por EVENTO, sem consulta periódica: o pedido entrar em 'scheduled' (novo, "Tentar novamente" ou
--     continuação de etapa) dispara public.invoke_instagram_publications() → pg_net → /api/cron/instagram-publications.
--     Fila vazia = nenhuma chamada à Vercel.
--   * Vigia (pg_cron) criado SÓ quando existe pedido ativo e removido por ele mesmo quando não há mais nenhum: retoma
--     etapas interrompidas (queda/timeout) e reaciona pedidos cujo acionamento se perdeu.
--   * Nunca duplica: antes de chamar media_publish o worker grava progress.publishAttemptedAt. Pedido interrompido com
--     essa marca vira "Situação incerta" (conferência humana) — jamais é reenviado automaticamente.
--   * Funções do Facebook não são alteradas.
-- Quantidade de fotos (capa + galeria; article_media é única por matéria+mídia, então a capa nunca é contada duas vezes):
--   view articles_admin_photo_sort (security_invoker: RLS de quem consulta) usada só quando a listagem ordena por fotos.
--   Nenhuma linha de articles é alterada (os gatilhos de articles mexeriam em updated_at/updated_by).
-- Reaplicável.

-- 1) Progresso persistido --------------------------------------------------------------------------------------------------
alter table public.social_publications add column if not exists progress jsonb not null default '{}'::jsonb;
comment on column public.social_publications.progress is
  'Instagram: etapas já concluídas (quadros no armazenamento temporário, contêineres da Meta, publishAttemptedAt). Sem tokens.';

-- 2) Pedido interrompido pela versão anterior (processamento dentro da Server Action): fica "Situação incerta" para o
--    operador conferir o perfil e usar "Conferir e tentar novamente". Nunca reenviado automaticamente.
with legacy as (
  update public.social_publications
     set status = 'uncertain', error_kind = 'interrupted', processing_started_at = null, updated_at = now(),
         last_error = 'Interrompido pelo limite de 60 s da versão anterior, sem confirmação da Meta. Confira o perfil do Instagram e use “Conferir e tentar novamente”.'
   where network = 'instagram' and status = 'processing' and progress = '{}'::jsonb
     and processing_started_at < now() - interval '5 minutes'
  returning id, article_id, attempts
)
insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
select null, 'articles', article_id, 'social_share_uncertain',
       jsonb_build_object('network', 'instagram', 'socialPublicationId', id, 'attempts', attempts, 'errorKind', 'interrupted',
                          'origin', 'migration:20261205100000')
  from legacy;

-- 3) Reserva: tentativa nova só conta quando NÃO é continuação de etapa (progress.resumable).
create or replace function public.claim_instagram_publications(p_limit integer default 2)
returns setof public.social_publications
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.social_publication_settings s where s.instagram_enabled) then
    return;
  end if;
  return query
  with due as (
    select sp.id
      from public.social_publications sp
      join public.articles a on a.id = sp.article_id
     where sp.status = 'scheduled' and sp.network = 'instagram' and sp.mode = 'manual'
       and a.status = 'published' and a.published_at is not null and a.published_at <= now()
     order by sp.created_at
     limit greatest(1, least(coalesce(p_limit, 2), 5))
     for update of sp skip locked
  )
  update public.social_publications s
     set status = 'processing', processing_started_at = now(), updated_at = now(),
         attempts = s.attempts + case when coalesce((s.progress ->> 'resumable')::boolean, false) then 0 else 1 end,
         progress = (s.progress - 'resumable') || jsonb_build_object('steps', coalesce((s.progress ->> 'steps')::integer, 0) + 1)
    from due
   where s.id = due.id
  returning s.*;
end $$;

-- 4) Etapas: grava o progresso (e renova o sinal de vida) / devolve à fila para a próxima etapa.
create or replace function public.checkpoint_instagram_publication(p_id uuid, p_progress jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_progress is null or jsonb_typeof(p_progress) <> 'object' then
    raise exception 'Progresso inválido.' using errcode = '22023';
  end if;
  update public.social_publications
     set progress = p_progress - 'resumable', processing_started_at = now(), updated_at = now()
   where id = p_id and network = 'instagram' and status = 'processing';
  return found;
end $$;

create or replace function public.yield_instagram_publication(p_id uuid, p_progress jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_progress is null or jsonb_typeof(p_progress) <> 'object' then
    raise exception 'Progresso inválido.' using errcode = '22023';
  end if;
  if p_progress ? 'publishAttemptedAt' then
    raise exception 'Pedido com publicação já solicitada à Meta não volta para a fila.' using errcode = '55000';
  end if;
  update public.social_publications
     set status = 'scheduled', progress = p_progress || '{"resumable": true}'::jsonb,
         processing_started_at = null, updated_at = now()
   where id = p_id and network = 'instagram' and status = 'processing';
  return found;
end $$;

-- 5) "Tentar novamente" do Instagram: idêntico ao anterior, mas descarta a marca de publicação e o contêiner final
--    (os quadros e os contêineres de cada foto, ainda válidos, são reaproveitados).
create or replace function public.retry_instagram_publication(p_id uuid, p_confirm_not_published boolean default false)
returns public.social_publications
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.social_publications;
  v_current public.social_publications;
begin
  if v_uid is null or not public.staff_can_module_action('editorial', 'materias_publicar') then
    raise exception 'Sem permissão para compartilhar matérias.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.social_publication_settings s where s.instagram_enabled) then
    raise exception 'Compartilhamento no Instagram ainda não liberado.' using errcode = '55000';
  end if;
  select * into v_current from public.social_publications where id = p_id and network = 'instagram' for update;
  if not found then
    raise exception 'Compartilhamento não encontrado.' using errcode = 'P0002';
  end if;
  if v_current.status not in ('failed', 'uncertain') then
    raise exception 'Somente compartilhamentos com falha podem ser repetidos.' using errcode = '55000';
  end if;
  if v_current.status = 'uncertain' and not coalesce(p_confirm_not_published, false) then
    raise exception 'Confirme que conferiu o perfil do Instagram e que a publicação não foi feita.' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('social_publication:' || v_current.article_id::text || ':instagram', 0));
  begin
    update public.social_publications
       set status = 'scheduled', next_attempt_at = null, processing_started_at = null,
           error_kind = null, last_error = null, updated_at = now(),
           progress = progress - 'publishAttemptedAt' - 'container' - 'resumable' - 'autoResumes' - 'steps' - 'waits'
     where id = p_id
     returning * into v_row;
  exception when unique_violation then
    raise exception 'Já existe outro compartilhamento ativo ou concluído para esta matéria.' using errcode = '23505';
  end;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_uid, 'articles', v_row.article_id, 'social_share_retry',
          jsonb_build_object('network', 'instagram', 'socialPublicationId', v_row.id,
                             'previousStatus', v_current.status, 'confirmedNotPublished', coalesce(p_confirm_not_published, false)));
  return v_row;
end $$;

-- 6) Acionador (pg_net + Vault; mesmo segredo e domínio dos demais acionadores). Só chama a Vercel com pedido na fila.
create or replace function public.invoke_instagram_publications()
returns boolean
language plpgsql security definer set search_path = '' as $$
declare bearer text;
begin
  if not exists (select 1 from public.social_publication_settings where instagram_enabled) then
    return false;
  end if;
  if not exists (
    select 1 from public.social_publications sp join public.articles a on a.id = sp.article_id
     where sp.status = 'scheduled' and sp.network = 'instagram' and sp.mode = 'manual'
       and a.status = 'published' and a.published_at is not null and a.published_at <= now()
  ) then
    return false; -- Fila vazia: nenhuma chamada à Vercel.
  end if;
  select decrypted_secret into bearer from vault.decrypted_secrets where name = 'edition_materias_cron_secret' limit 1;
  if bearer is null or length(bearer) < 32 then
    raise exception 'Instagram sem segredo no Vault (edition_materias_cron_secret).';
  end if;
  perform net.http_get(
    url := 'https://controle.altnix.com.br/api/cron/instagram-publications',
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer),
    timeout_milliseconds := 60000
  );
  return true;
end $$;

-- 7) Vigia: existe só enquanto houver pedido do Instagram ativo.
create or replace function public.instagram_publications_watchdog()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uncertain integer := 0;
  v_failed integer := 0;
  v_resumed integer := 0;
  v_kicked boolean := false;
begin
  -- a) Interrompido DEPOIS de pedir a publicação à Meta: conferência humana, nunca reenvio.
  with s as (
    update public.social_publications
       set status = 'uncertain', error_kind = 'interrupted', processing_started_at = null, updated_at = now(),
           last_error = 'Processamento interrompido depois do pedido de publicação à Meta. Confira o perfil do Instagram antes de tentar de novo.'
     where network = 'instagram' and status = 'processing' and processing_started_at < now() - interval '3 minutes'
       and progress ? 'publishAttemptedAt'
    returning id, article_id, attempts
  ), a as (
    insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
    select null, 'articles', article_id, 'social_share_uncertain',
           jsonb_build_object('network', 'instagram', 'socialPublicationId', id, 'attempts', attempts,
                              'errorKind', 'interrupted', 'origin', 'watchdog:instagram-publications')
      from s returning 1
  ) select count(*) into v_uncertain from s;

  -- b) Interrompido antes da publicação, já retomado 3 vezes: falha visível (nada publicado).
  with s as (
    update public.social_publications
       set status = 'failed', error_kind = 'interrupted', processing_started_at = null, updated_at = now(),
           last_error = 'Processamento interrompido repetidamente antes da publicação. Nada foi publicado; tente novamente.'
     where network = 'instagram' and status = 'processing' and processing_started_at < now() - interval '3 minutes'
       and not progress ? 'publishAttemptedAt' and coalesce((progress ->> 'autoResumes')::integer, 0) >= 3
    returning id, article_id, attempts
  ), a as (
    insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
    select null, 'articles', article_id, 'social_share_failed',
           jsonb_build_object('network', 'instagram', 'socialPublicationId', id, 'attempts', attempts,
                              'errorKind', 'interrupted', 'origin', 'watchdog:instagram-publications')
      from s returning 1
  ) select count(*) into v_failed from s;

  -- c) Interrompido antes da publicação: volta à fila para continuar da etapa gravada (o gatilho aciona a Vercel).
  update public.social_publications
     set status = 'scheduled', processing_started_at = null, updated_at = now(),
         progress = progress || jsonb_build_object('resumable', true,
                                                   'autoResumes', coalesce((progress ->> 'autoResumes')::integer, 0) + 1)
   where network = 'instagram' and status = 'processing' and processing_started_at < now() - interval '3 minutes'
     and not progress ? 'publishAttemptedAt' and coalesce((progress ->> 'autoResumes')::integer, 0) < 3;
  get diagnostics v_resumed = row_count;

  -- d) Pedido na fila sem atendimento há 2 min (acionamento perdido): aciona de novo, uma vez por rodada.
  if exists (select 1 from public.social_publications
              where network = 'instagram' and status = 'scheduled' and updated_at < now() - interval '2 minutes') then
    v_kicked := public.invoke_instagram_publications();
  end if;

  -- e) Nada ativo: o vigia se remove (nenhuma execução periódica sem pedido).
  if not exists (select 1 from public.social_publications where network = 'instagram' and status in ('scheduled', 'processing')) then
    perform cron.unschedule(jobid) from cron.job where jobname = 'instagram-publications-watchdog';
  end if;
  return jsonb_build_object('uncertain', v_uncertain, 'failed', v_failed, 'resumed', v_resumed, 'kicked', v_kicked);
end $$;

-- 8) Gatilho: pedido entrou na fila → aciona a Vercel e garante o vigia. Falha no acionamento nunca desfaz o pedido
--    (o vigia reaciona).
create or replace function public.kick_instagram_publications()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.invoke_instagram_publications();
  exception when others then
    raise warning 'Instagram: acionamento não enviado (%); o vigia tenta de novo.', sqlerrm;
  end;
  begin
    if not exists (select 1 from cron.job where jobname = 'instagram-publications-watchdog') then
      perform cron.schedule('instagram-publications-watchdog', '* * * * *', 'select public.instagram_publications_watchdog();');
    end if;
  exception when others then
    raise warning 'Instagram: vigia não agendado (%).', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists social_publications_kick_instagram on public.social_publications;
create trigger social_publications_kick_instagram
  after insert or update of status on public.social_publications
  for each row when (new.network = 'instagram' and new.status = 'scheduled')
  execute function public.kick_instagram_publications();

revoke all on function public.claim_instagram_publications(integer) from public, anon, authenticated;
grant execute on function public.claim_instagram_publications(integer) to service_role;
revoke all on function public.checkpoint_instagram_publication(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.checkpoint_instagram_publication(uuid, jsonb) to service_role;
revoke all on function public.yield_instagram_publication(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.yield_instagram_publication(uuid, jsonb) to service_role;
revoke all on function public.retry_instagram_publication(uuid, boolean) from public, anon;
grant execute on function public.retry_instagram_publication(uuid, boolean) to authenticated;
revoke all on function public.invoke_instagram_publications() from public, anon, authenticated;
revoke all on function public.instagram_publications_watchdog() from public, anon, authenticated;
revoke all on function public.kick_instagram_publications() from public, anon, authenticated;

-- 9) Quantidade de fotos (ordenação global da listagem) --------------------------------------------------------------------
create or replace view public.articles_admin_photo_sort with (security_invoker = true) as
select a.id, a.internal_reference, a.slug, a.title, a.title_style, a.subtitle, a.subtitle_style, a.section_id, a.locality_id,
       a.status, a.notification_mode, a.origin, a.author_name, a.newspaper_edition_id, a.newspaper_page, a.urgent,
       a.scheduled_at, a.published_at, a.archived_at, a.created_by, a.created_at, a.updated_at, a.editorial_sort_at,
       coalesce(m.photo_count, 0)::integer as photo_count
  from public.articles a
  left join (
    select am.article_id, count(*)::integer as photo_count
      from public.article_media am
     where am.role in ('cover', 'gallery')
     group by am.article_id
  ) m on m.article_id = a.id;
comment on view public.articles_admin_photo_sort is
  'Listagem administrativa ordenada pela quantidade de fotos (capa + galeria). security_invoker: vale a RLS de quem consulta.';
revoke all on public.articles_admin_photo_sort from public, anon;
grant select on public.articles_admin_photo_sort to authenticated;
