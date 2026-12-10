-- Rollback de 20261215100000_client_pre_registration. NÃO apaga clientes nem histórico.
-- Pré-cadastros já criados continuam em public.clients (inativos, sem documento) e os links continuam em
-- client_completion_tokens; apenas as funções, a guarda e o satélite de estágio deixam de existir.
-- Se houver pré-cadastros em aberto, exporte public.client_pre_registrations antes (conferência manual).

do $guards$
declare r record;
begin
  for r in select tgname, tgrelid::regclass::text as tbl from pg_trigger
           where tgname like 'zz_pre_registration_guard_%' and not tgisinternal loop
    execute format('drop trigger if exists %I on %s', r.tgname, r.tbl);
  end loop;
end
$guards$;
drop trigger if exists clients_pre_registration_identity_guard on public.clients;

drop function if exists public.approve_client_pre_registration(uuid, jsonb, boolean);
drop function if exists public.submit_client_pre_registration(text, jsonb);
drop function if exists public.revoke_client_pre_registration_link(uuid);
drop function if exists public.generate_client_pre_registration_link(uuid);
drop function if exists public.update_client_pre_registration(uuid, text, text, text);
drop function if exists public.create_client_pre_registration(text, text, text);
drop function if exists public.client_pre_registration_normalize_whatsapp(text);
drop function if exists public.client_pre_registration_clean(jsonb);
drop function if exists public.guard_clients_pre_registration_identity();
drop function if exists public.guard_client_pre_registration_pending();
drop function if exists public.client_pre_registration_pending(uuid);
drop table if exists public.client_pre_registrations;

-- Links de pré-cadastro ainda ativos são revogados antes de voltar a regra original.
update public.client_completion_tokens set status = 'revoked', revoked_at = now()
 where purpose = 'pre_registration' and status in ('pending', 'verified');

-- Volta a função de verificação original (sem a finalidade).
create or replace function public.verify_client_completion_channel(p_token_sha256 text, p_auth_user_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_row record;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Somente serviço.' using errcode = '42501'; end if;
  select id, status, expires_at into v_row from public.client_completion_tokens where token_sha256 = p_token_sha256 for update;
  if not found or v_row.status <> 'pending' or v_row.expires_at <= now() then
    raise exception 'Link indisponível ou já utilizado.' using errcode = '23514';
  end if;
  update public.client_completion_tokens set status = 'verified', verified_user_id = p_auth_user_id, verified_at = now() where id = v_row.id;
end;
$$;
revoke all on function public.verify_client_completion_channel(text, uuid) from public, anon, authenticated;
grant execute on function public.verify_client_completion_channel(text, uuid) to service_role;

-- A coluna purpose e a regra relaxada para links concluídos de pré-cadastro são mantidas: remover a coluna
-- invalidaria linhas históricas (status 'completed' sem verificação). Preservar é o lado seguro.
