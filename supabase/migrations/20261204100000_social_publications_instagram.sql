-- Jornal IR — compartilhamento no Instagram, primeira versão (03/12/2026). SOMENTE LOCAL até autorização.
--
-- Reaproveita a estrutura do Facebook: mesma tabela public.social_publications (histórico, duplicidade por matéria+rede,
-- finalização, auditoria, estado incerto), mas com RPCs próprias para NÃO alterar nenhuma função do Facebook já
-- homologado (request/retry/claim/invoke do Facebook ficam idênticas).
--   * Somente "Compartilhar agora" (manual), processado na hora pelo pedido do operador — sem pg_cron, sem fila periódica.
--   * Chave própria social_publication_settings.instagram_enabled (padrão false).
--   * Legenda (coluna message) até 2.200 caracteres (limite oficial); a matéria precisa estar publicada.
--   * preview.excessConfirmed: confirmação explícita para publicar só as 39 primeiras quando houver 40+ fotos.
-- Reaplicável.

alter table public.social_publications drop constraint if exists social_publications_network_check;
alter table public.social_publications add constraint social_publications_network_check
  check (network in ('facebook', 'instagram'));

alter table public.social_publication_settings add column if not exists instagram_enabled boolean not null default false;
comment on column public.social_publication_settings.instagram_enabled is
  'Instagram: somente "Compartilhar agora" (fotos da matéria em 4:5). false = nada é aceito. Alterar só com autorização do proprietário.';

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
  if v_uid is null or not public.staff_can_module_action('editorial', 'materias_publicar') then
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
           error_kind = null, last_error = null, updated_at = now()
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

-- Reserva só pedidos do Instagram (manuais) com a chave ligada; o Facebook continua com claim_social_publications.
create or replace function public.claim_instagram_publications(p_limit integer default 2)
returns setof public.social_publications
language plpgsql security definer set search_path = '' as $$
begin
  perform public.mark_stale_social_publications_uncertain();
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
     set status = 'processing', processing_started_at = now(), attempts = s.attempts + 1, updated_at = now()
    from due
   where s.id = due.id
  returning s.*;
end $$;

revoke all on function public.request_instagram_publication(uuid, text, uuid, jsonb, boolean) from public, anon;
grant execute on function public.request_instagram_publication(uuid, text, uuid, jsonb, boolean) to authenticated;
revoke all on function public.retry_instagram_publication(uuid, boolean) from public, anon;
grant execute on function public.retry_instagram_publication(uuid, boolean) to authenticated;
revoke all on function public.claim_instagram_publications(integer) from public, anon, authenticated;
grant execute on function public.claim_instagram_publications(integer) to service_role;

-- Validade da credencial do Instagram nos alertas de credenciais (migration 20261203200000, quando aplicada).
-- Token de usuário do sistema do Meta ("Painel IR System User"), informado sem expiração definida; a depuração da Meta
-- (debug_token) exige token do aplicativo e não pôde confirmar — por isso nenhuma data é registrada (nada é inventado).
-- Sem data, não há aviso de vencimento; a recusa antecipada (autenticação/permissão) gera aviso imediato. Datas podem
-- ser preenchidas depois em Configurações › Validade das credenciais.
do $$
begin
  if to_regclass('public.integration_credentials') is not null then
    insert into public.integration_credentials
      (provider, account_ref, account_label, token_expires_on, data_access_expires_on, data_access_precision, last_renewed_on, notes)
    values
      ('instagram', '17841416342007455', 'Perfil @jornal.informativoregional', null, null, 'approximate', date '2026-12-03',
       'Aplicativo Painel IR, usuário do sistema; token sem expiração definida (informado pelo proprietário).')
    on conflict (provider, account_ref) do nothing;
  end if;
end $$;
