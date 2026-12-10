-- Rollback de 20261215101000: remove as funções de envio. As colunas de resultado ficam (histórico de envio
-- preservado; nada é apagado). Links ativos continuam valendo até vencer ou serem revogados.
drop function if exists public.begin_client_pre_registration_whatsapp(uuid, uuid, boolean);
drop function if exists public.finish_client_pre_registration_whatsapp(uuid, uuid, text, text, text);
