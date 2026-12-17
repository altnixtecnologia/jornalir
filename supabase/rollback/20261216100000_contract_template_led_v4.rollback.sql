-- Reversão da v4 do modelo de painel LED (16/12/2026).
-- Só remove a linha se ela estiver inativa, sem aprovação jurídica e SEM nenhuma referência em qualquer tabela que
-- aponte para contract_templates (verificação dinâmica pelo catálogo); caso contrário, interrompe sem alterar nada.
do $$
declare
  v_id constant uuid := '2f2f659c-05bb-4e93-a786-140b271ef720';
  r record;
  v_refs bigint;
begin
  if not exists (select 1 from public.contract_templates where id = v_id) then
    raise notice 'v4 não encontrada; nada a reverter.';
    return;
  end if;
  if exists (select 1 from public.contract_templates where id = v_id and (active or legal_approved_at is not null)) then
    raise exception 'v4 já foi aprovada ou ativada: não remover. Desative pelo fluxo oficial.';
  end if;
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'f' and c.confrelid = 'public.contract_templates'::regclass
  loop
    execute format('select count(*) from %s where %I = $1', r.tbl, r.col) into v_refs using v_id;
    if v_refs > 0 then
      raise exception 'v4 referenciada por % (% registro(s)): não remover.', r.tbl, v_refs;
    end if;
  end loop;
  delete from public.contract_templates where id = v_id;
  delete from supabase_migrations.schema_migrations where version = '20261216100000';
end $$;
