-- Agendamento nas redes sociais (05/12/2026). PREPARADA LOCALMENTE. NÃO APLICADA. Aplicar só com autorização.
--
-- O que muda (aditivo; reaproveita social_publications, RPCs, permissões, vigia e gatilho existentes):
--   1. Instagram passa a aceitar "Em data e horário" (mode = 'scheduled', scheduled_for) além de "Agora" (manual).
--      Editar um pedido programado = pedir de novo para a mesma matéria (mesma regra do Facebook): atualiza legenda,
--      fotos e horário do MESMO pedido enquanto ele não começou. Nunca cria segundo pedido (índice one_active).
--   2. Antecipar: advance_social_publication(p_id) — pedido programado passa a "agora" (Facebook e Instagram), com a
--      permissão da própria rede. Não muda texto, fotos nem cria pedido.
--   3. Cancelar: cancel_social_publication confere a permissão da REDE do pedido (antes exigia sempre a do Facebook,
--      o que impedia cancelar um Instagram programado). Instagram só cancela antes de iniciar etapas.
--   4. Instagram — consumo: reserva, acionador e vigia só consideram pedidos VENCIDOS (scheduled_for nulo ou já
--      alcançado). Pedido programado para depois NÃO aciona a Vercel; o vigia (pg_cron por minuto, só SQL) existe
--      enquanto houver pedido programado e se remove sozinho quando não houver nenhum.
--   5. Meta: contêineres (validade ~24 h) e quadros temporários continuam criados SÓ na hora da publicação. O que fica
--      pronto antes é a legenda e a seleção de fotos gravadas no pedido (preview.selectedMediaIds).
--
-- Facebook: request_social_publication e o worker do Facebook NÃO mudam (homologação preservada: em homologação
-- continua só "Agora"; programar exige facebook_enabled, decisão do proprietário).
-- Nenhuma linha existente é alterada. Rollback: supabase/rollback/20261210100000_social_scheduling_instagram_advance.rollback.sql

-- 1) Pedido do Instagram com modalidade e horário ------------------------------------------------------------------------
-- Assinatura nova com parâmetros opcionais no fim: o sistema já publicado (5 argumentos nomeados) continua funcionando.
-- A antiga é removida na mesma transação para não haver duas candidatas no PostgREST.
drop function if exists public.request_instagram_publication(uuid, text, uuid, jsonb, boolean);

