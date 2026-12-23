-- Facebook "só fotos" (23/12/2026). PREPARADA LOCALMENTE. NÃO APLICADA. Aplicar só com autorização.
--
-- Pedido do proprietário: artes de Natal publicadas só como imagem no Facebook (sem link, sem texto), na hora ou
-- programadas, sem depender do domínio novo. O pedido ganha um tipo no próprio preview (aditivo; nenhuma coluna nova):
--   preview.kind = 'photos' e preview.mediaIds = [uuid, ...] (1 a 10 fotos da própria matéria, ordem escolhida).
--
-- O que muda (somente Facebook; Instagram e pedidos de link seguem idênticos):
--   1. request_social_publication: pedido 'photos' vale também em HOMOLOGAÇÃO (não exige endereço do site antigo) e
--      pode ser programado/ao publicar. Valida de 1 a 10 fotos e que pertencem à matéria. Pedido de link: sem mudança.
--   2. claim_social_publications: em homologação entrega também pedidos 'photos' vencidos (link continua só "agora").
--   3. invoke_social_publications_cron: passa a acionar o worker em homologação SOMENTE se houver pedido 'photos' vencido.
--      Com o job 'social-publications-worker' desativado (estado atual) nada muda; ativá-lo é decisão separada.
-- Nenhuma linha existente é alterada. Rollback: supabase/rollback/20261223100000_facebook_so_fotos.rollback.sql

create or replace function public.request_social_publication(
  p_article_id uuid,
  p_network text,
  p_mode text,
  p_message text,
  p_scheduled_for timestamptz,
  p_request_key uuid,
  p_preview jsonb default '{}'::jsonb,
  p_confirm_republish boolean default false,
  p_link_override text default null
) returns public.social_publications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_article record;
  v_existing public.social_publications;
  v_active public.social_publications;
  v_last_published public.social_publications;
  v_row public.social_publications;
  v_message text := btrim(coalesce(p_message, ''));
  v_settings public.social_publication_settings;
  -- p_link_override é mantido só por compatibilidade com o sistema já publicado: o endereço NUNCA vem do navegador.
  v_link text := null;
  v_host text;
  v_homologation boolean := false;
  -- Modo "só fotos" (fotos da matéria sem link nem cartão): preview.kind = 'photos' + preview.mediaIds.
  v_photos boolean := coalesce(p_preview->>'kind', '') = 'photos';
