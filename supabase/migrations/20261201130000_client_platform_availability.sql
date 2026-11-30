-- Disponibilidade cadastral por sistema: seleção independente Altnix Informativo x Altnix Platform.
-- Preparada localmente, NÃO aplicada em produção.
--
-- O Informativo continua usando client_digital_export_permissions (inalterada). Esta migration acrescenta a tabela
-- irmã do Platform, com o MESMO desenho, e o RPC equivalente. Um mesmo cliente (CPF/CNPJ) pode estar nos dois.
-- Habilitar é só marcar disponibilidade de consulta cadastral: NÃO cria contrato, cobrança, licença, usuário,
-- serviço, mídia ou equipamento; desabilitar NÃO apaga nada (apenas enabled=false; FK restrict preserva o histórico).

create table public.client_platform_export_permissions (
  client_id uuid primary key references public.clients(id) on delete restrict,
  enabled boolean not null default false,
  enabled_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

alter table public.client_platform_export_permissions enable row level security;
revoke all on public.client_platform_export_permissions from public, anon, authenticated;
grant select on public.client_platform_export_permissions to authenticated;

create policy client_platform_exports_admin_read
  on public.client_platform_export_permissions for select to authenticated
  using (public.is_active_admin_or_owner());

create function public.set_client_platform_export_permission(p_client_id uuid, p_enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if not public.is_active_admin_or_owner() then
    raise exception 'Sem permissão para liberar cliente no Platform.' using errcode='42501';
  end if;
  if p_client_id is null or p_enabled is null then
    raise exception 'Parâmetros inválidos.' using errcode='22023';
  end if;
  select c.status into v_status from public.clients c where c.id=p_client_id for update;
  if not found then
    raise exception 'Cliente não encontrado.' using errcode='22023';
  end if;
  if p_enabled and v_status <> 'active' then
    raise exception 'Ative o cadastro antes de liberar integração.' using errcode='22023';
  end if;
  insert into public.client_platform_export_permissions (client_id,enabled,enabled_by,updated_at)
    values (p_client_id,p_enabled,auth.uid(),now())
  on conflict (client_id) do update set
    enabled=excluded.enabled, enabled_by=excluded.enabled_by, updated_at=excluded.updated_at;
  return true;
end;
$$;
revoke all on function public.set_client_platform_export_permission(uuid,boolean) from public,anon;
grant execute on function public.set_client_platform_export_permission(uuid,boolean) to authenticated;

comment on table public.client_platform_export_permissions is
  'Autorização explícita de compartilhar somente dados cadastrais comuns com o Altnix Platform; independente de client_digital_export_permissions (Informativo). Não implica contrato, cobrança, licença, usuário ou ativação de serviço.';