create or replace function public.request_instagram_publication(
  p_article_id uuid,
  p_caption text,
  p_request_key uuid,
  p_preview jsonb default '{}'::jsonb,
  p_confirm_republish boolean default false,
  p_mode text default 'manual',
  p_scheduled_for timestamptz default null
) returns public.social_publications
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_caption text := btrim(coalesce(p_caption, ''));
  v_mode text := coalesce(p_mode, 'manual');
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
  if v_mode not in ('manual', 'scheduled') then
    raise exception 'Modalidade de compartilhamento inválida.' using errcode = '22023';
  end if;
  if char_length(v_caption) > 2200 then
    raise exception 'A legenda do Instagram pode ter até 2.200 caracteres.' using errcode = '22023';
  end if;
  if p_request_key is null then
    raise exception 'Requisição sem identificador.' using errcode = '22023';
  end if;
  if v_mode = 'scheduled' then
    if p_scheduled_for is null or p_scheduled_for < now() + interval '2 minutes' then
      raise exception 'Escolha uma data e hora futuras para o compartilhamento.' using errcode = '22023';
    end if;
    if p_scheduled_for > now() + interval '60 days' then
      raise exception 'Programe o compartilhamento para no máximo 60 dias.' using errcode = '22023';
    end if;
  end if;

  select * into v_existing from public.social_publications where request_key = p_request_key;
  if found then
    return v_existing;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('social_publication:' || p_article_id::text || ':instagram', 0));

  select id, status, scheduled_at, published_at into v_article from public.articles where id = p_article_id;
  if not found then
    raise exception 'Matéria não encontrada.' using errcode = 'P0002';
  end if;
  if v_mode = 'manual' and v_article.status <> 'published' then
    raise exception 'Só é possível compartilhar no Instagram uma matéria já publicada.' using errcode = '22023';
  end if;
  if v_mode = 'scheduled' then
    if v_article.status not in ('published', 'scheduled') then
      raise exception 'Programe o Instagram para uma matéria publicada ou com publicação programada.' using errcode = '22023';
    end if;
    if v_article.status = 'scheduled' and v_article.scheduled_at is not null and p_scheduled_for < v_article.scheduled_at then
      raise exception 'O compartilhamento não pode ser programado para antes da publicação da matéria.' using errcode = '22023';
    end if;
  end if;

  select * into v_active from public.social_publications
   where article_id = p_article_id and network = 'instagram' and status in ('scheduled', 'processing', 'uncertain')
   for update;
  if found then
    if v_active.status = 'uncertain' then
      raise exception 'Há um compartilhamento com situação incerta: confira o perfil do Instagram antes de tentar de novo.' using errcode = '55000';
    end if;
    -- Pedido programado que ainda não começou: edição (legenda, fotos, horário ou "agora") do MESMO pedido.
    if v_active.status = 'scheduled' and v_active.mode = 'scheduled' and not (v_active.progress ? 'steps') then
      update public.social_publications
         set mode = v_mode,
             message = v_caption,
             preview = coalesce(p_preview, '{}'::jsonb),
             scheduled_for = case when v_mode = 'scheduled' then p_scheduled_for else null end,
             status = 'scheduled', -- listado no SET: o gatilho do Instagram reavalia (só aciona se já venceu)
             next_attempt_at = null,
             updated_at = now()
       where id = v_active.id
       returning * into v_row;
      insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
      values (v_uid, 'articles', p_article_id, 'social_share_updated',
              jsonb_build_object('network', 'instagram', 'mode', v_mode, 'socialPublicationId', v_row.id,
                                 'scheduledFor', v_row.scheduled_for, 'photos', v_row.preview -> 'photoCount'));
      return v_row;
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
    (article_id, network, mode, status, message, scheduled_for, preview, request_key, republish_of, requested_by, homologation)
  values
    (p_article_id, 'instagram', v_mode, 'scheduled', v_caption,
     case when v_mode = 'scheduled' then p_scheduled_for else null end,
     coalesce(p_preview, '{}'::jsonb), p_request_key, v_last_published.id, v_uid, false)
  returning * into v_row;

  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_uid, 'articles', p_article_id,
          case when v_row.republish_of is null then 'social_share_requested' else 'social_share_republish_requested' end,
          jsonb_build_object('network', 'instagram', 'mode', v_mode, 'socialPublicationId', v_row.id,
                             'scheduledFor', v_row.scheduled_for,
                             'photos', v_row.preview -> 'photoCount', 'slides', v_row.preview -> 'slideCount',
                             'excessConfirmed', coalesce(v_row.preview -> 'excessConfirmed', 'false'::jsonb)));
  return v_row;
end $$;

revoke all on function public.request_instagram_publication(uuid, text, uuid, jsonb, boolean, text, timestamptz) from public, anon;
grant execute on function public.request_instagram_publication(uuid, text, uuid, jsonb, boolean, text, timestamptz) to authenticated;

-- 2) Antecipar (Facebook e Instagram) -------------------------------------------------------------------------------------
create or replace function public.advance_social_publication(p_id uuid)
returns public.social_publications
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_current public.social_publications;
  v_row public.social_publications;
begin
  select * into v_current from public.social_publications where id = p_id;
  if not found then
    raise exception 'Compartilhamento não encontrado.' using errcode = 'P0002';
  end if;
  if v_uid is null or not public.staff_can_module_action('editorial',
       case v_current.network when 'instagram' then 'instagram_publicar' else 'facebook_publicar' end) then
    raise exception 'Sem permissão para compartilhar matérias.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('social_publication:' || v_current.article_id::text || ':' || v_current.network, 0));
  -- A matéria precisa estar no ar: antecipar não antecipa a publicação da matéria.
  if not exists (select 1 from public.articles a where a.id = v_current.article_id and a.status = 'published'
                   and a.published_at is not null and a.published_at <= now()) then
    raise exception 'A matéria ainda não está no ar: o compartilhamento acontece depois que ela for publicada.' using errcode = '22023';
  end if;
  update public.social_publications
     set mode = 'manual', scheduled_for = null, status = 'scheduled', next_attempt_at = null, updated_at = now()
   where id = p_id and status = 'scheduled' and mode = 'scheduled'
     and (network <> 'instagram' or not (progress ? 'steps'))
   returning * into v_row;
  if not found then
    raise exception 'Este compartilhamento não está mais programado (pode já ter sido processado ou cancelado).' using errcode = '55000';
  end if;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_uid, 'articles', v_row.article_id, 'social_share_advanced',
          jsonb_build_object('network', v_row.network, 'socialPublicationId', v_row.id,
                             'previousScheduledFor', v_current.scheduled_for));
  return v_row;