begin
  if v_uid is null or not public.staff_can_module_action('editorial', 'facebook_publicar') then
    raise exception 'Sem permissão para compartilhar matérias.' using errcode = '42501';
  end if;
  if p_network is distinct from 'facebook' then
    raise exception 'Rede social não disponível.' using errcode = '22023';
  end if;
  if p_mode not in ('on_publish', 'scheduled', 'manual') then
    raise exception 'Modalidade de compartilhamento inválida.' using errcode = '22023';
  end if;
  -- Texto opcional: vazio publica só o link com o cartão nativo.
  if char_length(v_message) > 5000 then
    raise exception 'O texto da publicação pode ter até 5.000 caracteres.' using errcode = '22023';
  end if;
  if p_request_key is null then
    raise exception 'Requisição sem identificador.' using errcode = '22023';
  end if;

  -- Automação (ao publicar/programado) só com a chave de produção; homologação só "agora" com endereço comprovável.
  select * into v_settings from public.social_publication_settings where id;
  if not coalesce(v_settings.facebook_enabled, false) then
    if not coalesce(v_settings.facebook_homologation_enabled, false) then
      raise exception 'Compartilhamento no Facebook ainda não liberado.' using errcode = '55000';
    end if;
    -- Homologação: link só "agora" com endereço comprovável; "só fotos" não usa endereço e pode ser programado.
    if p_mode <> 'manual' and not v_photos then
      raise exception 'Em homologação só é permitido "Compartilhar agora"; ao publicar e programado ficam desativados.' using errcode = '55000';
    end if;
    v_homologation := not v_photos;
  end if;

  -- Repetição da mesma requisição (duplo clique, reenvio do navegador): devolve o que já foi gravado.
  select * into v_existing from public.social_publications where request_key = p_request_key;
  if found then
    return v_existing;
  end if;

  -- Serializa pedidos da mesma matéria+rede (concorrência entre usuários/abas).
  perform pg_advisory_xact_lock(hashtextextended('social_publication:' || p_article_id::text || ':' || p_network, 0));

  select id, status, scheduled_at, published_at, slug into v_article from public.articles where id = p_article_id;
  if not found then
    raise exception 'Matéria não encontrada.' using errcode = 'P0002';
  end if;
  if v_article.status = 'archived' then
    raise exception 'Matéria arquivada não pode ser compartilhada.' using errcode = '22023';
  end if;

  if v_photos then
    if jsonb_typeof(p_preview->'mediaIds') is distinct from 'array'
       or jsonb_array_length(p_preview->'mediaIds') not between 1 and 10 then
      raise exception 'Escolha de 1 a 10 fotos da matéria.' using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(p_preview->'mediaIds') as m(id)
       where not (case when m.id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                       then exists (select 1 from public.article_media am where am.article_id = p_article_id and am.media_id = m.id::uuid)
                       else false end)
    ) then
      raise exception 'Alguma foto escolhida não pertence a esta matéria.' using errcode = '22023';
    end if;
  end if;

  -- Homologação: endereço original registrado na importação (site atual), conferido contra os hosts autorizados.
  -- Em produção o worker usa sempre o endereço oficial do portal novo (v_link nulo).
  if v_homologation then
    select s.source_url into v_link
      from public.article_external_sources s
     where s.article_id = p_article_id and s.provider = 'informativo_regional_legacy' and s.source_url is not null
     limit 1;
    if v_link is null then
      raise exception 'Esta matéria não tem endereço no site atual; na homologação só é possível compartilhar matérias importadas.' using errcode = '22023';
    end if;
    v_host := lower(substring(v_link from '^https://([^/:?#[:space:]]+)([/?#]|$)'));
    if v_host is null or not (v_host = any (coalesce(v_settings.homologation_hosts, array[]::text[])))
       or char_length(v_link) > 2048 or v_link !~ '^https://[^/[:space:]]+/[^[:space:]]*$' then
      raise exception 'O endereço original desta matéria não está num domínio autorizado para homologação.' using errcode = '22023';
    end if;
  end if;

  if p_mode = 'manual' and v_article.status <> 'published' then
    raise exception 'Só é possível compartilhar agora uma matéria já publicada.' using errcode = '22023';
  end if;
  if p_mode = 'on_publish' and v_article.status = 'published' then
    raise exception 'A matéria já está publicada: use "Compartilhar agora" ou programe data e hora.' using errcode = '22023';
  end if;
  if p_mode = 'scheduled' then
    if p_scheduled_for is null or p_scheduled_for < now() + interval '2 minutes' then
      raise exception 'Escolha uma data e hora futuras para o compartilhamento.' using errcode = '22023';
    end if;
    if v_article.status = 'scheduled' and v_article.scheduled_at is not null and p_scheduled_for < v_article.scheduled_at then
      raise exception 'O compartilhamento não pode ser programado para antes da publicação da matéria.' using errcode = '22023';
    end if;
  end if;

  select * into v_active from public.social_publications
   where article_id = p_article_id and network = p_network and status in ('scheduled', 'processing', 'uncertain')
   for update;
  if found then
    if v_active.status = 'processing' then
      raise exception 'Este compartilhamento já está sendo processado.' using errcode = '55000';
    end if;
    if v_active.status = 'uncertain' then
      raise exception 'Há um compartilhamento com situação incerta: confira a Página antes de tentar de novo.' using errcode = '55000';
    end if;
    -- Pedido ainda programado: atualiza texto/modalidade/horário (não cria outro).
    update public.social_publications
       set mode = p_mode,
           message = v_message,
           scheduled_for = case when p_mode = 'scheduled' then p_scheduled_for else null end,
           preview = coalesce(p_preview, '{}'::jsonb),
           link_override = v_link,
           homologation = v_homologation,
           next_attempt_at = null,
           updated_at = now()
     where id = v_active.id
     returning * into v_row;
    insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
    values (v_uid, 'articles', p_article_id, 'social_share_updated',
            jsonb_build_object('network', p_network, 'mode', p_mode, 'socialPublicationId', v_row.id,
                               'scheduledFor', v_row.scheduled_for));
    return v_row;
  end if;

  select * into v_last_published from public.social_publications
   where article_id = p_article_id and network = p_network and status = 'published'
   order by shared_at desc limit 1;
  if found and not coalesce(p_confirm_republish, false) then
    raise exception 'Esta matéria já foi compartilhada nesta rede. Confirme para publicar novamente.' using errcode = '23505';
  end if;

  insert into public.social_publications
    (article_id, network, mode, status, message, scheduled_for, preview, request_key, republish_of, requested_by,
     link_override, homologation)
  values
    (p_article_id, p_network, p_mode, 'scheduled', v_message,
     case when p_mode = 'scheduled' then p_scheduled_for else null end,
     coalesce(p_preview, '{}'::jsonb), p_request_key,
     case when v_last_published.id is not null then v_last_published.id else null end, v_uid,
     v_link, v_homologation)
  returning * into v_row;

  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_uid, 'articles', p_article_id,
          case when v_row.republish_of is null then 'social_share_requested' else 'social_share_republish_requested' end,
          jsonb_build_object('network', p_network, 'mode', p_mode, 'socialPublicationId', v_row.id,
                             'scheduledFor', v_row.scheduled_for, 'homologation', v_homologation, 'link', v_link));
  return v_row;
