-- Compartilhamento de matérias em redes sociais — Facebook (Página oficial) — 02/12/2026.
--
-- PREPARADA LOCALMENTE. NÃO APLICADA. Aplicar somente com autorização do proprietário, antes do deploy do sistema que a usa.
--
-- Arquitetura (reaproveita o que já existe, sem serviço externo novo):
--   * Uma linha por pedido de compartilhamento em public.social_publications. A coluna `network` admite hoje só 'facebook';
--     o Instagram entra depois ampliando o CHECK (mesma tabela, mesmas RPCs, mesmo worker), sem nova estrutura.
--   * Operador: RPCs SECURITY DEFINER que validam a permissão existente editorial/materias_publicar no próprio banco e fazem as
--     transições de estado de forma atômica (trava consultiva por matéria+rede, chave de requisição única, índices únicos).
--   * Envio real: rota /api/cron/social-publications (Vercel), acionada
--       - pelo pg_cron, a cada minuto, por public.invoke_social_publications_cron(), que SÓ chama a Vercel quando a chave de
--         ativação está ligada E existe compartilhamento vencido de matéria já publicada (mesmo padrão de
--         invoke_edition_materias_cron: fila vazia = nenhuma invocação);
--       - pela própria ação "Publicar agora"/"Compartilhar agora" do sistema (after()), para não esperar o minuto seguinte.
--     A reserva (claim) usa FOR UPDATE SKIP LOCKED: as duas vias nunca processam o mesmo item.
--   * Segurança contra duplicidade: um único pedido ativo por matéria+rede; um único "compartilhado" por matéria+rede, salvo
--     republicação confirmada pelo operador; resposta incerta da Meta (ou processamento interrompido) => status 'uncertain',
--     que NUNCA é reenviado automaticamente — só depois de o operador conferir a Página e confirmar.
--   * Chave de ativação: social_publication_settings.facebook_enabled = false (padrão). Desligada, o pg_cron não chama a
--     Vercel, o worker não reserva pedidos automáticos/programados e as RPCs recusam "ao publicar"/"em data e horário"
--     (nada fica acumulado para disparar em massa na ativação).
--   * Homologação (antes da troca do DNS): facebook_homologation_enabled = true permite SOMENTE "Compartilhar agora",
--     com o endereço público da matéria informado pelo operador (ex.: a mesma matéria no site atual em
--     informativoregional.net). O host precisa estar em homologation_hosts (padrão: só o domínio oficial) e o worker
--     comprova a correspondência (200 sem redirecionamento, og:url = endereço, og:title = título e, para matérias
--     importadas do site antigo, o mesmo identificador no endereço e no slug) antes de publicar. Nada de URL presumida.
--   * Tokens da Meta NÃO ficam no banco: variáveis server-side da Vercel (JORNALIR_FACEBOOK_PAGE_ID e
--     JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN), separadas das do WhatsApp.
--   * Sem cópia de imagens: o cartão do Facebook usa as tags Open Graph da matéria (capa já hospedada no R2).
--
-- Também expõe width/height da mídia em public_article_media (colunas acrescentadas no FIM da view, compatível com quem já
-- lê a view), para o portal emitir og:image:width/og:image:height — a Meta recomenda as dimensões para a imagem aparecer já
-- no primeiro compartilhamento.

-- 1) Chave de ativação (linha única) -------------------------------------------------------------------------------------
create table if not exists public.social_publication_settings (
  id boolean primary key default true check (id),
  facebook_enabled boolean not null default false,
  facebook_homologation_enabled boolean not null default false,
  homologation_hosts text[] not null default array['www.informativoregional.net', 'informativoregional.net']::text[],
  updated_at timestamptz not null default now()
);
alter table public.social_publication_settings add column if not exists facebook_homologation_enabled boolean not null default false;
alter table public.social_publication_settings add column if not exists homologation_hosts text[] not null
  default array['www.informativoregional.net', 'informativoregional.net']::text[];

insert into public.social_publication_settings (id, facebook_enabled) values (true, false)
on conflict (id) do nothing;

comment on table public.social_publication_settings is
  'Chaves do compartilhamento real em redes sociais. facebook_enabled=false (padrão): sem automação (ao publicar/programado) e sem acionamento pelo pg_cron. facebook_homologation_enabled: somente "Compartilhar agora" com endereço público comprovado num host de homologation_hosts. Alterar somente com autorização do proprietário (SQL/service_role).';

