-- ENCERRAMENTO GERAL DAS SESSÕES DO IR CONTROLE — procedimento preparado em 06/12/2026 (revisado no mesmo dia).
-- NÃO EXECUTADO. Execução real só com autorização específica do proprietário, DEPOIS do deploy da versão com
-- encerramento por inatividade e DEPOIS de avisar a equipe (salvar o que estiver aberto). Rodar etapa por etapa no
-- editor SQL do Supabase ou psql (que não usam sessão do Auth), conferindo cada saída. Nenhuma etapa imprime token.
--
-- OBJETIVO: abas antigas (código anterior, sem inatividade) param de renovar a sessão e, em seguida, de manter
-- assinaturas Realtime. Quem entrar de novo já carrega a versão nova.
--
-- ISOLAMENTO (conferido no código em 06/12/2026):
--   Afetado: SOMENTE auth.sessions (e, em cascata, auth.refresh_tokens) de contas da equipe do IR Controle
--     (staff_memberships + profiles.role owner/admin/operator). Inclui o app Android do IR Controle
--     (com.jornalir.controle), que é uma WebView de controle.altnix.com.br — é o mesmo IR Controle.
--   NÃO afetado:
--     - contas, senhas, perfis, permissões, cadastros, preferências e dispositivos de notificação (web push e nativos);
--     - sessões de contas que NÃO são equipe neste projeto (etapa 0 mostra quantas e confirma que ficam);
--     - portal público e app Android do portal (com.jornalir → jornalir.vercel.app): sem login;
--     - TV pareada: cookie próprio do dispositivo, sem sessão do Auth;
--     - signatários de contrato: link com token próprio, sem sessão do Auth;
--     - Altnix Informativo e Altnix Platform: outros projetos Supabase.
--   O `signOut` normal do IR Controle já usa scope "local" (só a sessão daquele navegador); este procedimento é o
--   único que encerra várias sessões de uma vez, e só da equipe.
--
-- O QUE A REVOGAÇÃO FAZ — E O QUE NÃO FAZ (não presumir efeito imediato):
--   - Na hora: o refresh token deixa de existir; o middleware recusa a próxima navegação (getUser() exige a sessão);
--     nenhuma aba consegue renovar o JWT.
--   - NÃO na hora: o access token JWT já emitido continua válido até o `exp` (PostgREST e Realtime aceitam até lá).
--     Uma aba antiga aberta continua com as assinaturas `postgres_changes` vivas até: (a) o SDK tentar renovar e
--     receber recusa → evento SIGNED_OUT → o AuthGate antigo leva ao login e as assinaturas caem; ou (b) o Realtime
--     encerrar o canal ao vencer o `exp` do JWT. Aba congelada/oculta pelo navegador pode ficar sem nenhum dos dois até
--     o servidor derrubar o socket por falta de heartbeat.
--   - Por isso o prazo real é o MAIOR `exp` entre as assinaturas antigas (etapa 0), não o horário da etapa 2.
--   - Sucesso = sessões da equipe = 0 logo após a etapa 2 E assinaturas criadas ANTES da etapa 2 = 0 depois do prazo.
--     As assinaturas novas (pessoas que entraram de novo) são esperadas: enquanto o piloto Broadcast estiver
--     desligado, o painel continua usando `postgres_changes`; o WAL só para de ser lido quando não há painel aberto.
--
-- REVERSÃO: não há o que restaurar — ninguém perde dados; cada pessoa só entra de novo. Antes da etapa 2, basta não
-- executar. (Recriar sessões apagadas reativaria justamente as abas antigas, contrariando o objetivo.)

-- ETAPA 0 — leitura (pré-conferência). Anotar todos os números.
-- 0a. Sessões: equipe x demais (as demais NÃO serão tocadas).
with equipe as (
  select p.id from public.profiles p
  join public.staff_memberships m on m.profile_id = p.id
  where p.role in ('owner','admin','operator')
)
select count(distinct s.user_id) filter (where s.user_id in (select id from equipe)) as pessoas_da_equipe_com_sessao,
       count(*) filter (where s.user_id in (select id from equipe))                as sessoes_da_equipe,
       count(*) filter (where s.user_id not in (select id from equipe))            as sessoes_fora_da_equipe_preservadas,
       count(*)                                                                    as sessoes_no_projeto,
       (select count(*) from public.notification_push_subscriptions where enabled) as inscricoes_push_ativas,
       (select count(*) from public.native_push_devices)                           as aparelhos_nativos