end;
$$;

create or replace function public.claim_social_publications(p_limit integer default 5)
returns setof public.social_publications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_full boolean;
  v_homologation boolean;
begin
  perform public.mark_stale_social_publications_uncertain();
  select coalesce(bool_or(facebook_enabled), false), coalesce(bool_or(facebook_homologation_enabled), false)
    into v_full, v_homologation from public.social_publication_settings;
  if not (v_full or v_homologation) then
    return;
  end if;
  return query
  with due as (
    select sp.id
      from public.social_publications sp
      join public.articles a on a.id = sp.article_id
     where sp.status = 'scheduled'
       and sp.network = 'facebook'
       and a.status = 'published' and a.published_at is not null and a.published_at <= now()
       and (sp.scheduled_for is null or sp.scheduled_for <= now())
       and (sp.next_attempt_at is null or sp.next_attempt_at <= now())
       -- Em homologação, somente "agora" com endereço comprovável; nada automático/programado.
       and (v_full or coalesce(sp.preview->>'kind', '') = 'photos'
            or (sp.homologation and sp.mode = 'manual' and sp.link_override is not null))
     order by coalesce(sp.scheduled_for, a.published_at), sp.created_at
     limit greatest(1, least(coalesce(p_limit, 5), 10))
     for update of sp skip locked
  )
  update public.social_publications s
     set status = 'processing', processing_started_at = now(), attempts = s.attempts + 1, updated_at = now()
    from due
   where s.id = due.id
  returning s.*;
end;
$$;


create or replace function public.invoke_social_publications_cron()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare bearer text;
begin
  perform public.mark_stale_social_publications_uncertain();
  if not exists (select 1 from public.social_publication_settings where facebook_enabled or facebook_homologation_enabled) then
    return; -- Desligado: nenhuma chamada à Vercel.
  end if;
  if not exists (
    select 1
      from public.social_publications sp
      join public.articles a on a.id = sp.article_id
     where sp.status = 'scheduled' and sp.network = 'facebook'
       and a.status = 'published' and a.published_at is not null and a.published_at <= now()
       and (sp.scheduled_for is null or sp.scheduled_for <= now())
       and (sp.next_attempt_at is null or sp.next_attempt_at <= now())
       and (coalesce(sp.preview->>'kind', '') = 'photos'
            or exists (select 1 from public.social_publication_settings st where st.facebook_enabled))
  ) then
    return; -- Fila vazia: nenhuma chamada à Vercel.
  end if;
  select decrypted_secret into bearer from vault.decrypted_secrets
   where name = 'edition_materias_cron_secret' limit 1;
  if bearer is null or length(bearer) < 32 then
    raise exception 'Compartilhamento em redes sociais sem segredo no Vault (edition_materias_cron_secret).';
  end if;
  perform net.http_get(
    url := 'https://controle.altnix.com.br/api/cron/social-publications',
    headers := jsonb_build_object('Authorization', 'Bearer ' || bearer),
    timeout_milliseconds := 60000
  );
end;
$$;

