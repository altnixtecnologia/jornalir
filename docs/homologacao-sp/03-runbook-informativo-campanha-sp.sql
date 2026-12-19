-- RUNBOOK (NÃO EXECUTAR sem autorização do proprietário) — Altnix Informativo (projeto vzrywxsslnrusiucshva)
-- Objetivo: criar a CAMPANHA do anunciante piloto e marcar nela os itens da playlist do painel, reaproveitando as tabelas
-- existentes (public.campaigns e public.playlist_items.campaign_id). Não cria cadastro paralelo, contrato legado nem cobrança.
-- Pré-requisitos: ad_clients do piloto já existe e está vinculado (jornalir_client_id = id do cliente no Jornal IR);
-- mídia do piloto já cadastrada em media_assets com ad_client_id do piloto; playlist do painel LED conhecida.
-- Executar por tools\sb-sql.ps1, um passo por vez, conferindo o resultado do passo anterior.

-- 0) Conferência (somente leitura)
-- select id, name, status, jornalir_client_id from public.ad_clients where jornalir_client_id = '<UUID_DO_CLIENTE_NO_JORNAL>';
-- select id, name from public.playlists where id = '<PLAYLIST_DO_PAINEL>';
-- select id, title from public.media_assets where ad_client_id = '<AD_CLIENT_ID>' and deleted_at is null;

-- 1) Campanha (sem datas: a janela de exibição fica no próprio item; payment_required=false porque não há cobrança)
-- insert into public.campaigns (client_id, ad_client_id, name, status, payment_required)
-- values ('00000000-0000-0000-0000-000000000001', '<AD_CLIENT_ID>', 'SP Material de Construção — permuta painel LED', 'active', false)
-- returning id;

-- 2) Marcar os itens da playlist que pertencem ao anunciante (somente os sem campanha)
-- update public.playlist_items pi set campaign_id = '<CAMPAIGN_ID>'
--  where pi.playlist_id = '<PLAYLIST_DO_PAINEL>' and pi.campaign_id is null
--    and exists (select 1 from public.media_assets m where m.id = pi.media_id and m.ad_client_id = '<AD_CLIENT_ID>' and m.deleted_at is null);

-- 3) Verificação (somente leitura): itens marcados e campanha elegível ao vínculo do Jornal IR
-- select count(*) from public.playlist_items where campaign_id = '<CAMPAIGN_ID>';
-- select * from public.jornalir_list_binding_campaigns('<UUID_DO_CLIENTE_NO_JORNAL>', '<SERVICE_ID_NO_JORNAL>');

-- Observações
-- * Item COM campaign_id só é elegível quando a projeção do serviço estiver 'authorized'/'grace' (portão de entrega ainda fechado).
-- * Item SEM campaign_id de anunciante comum fica inelegível quando o portão abrir (só o contrato interno permanente é exceção).
-- * Salvar a playlist no editor preserva campaign_id dos itens existentes, mas itens NOVOS adicionados no editor entram sem campanha:
--   repetir o passo 2 depois de incluir novas mídias do piloto.
-- * Reversão: update public.playlist_items set campaign_id = null where campaign_id = '<CAMPAIGN_ID>'; e só então remover a campanha
--   se não houver vínculo (service_projection) — nunca apagar campanha vinculada.
