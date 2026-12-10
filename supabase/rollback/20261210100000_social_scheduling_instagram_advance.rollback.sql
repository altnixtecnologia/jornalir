-- Rollback de 20261210100000 (agendamento nas redes). Restaura EXATAMENTE as versões vigentes antes dela:
--   request_instagram_publication e cancel_social_publication de 20261208100000;
--   claim/invoke/vigia do Instagram de 20261205100000; remove advance_social_publication.
-- Segurança: recusa rodar se houver pedido do Instagram PROGRAMADO ainda ativo (as versões antigas não o processariam
-- e ele ficaria parado). Cancele-o antes pela tela (Cancelar agendamento). Não altera nenhuma linha.
begin;
do $chk$
begin
  if exists (select 1 from public.social_publications where network = 'instagram' and mode = 'scheduled'
              and status in ('scheduled', 'processing')) then
    raise exception 'Há pedido do Instagram programado ativo: cancele-o antes do rollback.';
  end if;
end $chk$;
drop function if exists public.advance_social_publication(uuid);
drop function if exists public.request_instagram_publication(uuid, text, uuid, jsonb, boolean, text, timestamptz);
create or replace function public.request_instagram_publication(
  p_article_id uuid,
  p_caption text,
  p_request_key uuid,
  p_preview jsonb default '{}'::jsonb,
  p_confirm_republish boolean default false
) returns public.social_publications
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_caption text := btrim(coalesce(p_caption, ''));
  v_existing public.social_publications;
  v_active public.social_publications;
  v_last_published public.social_publications;
  v_row public.social_publications;
  v_article record;
begin
  if v_uid is null or not public.staff_can_module_action('editorial', 'instagram_publicar') then
    raise exception 'Sem permissão para compartilhar matérias.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.social_publication_settings s where s.instagram_enabled) then
    raise exception 'Compartilhamento no Instagram ainda não liberado.' using errcode = '55000';
  end if;
  if char_length(v_caption) > 2200 then
    raise exception 'A legenda do Instagram pode ter até 2.200 caracteres.' using errcode = '22023';
  end if;
  if p_request_key is null then
    raise exception 'Requisição sem identificador.' using errcode = '22023';
  end if;

  select * into v_existing from public.social_publications where request_key = p_request_key;
  if found then
    return v_existing;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('social_publication:' || p_article_id::text || ':instagram', 0));

  select id, status, published_at into v_article from public.articles where id = p_article_id;
  if not found then
    raise exception 'Matéria não encontrada.' using errcode = 'P0002';
  end if;
  if v_article.status <> 'published' then
    raise exception 'Só é possível compartilhar no Instagram uma matéria já publicada.' using errcode = '22023';
  end if;

  select * into v_active from public.social_publications
   where article_id = p_article_id and network = 'instagram' and status in ('scheduled', 'processing', 'uncertain')
   for update;
  if found then
    if v_active.status = 'uncertain' then
      raise exception 'Há um compartilhamento com situação incerta: confira o perfil do Instagram antes de tentar de novo.' using errcode = '55000';
    end if;
    raise exception 'Este compartilhamento já está sendo processado.' using errcode = '55000';
  end if;

  select * into v_last_published from public.social_publications
   where article_id = p_article_id and network = 'instagram' and status = 'published'
   order by shared_at desc limit 1;
  if found and not coalesce(p_confirm_republish, false) then
    raise exception 'Esta matéria já foi compartilhada nesta rede. Confirme para publicar novamente.' using errcode = '23505';
  end if;

  insert into public.social_publications
    (article_id, network, mode, status, message, preview, request_key, republish_of, requested_by, homologation)
  values
    (p_article_id, 'instagram', 'manual', 'scheduled', v_caption, coalesce(p_preview, '{}'::jsonb), p_request_key,
     v_last_published.id, v_uid, false)
  returning * into v_row;

  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_uid, 'articles', p_article_id,
          case when v_row.republish_of is null then 'social_share_requested' else 'social_share_republish_requested' end,
          jsonb_build_object('network', 'instagram', 'mode', 'manual', 'socialPublicationId', v_row.id,
                             'photos', v_row.preview -> 'photoCount', 'slides', v_row.preview -> 'slideCount',
                             'excessConfirmed', coalesce(v_row.preview -> 'excessConfirmed', 'false'::jsonb)));
  return v_row;
end $$;

revoke all on function public.request_instagram_publication(uuid, text, uuid, jsonb, boolean) from public, anon;
grant execute on function public.request_instagram_publication(uuid, text, uuid, jsonb, boolean) to authenticated;
create or replace function public.cancel_social_publication(p_id uuid)
returns public.social_publications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.social_publications;
begin
  if v_uid is null or not public.staff_can_module_action('editorial', 'facebook_publicar') then
    raise exception 'Sem permissão para compartilhar matérias.' using errcode = '42501';
  end if;
  update public.social_publications
     set status = 'cancelled', cancelled_by = v_uid, cancelled_at = now(), updated_at = now()
   where id = p_id and status = 'scheduled'
   returning * into v_row;
  if not found then
    raise exception 'Este compartilhamento não está mais programado (pode já ter sido processado).' using errcode = '55000';
  end if;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_uid, 'articles', v_row.article_id, 'social_share_cancelled',
          jsonb_build_object('network', v_row.network, 'socialPublicationId', v_row.id));
  return v_row;
end;
$$;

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

revoke all on function public.claim_instagram_publications(integer) from public, anon, authenticated;
grant execute on function public.claim_instagram_publications(integer) to service_role;
revoke all on function public.invoke_instagram_publications() from public, anon, authenticated;
revoke all on function public.instagram_publications_watchdog() from public, anon, authenticated;
commit;
