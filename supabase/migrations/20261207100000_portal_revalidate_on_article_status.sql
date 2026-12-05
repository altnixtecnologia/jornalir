-- Aviso de invalidação do cache do portal quando uma matéria ENTRA ou SAI do ar — 03/12/2026 (Módulo 1, cache).
--
-- PREPARADA LOCALMENTE. NÃO APLICADA. Aplicar somente com autorização do proprietário.
--
-- Por quê: a publicação programada é feita pelo próprio banco (pg_cron -> publish_due_scheduled_articles), sem passar
-- pelo sistema; portanto o sistema não consegue avisar o portal. Este gatilho cobre essa transição (e qualquer outra
-- entrada/saída do ar), chamando a rota autenticada do portal (/api/revalidar) pelo pg_net (assíncrono, não bloqueia a
-- transação). Sem a migration, o portal continua correto: a matéria aparece pela expiração de segurança (60 s).
--
-- Configuração (Vault, nunca em texto na migration):
--   portal_revalidate_url    = https://<domínio do portal>/api/revalidar
--   portal_revalidate_secret = mesmo valor de PORTAL_REVALIDATE_SECRET do projeto do portal (>= 32 caracteres)
-- Sem qualquer um dos dois, o gatilho não faz nada (nenhuma chamada).
--
-- Sem avisos duplicados nem desnecessários (ajuste após a revisão preliminar):
--   * Alterações feitas pela API (PostgREST: session_user = 'authenticator') NÃO avisam: o sistema administrativo já
--     avisa o portal depois de gravar. O gatilho cobre só o que acontece DENTRO do banco: o pg_cron
--     (publish_due_scheduled_articles, que faz UPDATE real de status 'scheduled' -> 'published') e SQL manual.
--   * No máximo UM aviso por transação (uma execução do pg_cron que publica várias matérias gera um único aviso).
--   * Só entrada/saída do ar dispara; mudanças de título, texto ou rascunho -> ajuste não disparam.
-- O pg_net só envia depois do COMMIT (fila transacional): se a transação for desfeita, nada é enviado.
-- Não altera publish_due_scheduled_articles, permissões, RLS nem dados. Falha do pg_net nunca desfaz a publicação.

create or replace function public.notify_portal_article_visibility()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  -- Escrita pela API: o sistema já avisou o portal (evita aviso duplicado da mesma publicação).
  if session_user = 'authenticator' then
    return null;
  end if;
  -- Um aviso por transação basta (invalidação por tag cobre todas as matérias).
  if coalesce(current_setting('ir.portal_revalidate_sent', true), '') = '1' then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'portal_revalidate_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'portal_revalidate_secret' limit 1;
  if v_url is null or v_secret is null or char_length(v_secret) < 32 or v_url !~ '^https://[^/[:space:]]+/api/revalidar$' then
    return null;
  end if;
  begin
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('events', jsonb_build_array('article')),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
      timeout_milliseconds := 3000
    );
    perform set_config('ir.portal_revalidate_sent', '1', true);
  exception when others then
    -- Nunca desfaz a publicação; o portal se atualiza pela expiração de segurança.
    raise warning 'notify_portal_article_visibility: aviso não enfileirado (%)', sqlstate;
  end;
  return null;
end $$;

revoke all on function public.notify_portal_article_visibility() from public, anon, authenticated;

drop trigger if exists articles_notify_portal_visibility on public.articles;
create trigger articles_notify_portal_visibility
  after update of status on public.articles
  for each row
  when (old.status is distinct from new.status and (old.status = 'published' or new.status = 'published'))
  execute function public.notify_portal_article_visibility();

comment on function public.notify_portal_article_visibility() is
  'Avisa o portal (POST /api/revalidar, evento article) quando uma matéria entra ou sai do ar por dentro do banco (pg_cron da publicação programada, SQL manual). Escritas pela API (authenticator) são avisadas pelo sistema. Um aviso por transação. Lê URL e segredo do Vault; sem eles, não faz nada. Falha nunca desfaz a publicação.';