from auth.sessions s;

-- 0b. Assinaturas Realtime `postgres_changes` (realtime.subscription; Broadcast/Presence não aparecem aqui) por
--     origem, com o prazo máximo do JWT de cada grupo. "sem_sub" = papel anon/serviço.
select case when (claims->>'sub') is null then 'sem_sub'
            when (claims->>'sub')::uuid in (select m.profile_id from public.staff_memberships m) then 'equipe'
            else 'outra_conta' end                                   as origem,
       claims_role::text                                            as papel,
       count(*)                                                     as assinaturas,
       count(distinct claims->>'sub')                               as pessoas,
       min(created_at)                                              as mais_antiga,
       to_timestamp(max((claims->>'exp')::bigint))                  as prazo_maximo_jwt
from realtime.subscription
group by 1, 2
order by 1, 2;

-- 0c. Por pessoa (sem tokens nem IP), para comunicar quem será desconectado.
select p.name, p.role, count(s.id) as sessoes, max(coalesce(s.refreshed_at, s.updated_at, s.created_at)) as ultimo_uso
from auth.sessions s
join public.profiles p on p.id = s.user_id
join public.staff_memberships m on m.profile_id = p.id
where p.role in ('owner','admin','operator')
group by p.name, p.role
order by ultimo_uso desc nulls last;

-- ETAPA 1 — retrato do WAL ANTES (apêndice A de docs/MEDICAO-B-CONSUMO-20261206.md) e anotar o horário T0.
select now() as t0;

-- ETAPA 2 — EXECUÇÃO (somente com autorização). Transação com conferência do número esperado da etapa 0a.
-- Substituir :esperado pelo número de sessoes_da_equipe lido na etapa 0a. Se diferir, a transação é desfeita.
begin;
with alvo as (
  delete from auth.sessions s
  where s.user_id in (
    select p.id from public.profiles p
    join public.staff_memberships m on m.profile_id = p.id
    where p.role in ('owner','admin','operator')
  )
  returning s.id
)
select count(*) as sessoes_encerradas from alvo \gset
select case when :sessoes_encerradas = :esperado then 'ok' else 'DIVERGENTE: executar rollback' end as conferencia;
-- Conferido 'ok': commit;  Divergente: rollback;
-- commit;

-- ETAPA 3 — verificação (leitura). Substituir :'t0' pelo horário da etapa 1.
-- 3a. Logo após o commit. Esperado: sessoes_equipe_antigas = 0; fora_da_equipe igual à etapa 0a (±novos logins
--     de quem não é equipe); push iguais aos da etapa 0a.
select (select count(*) from auth.sessions s
          join public.staff_memberships m on m.profile_id = s.user_id
         where s.created_at < :'t0'::timestamptz)                     as sessoes_equipe_antigas,
       (select count(*) from auth.sessions s
         where s.user_id not in (select profile_id from public.staff_memberships)) as sessoes_fora_da_equipe,
       (select count(*) from public.notification_push_subscriptions where enabled) as inscricoes_push_ativas,
       (select count(*) from public.native_push_devices)                           as aparelhos_nativos;

-- 3b. Repetir logo após, depois do prazo_maximo_jwt da etapa 0b (+5 min) e se preciso 1 h depois.
--     Esperado depois do prazo: assinaturas_antigas_equipe = 0. Se ainda houver, são abas congeladas: aguardar a
--     queda por heartbeat e repetir; NÃO apagar linhas de realtime.subscription manualmente.
select count(*) filter (where created_at < :'t0'::timestamptz
                          and (claims->>'sub')::uuid in (select profile_id from public.staff_memberships)) as assinaturas_antigas_equipe,
       count(*) filter (where created_at >= :'t0'::timestamptz)                                            as assinaturas_novas,
       to_timestamp(max((claims->>'exp')::bigint) filter (where created_at < :'t0'::timestamptz))          as prazo_restante_jwt
from realtime.subscription;

-- 3c. Retrato do WAL de novo (apêndice A). Comparar a taxa de realtime.list_changes com a da etapa 1 levando em
--     conta quantas assinaturas NOVAS existem: o ganho esperado é o fim das abas esquecidas, não o fim do Realtime.