alter table public.social_publication_settings enable row level security;
revoke all on public.social_publication_settings from anon, authenticated;
-- Equipe editorial pode LER a situação (o editor mostra "integração desativada"); ninguém altera pelo navegador.
grant select on public.social_publication_settings to authenticated;
drop policy if exists social_publication_settings_staff_read on public.social_publication_settings;
create policy social_publication_settings_staff_read on public.social_publication_settings
  for select to authenticated using (public.has_staff_module_access('editorial', false));

-- 2) Pedidos de compartilhamento --------------------------------------------------------------------------------------------
create table if not exists public.social_publications (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references public.articles(id) on delete restrict,
  network text not null check (network in ('facebook')),
  -- on_publish: quando a matéria entrar no ar; scheduled: data/hora escolhida (nunca antes da publicação); manual: agora.
  mode text not null check (mode in ('on_publish', 'scheduled', 'manual')),
  status text not null default 'scheduled'
    check (status in ('scheduled', 'processing', 'published', 'failed', 'uncertain', 'cancelled')),
  message text not null check (char_length(btrim(message)) between 1 and 5000),
  scheduled_for timestamptz,
  -- Dados do cartão no momento do pedido (título/descrição/imagem vindos da matéria), só para histórico e prévia.
  preview jsonb not null default '{}'::jsonb,
  link_url text,
  -- Homologação: endereço público informado pelo operador (host autorizado em homologation_hosts); nulo em produção.
  link_override text check (link_override is null or (link_override ~ '^https://[^/[:space:]]+/[^[:space:]]*$' and char_length(link_override) <= 2048)),
  homologation boolean not null default false,
  request_key uuid not null,
  republish_of uuid references public.social_publications(id),
  requested_by uuid not null references public.profiles(id),
  cancelled_by uuid references public.profiles(id),
  cancelled_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz,
  processing_started_at timestamptz,
  external_post_id text,
  external_url text,
  shared_at timestamptz,
  error_kind text check (error_kind is null or error_kind in
    ('auth', 'permission', 'rate_limit', 'temporary', 'rejected', 'site_unavailable', 'domain_not_allowed',
     'not_configured', 'uncertain', 'interrupted')),
  last_error text check (last_error is null or char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint social_publications_request_key_unique unique (request_key),
  constraint social_publications_schedule_check check (mode <> 'scheduled' or scheduled_for is not null),
  constraint social_publications_published_check check (status <> 'published' or (external_post_id is not null and shared_at is not null))
);

comment on table public.social_publications is
  'Compartilhamentos de matérias em redes sociais (hoje: Página do Facebook). Histórico completo: quem pediu, texto, quando, ID/URL retornados pela Meta, tentativas e erro sanitizado. Sem tokens.';

-- Um único pedido ativo (programado, em processamento ou incerto) por matéria e rede — concorrência e clique duplo.
create unique index if not exists social_publications_one_active
  on public.social_publications (article_id, network)
  where status in ('scheduled', 'processing', 'uncertain');
-- Um único compartilhamento "original" por matéria e rede; republicar exige vínculo explícito (republish_of).
create unique index if not exists social_publications_one_original_published
  on public.social_publications (article_id, network)
  where status = 'published' and republish_of is null;
create index if not exists social_publications_article_idx on public.social_publications (article_id, created_at desc);
create index if not exists social_publications_pending_idx on public.social_publications (status, scheduled_for)
  where status in ('scheduled', 'processing');

alter table public.social_publications enable row level security;
revoke all on public.social_publications from anon, authenticated;
grant select on public.social_publications to authenticated;
drop policy if exists social_publications_staff_read on public.social_publications;
create policy social_publications_staff_read on public.social_publications
  for select to authenticated using (public.has_staff_module_access('editorial', false));
-- Escrita somente pelas RPCs abaixo (operador) e pelo worker (service_role).

-- 3) Operador: pedir / editar o pedido programado / republicar com confirmação ------------------------------------------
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
  v_link text := nullif(btrim(coalesce(p_link_override, '')), '');
  v_host text;
  v_homologation boolean := false;