end $$;

revoke all on function public.advance_social_publication(uuid) from public, anon;
grant execute on function public.advance_social_publication(uuid) to authenticated;

-- 3) Cancelar com a permissão da rede do pedido ---------------------------------------------------------------------------
create or replace function public.cancel_social_publication(p_id uuid)
returns public.social_publications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_network text;
  v_row public.social_publications;
begin
  select network into v_network from public.social_publications where id = p_id;
  if v_uid is null or not public.staff_can_module_action('editorial',
       case v_network when 'instagram' then 'instagram_publicar' else 'facebook_publicar' end) then
    raise exception 'Sem permissão para compartilhar matérias.' using errcode = '42501';
  end if;
  update public.social_publications
     set status = 'cancelled', cancelled_by = v_uid, cancelled_at = now(), updated_at = now()
   where id = p_id and status = 'scheduled'
     and (network <> 'instagram' or not (progress ? 'steps'))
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

-- 4) Instagram: só pedidos vencidos são reservados e acionam a Vercel ------------------------------------------------------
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
     where sp.status = 'scheduled' and sp.network = 'instagram' and sp.mode in ('manual', 'scheduled')
       and (sp.scheduled_for is null or sp.scheduled_for <= now())
       and a.status = 'published' and a.published_at is not null and a.published_at <= now()
     order by coalesce(sp.scheduled_for, sp.created_at), sp.created_at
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
     where sp.status = 'scheduled' and sp.network = 'instagram' and sp.mode in ('manual', 'scheduled')
       and (sp.scheduled_for is null or sp.scheduled_for <= now())
       and a.status = 'published' and a.published_at is not null and a.published_at <= now()
  ) then
    return false; -- Nada vencido: nenhuma chamada à Vercel.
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

-- Vigia: igual ao vigente, exceto (d), que só reaciona pedido VENCIDO (o programado para depois espera sua hora sem
-- chamar a Vercel; na hora, o próprio vigia o aciona, no máximo 1 min depois do horário).
create or replace function public.instagram_publications_watchdog()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uncertain integer := 0;
  v_failed integer := 0;
  v_resumed integer := 0;
  v_kicked boolean := false;
begin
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

  update public.social_publications
     set status = 'scheduled', processing_started_at = null, updated_at = now(),
         progress = progress || jsonb_build_object('resumable', true,
                                                   'autoResumes', coalesce((progress ->> 'autoResumes')::integer, 0) + 1)
   where network = 'instagram' and status = 'processing' and processing_started_at < now() - interval '3 minutes'
     and not progress ? 'publishAttemptedAt' and coalesce((progress ->> 'autoResumes')::integer, 0) < 3;
  get diagnostics v_resumed = row_count;

  -- d) Vencido e sem atendimento: imediato parado há 2 min (acionamento perdido) OU programado cuja hora chegou.
  if exists (select 1 from public.social_publications
              where network = 'instagram' and status = 'scheduled'
                and ((scheduled_for is null and updated_at < now() - interval '2 minutes')
                  or (scheduled_for is not null and scheduled_for <= now()))) then
    v_kicked := public.invoke_instagram_publications();
  end if;

  if not exists (select 1 from public.social_publications where network = 'instagram' and status in ('scheduled', 'processing')) then
    perform cron.unschedule(jobid) from cron.job where jobname = 'instagram-publications-watchdog';
  end if;
  return jsonb_build_object('uncertain', v_uncertain, 'failed', v_failed, 'resumed', v_resumed, 'kicked', v_kicked);
end $$;

revoke all on function public.claim_instagram_publications(integer) from public, anon, authenticated;
grant execute on function public.claim_instagram_publications(integer) to service_role;
revoke all on function public.invoke_instagram_publications() from public, anon, authenticated;
revoke all on function public.instagram_publications_watchdog() from public, anon, authenticated;
