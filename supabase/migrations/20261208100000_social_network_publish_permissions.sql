-- Permissões individuais de publicação nas redes sociais e correção da leitura do painel (04/12/2026).
--
-- CAUSA DO PROBLEMA RELATADO (operadores não conseguiam publicar nas redes):
--   as políticas de LEITURA de social_publication_settings e social_publications (20261202200000) usavam
--   has_staff_module_access('editorial'), que consulta a tabela ANTIGA staff_module_permissions. Os operadores
--   cadastrados pela tela atual de usuários têm o Editorial em staff_module_visibility (modelo vigente, usado por
--   staff_can_see_module/staff_can_module_action) e nenhuma linha na tabela antiga. Resultado: o painel do editor não
--   lia as configurações (Facebook aparecia "não instalado"; Instagram "não liberado") nem o histórico, embora as
--   RPCs e as Server Actions autorizassem o operador. Proprietário e administradores passavam pelo papel.
--
-- O QUE ESTA MIGRATION FAZ (aditiva):
--   1. Catálogo: novas ações editorial/facebook_publicar e editorial/instagram_publicar na CHECK known_pair
--      (mesma lista do catálogo apps/sistema/src/lib/permissions/staffPermissionsCatalog.ts).
--   2. Preserva os acessos legítimos atuais: quem HOJE tem materias_publicar permitido (e por isso já estava autorizado
--      a compartilhar pelas regras vigentes) recebe as duas novas ações. Ninguém mais recebe nada; o proprietário pode
--      desmarcar depois na tela de usuários. Admin/owner continuam liberados pelo papel (staff_can_module_action).
--   3. Leitura do painel: as duas políticas passam a usar staff_can_see_module('editorial'), a regra vigente do módulo.
--   4. RPCs do Facebook (pedir, cancelar, tentar de novo) exigem facebook_publicar; as do Instagram (pedir, tentar de
--      novo) exigem instagram_publicar. Corpos copiados das versões mais recentes; SÓ a permissão exigida mudou.
--   "Publicar e agendar matérias no portal" continua sendo materias_publicar (sem mudança).
--
-- Nada é publicado, nenhuma linha de social_publications é alterada.
-- Reversão: reaplicar as funções de 20261203100000/20261202200000/20261204100000/20261205100000, as políticas de
-- 20261202200000 e a CHECK de 20261128090000 (as linhas concedidas podem ficar: não têm efeito sem a CHECK/funções).

alter table public.staff_module_action_permissions
  drop constraint if exists staff_module_actions_known_pair;

alter table public.staff_module_action_permissions
  add constraint staff_module_actions_known_pair check (
    (module_key = 'editorial' and action_key in ('materias_criar', 'materias_editar', 'materias_publicar', 'materias_arquivar', 'midias_gerenciar', 'edicoes_gerenciar', 'facebook_publicar', 'instagram_publicar'))
    or (module_key = 'clientes' and action_key in ('clientes_criar', 'clientes_editar'))
    or (module_key = 'assinaturas' and action_key in ('assinaturas_criar', 'assinaturas_editar', 'assinaturas_ativar', 'assinaturas_suspender', 'assinaturas_cancelar'))
    or (module_key = 'configuracoes' and action_key in ('patrocinadores_gerenciar', 'valores_assine_gerenciar'))
    or (module_key = 'publicidade' and action_key in ('produtos_gerenciar', 'solicitacoes_gerenciar', 'propostas_criar', 'propostas_editar', 'propostas_aprovar', 'vendas_criar', 'vendas_editar', 'vendas_cancelar', 'locacao_equipamentos_gerenciar', 'locacao_reservas_gerenciar', 'locacao_vistorias_registrar', 'contratos_preparar', 'contratos_revisar', 'contratos_assinar', 'valores_negociar'))
    or (module_key = 'nfse' and action_key in ('rascunhos_criar', 'rascunhos_editar', 'notas_emitir', 'notas_cancelar', 'documentos_consultar', 'documentos_enviar', 'perfis_servico_gerenciar', 'configuracoes_gerenciar'))
    or (module_key = 'aniversariantes' and action_key in ('aniversariantes_gerenciar', 'mensagens_gerenciar'))
  ) not valid;

do $validate$
begin
  alter table public.staff_module_action_permissions validate constraint staff_module_actions_known_pair;
exception when check_violation then
  raise warning 'staff_module_actions_known_pair permanece NOT VALID: existem linhas antigas fora do catálogo; revisar antes de validar.';
end;
$validate$;

-- 2. Preserva o acesso efetivo de hoje (somente quem já tem materias_publicar permitido).
insert into public.staff_module_action_permissions (profile_id, module_key, action_key, allowed)
select a.profile_id, 'editorial', n.action_key, true
  from public.staff_module_action_permissions a
  cross join (values ('facebook_publicar'), ('instagram_publicar')) as n(action_key)
 where a.module_key = 'editorial' and a.action_key = 'materias_publicar' and a.allowed
on conflict (profile_id, module_key, action_key) do nothing;

-- 3. Leitura do painel pela regra vigente do módulo.
drop policy if exists social_publication_settings_staff_read on public.social_publication_settings;
create policy social_publication_settings_staff_read on public.social_publication_settings
  for select to authenticated using ((select public.staff_can_see_module('editorial')));

drop policy if exists social_publications_staff_read on public.social_publications;
create policy social_publications_staff_read on public.social_publications
  for select to authenticated using ((select public.staff_can_see_module('editorial')));

-- 4. RPCs: permissão por rede (corpos idênticos às versões vigentes, exceto a ação exigida).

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
    if p_mode <> 'manual' then
      raise exception 'Em homologação só é permitido "Compartilhar agora"; ao publicar e programado ficam desativados.' using errcode = '55000';
    end if;
    v_homologation := true;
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
  if v_uid is null or not public.staff_can_module_action('editorial', 'facebook_publicar') then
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

create or replace function public.retry_instagram_publication(p_id uuid, p_confirm_not_published boolean default false)
returns public.social_publications
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.social_publications;
  v_current public.social_publications;
begin
  if v_uid is null or not public.staff_can_module_action('editorial', 'instagram_publicar') then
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

grant execute on function public.request_social_publication(uuid, text, text, text, timestamptz, uuid, jsonb, boolean, text) to authenticated;
grant execute on function public.cancel_social_publication(uuid) to authenticated;
grant execute on function public.retry_social_publication(uuid, boolean) to authenticated;
grant execute on function public.request_instagram_publication(uuid, text, uuid, jsonb, boolean) to authenticated;
grant execute on function public.retry_instagram_publication(uuid, boolean) to authenticated;