begin
  if v_uid is null or not public.staff_can_module_action('editorial', 'materias_publicar') then
    raise exception 'Sem permissão para compartilhar matérias.' using errcode = '42501';
  end if;
  if p_network is distinct from 'facebook' then
    raise exception 'Rede social não disponível.' using errcode = '22023';
  end if;
  if p_mode not in ('on_publish', 'scheduled', 'manual') then
    raise exception 'Modalidade de compartilhamento inválida.' using errcode = '22023';
  end if;
  if char_length(v_message) < 1 or char_length(v_message) > 5000 then
    raise exception 'Escreva o texto da publicação (até 5.000 caracteres).' using errcode = '22023';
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
    if p_mode <> 'manual' then
      raise exception 'Em homologação só é permitido "Compartilhar agora"; ao publicar e programado ficam desativados.' using errcode = '55000';
    end if;
    if v_link is null then
      raise exception 'Informe o endereço público da matéria para a homologação.' using errcode = '22023';
    end if;
    v_homologation := true;
  end if;
  if v_link is not null then
    if not v_homologation then
      raise exception 'Com o compartilhamento definitivo ligado, o endereço é sempre o oficial da matéria.' using errcode = '22023';
    end if;
    v_host := lower(substring(v_link from '^https://([^/:?#[:space:]]+)([/?#]|$)'));
    if v_host is null or not (v_host = any (coalesce(v_settings.homologation_hosts, array[]::text[]))) then
      raise exception 'Endereço não autorizado para homologação (use o domínio oficial do portal).' using errcode = '22023';
    end if;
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
  if v_uid is null or not public.staff_can_module_action('editorial', 'materias_publicar') then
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

-- Tentar novamente: falha conhecida volta para a fila; situação incerta exige confirmação explícita de que o operador
-- conferiu a Página e a publicação NÃO existe.
create or replace function public.retry_social_publication(p_id uuid, p_confirm_not_published boolean default false)
returns public.social_publications
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.social_publications;
  v_current public.social_publications;
begin
  if v_uid is null or not public.staff_can_module_action('editorial', 'materias_publicar') then
    raise exception 'Sem permissão para compartilhar matérias.' using errcode = '42501';
  end if;
  select * into v_current from public.social_publications where id = p_id for update;
  if not found then
    raise exception 'Compartilhamento não encontrado.' using errcode = 'P0002';
  end if;
  if v_current.status = 'uncertain' and not coalesce(p_confirm_not_published, false) then
    raise exception 'Confirme que conferiu a Página e que a publicação não foi feita.' using errcode = '55000';
  end if;
  if v_current.status not in ('failed', 'uncertain') then
    raise exception 'Somente compartilhamentos com falha podem ser repetidos.' using errcode = '55000';
  end if;
  if not exists (select 1 from public.social_publication_settings s where s.facebook_enabled
                 or (s.facebook_homologation_enabled and v_current.homologation and v_current.mode = 'manual')) then
    raise exception 'Compartilhamento no Facebook ainda não liberado para esta tentativa.' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('social_publication:' || v_current.article_id::text || ':' || v_current.network, 0));
  begin
    update public.social_publications
       set status = 'scheduled', mode = case when mode = 'scheduled' then 'manual' else mode end,
           scheduled_for = null, next_attempt_at = null, processing_started_at = null,
           error_kind = null, last_error = null, updated_at = now()
     where id = p_id
     returning * into v_row;
  exception when unique_violation then
    raise exception 'Já existe outro compartilhamento ativo ou concluído para esta matéria.' using errcode = '23505';
  end;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (v_uid, 'articles', v_row.article_id, 'social_share_retry',
          jsonb_build_object('network', v_row.network, 'socialPublicationId', v_row.id,
                             'previousStatus', v_current.status, 'confirmedNotPublished', coalesce(p_confirm_not_published, false)));
  return v_row;
end;
$$;

revoke all on function public.request_social_publication(uuid, text, text, text, timestamptz, uuid, jsonb, boolean, text) from public, anon;
revoke all on function public.cancel_social_publication(uuid) from public, anon;
revoke all on function public.retry_social_publication(uuid, boolean) from public, anon;
grant execute on function public.request_social_publication(uuid, text, text, text, timestamptz, uuid, jsonb, boolean, text) to authenticated;
grant execute on function public.cancel_social_publication(uuid) to authenticated;
grant execute on function public.retry_social_publication(uuid, boolean) to authenticated;

-- 4) Worker (service_role) -----------------------------------------------------------------------------------------------
-- Processamento interrompido (queda da função, timeout) não volta para a fila: vira 'uncertain' para conferência humana.
create or replace function public.mark_stale_social_publications_uncertain()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  update public.social_publications
     set status = 'uncertain', error_kind = 'interrupted', updated_at = now(),
         last_error = 'Processamento interrompido sem confirmação da Meta. Confira a Página antes de tentar novamente.'
   where status = 'processing' and processing_started_at < now() - interval '10 minutes';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Vencido = programado, matéria publicada e no ar (published_at <= agora), horário atingido e sem espera de nova tentativa.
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
       and (v_full or (sp.homologation and sp.mode = 'manual' and sp.link_override is not null))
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

-- Conclusão guardada pelo status 'processing' (nunca sobrescreve um item cancelado/concluído por outra via).
create or replace function public.finish_social_publication(
  p_id uuid,
  p_outcome text,               -- published | failed | uncertain | retry
  p_external_post_id text default null,
  p_external_url text default null,
  p_link_url text default null,
  p_error_kind text default null,
  p_error text default null,
  p_retry_at timestamptz default null
) returns public.social_publications
language plpgsql
security definer
set search_path = ''
as $$
declare v_row public.social_publications;
begin
  if p_outcome not in ('published', 'failed', 'uncertain', 'retry') then
    raise exception 'Resultado inválido.' using errcode = '22023';
  end if;
  update public.social_publications
     set status = case p_outcome when 'retry' then 'scheduled' else p_outcome end,
         external_post_id = case when p_outcome = 'published' then p_external_post_id else external_post_id end,
         external_url = case when p_outcome = 'published' then p_external_url else external_url end,
         shared_at = case when p_outcome = 'published' then now() else shared_at end,
         link_url = coalesce(p_link_url, link_url),
         error_kind = case when p_outcome = 'published' then null else p_error_kind end,
         last_error = case when p_outcome = 'published' then null else left(p_error, 300) end,
         next_attempt_at = case when p_outcome = 'retry' then coalesce(p_retry_at, now() + interval '5 minutes') else null end,
         processing_started_at = null,
         updated_at = now()
   where id = p_id and status = 'processing'
   returning * into v_row;
  if not found then
    return null;
  end if;
  insert into public.audit_events (user_id, entity_type, entity_id, action, metadata)
  values (null, 'articles', v_row.article_id,
          case p_outcome when 'published' then 'social_share_published' when 'retry' then 'social_share_retry_scheduled'
                         when 'uncertain' then 'social_share_uncertain' else 'social_share_failed' end,
          jsonb_build_object('network', v_row.network, 'socialPublicationId', v_row.id, 'attempts', v_row.attempts,
                             'externalPostId', v_row.external_post_id, 'errorKind', v_row.error_kind,
                             'origin', 'worker:social-publications'));
  return v_row;
end;
$$;

revoke all on function public.mark_stale_social_publications_uncertain() from public, anon, authenticated;
revoke all on function public.claim_social_publications(integer) from public, anon, authenticated;
revoke all on function public.finish_social_publication(uuid, text, text, text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_social_publications(integer) to service_role;
grant execute on function public.finish_social_publication(uuid, text, text, text, text, text, text, timestamptz) to service_role;

-- 5) Acionador (pg_cron + pg_net + Vault), igual a invoke_edition_materias_cron -------------------------------------------
create or replace function public.invoke_social_publications_cron()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare bearer text;
begin
  perform public.mark_stale_social_publications_uncertain();
  if not exists (select 1 from public.social_publication_settings where facebook_enabled) then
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

revoke all on function public.invoke_social_publications_cron() from public, anon, authenticated;

-- Job de minuto criado DESATIVADO (como o financeiro). Ativar só na homologação: cron.alter_job(..., active := true)
-- e social_publication_settings.facebook_enabled = true.
do $$
declare v_job bigint;
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'social-publications-worker';
  v_job := cron.schedule('social-publications-worker', '* * * * *', 'select public.invoke_social_publications_cron();');
  perform cron.alter_job(job_id := v_job, active := false);
end $$;

-- 6) Dimensões da imagem para og:image:width/height (colunas novas no fim; o restante da view é idêntico) ----------------
create or replace view public.public_article_media as
 select am.article_id,
    am.media_id,
    am.role,
    am.sort_order,
    ma.public_url as url,
    ma.alt_text,
    coalesce(am.caption_override, ma.caption) as caption,
    coalesce(am.credit_override, ma.credit) as credit,
    ma.width,
    ma.height
   from public.article_media am
     join public.articles a on a.id = am.article_id and a.status = 'published'::text
     join public.media_assets ma on ma.id = am.media_id;
