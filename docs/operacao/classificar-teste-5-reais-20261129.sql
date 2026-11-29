-- CLASSIFICAÇÃO DO TÍTULO DE TESTE DE R$ 5,00 (homologação de outubro/2026) — PREPARADO, NÃO APLICADO.
--
-- Usa SOMENTE o mecanismo existente (migration 20261127150000): marca receivables.report_excluded_at/_by/_reason.
-- Nada é apagado, cancelado, estornado ou alterado em valores, recibos, cobranças Pix ou vínculos; o histórico
-- permanece íntegro no Jornal IR e a marcação é reversível (ver o final do arquivo).
-- Efeito: o título (e seu recibo) deixa de compor relatórios, a consulta central enviada ao Informativo, o
-- resumo em lote, a ficha do cliente e o portal ("Pago até hoje", "Pagamentos" e totais).
--
-- NÃO é migration (não fica em supabase/migrations, não entra no ledger) e NÃO deve ser executada sem a
-- aprovação expressa do proprietário. Como executar (depois de aprovado):
--   supabase db query --linked --project-ref iqnzrpdccecgalqboeyf -f docs/operacao/classificar-teste-5-reais-20261129.sql
--
-- Conferências embutidas (aborta sem alterar nada se qualquer uma falhar):
--   * o título existe, é de assinatura, vale R$ 5,00, está pago e ainda não classificado;
--   * não tem venda nem contrato institucional;
--   * é o único título do cliente;
--   * existe exatamente UM usuário "owner" ativo (será o responsável registrado).
-- Reexecutar é seguro: se já estiver classificado, não faz nada.
--
-- Levantamento somente leitura de 29/11/2026: client_titles=1, client_sales=0, receipts=1, excluded_total=0.

begin;

do $classify$
declare
  v_id constant uuid := 'adc14e35-8c5c-4fc7-8151-033ec3966582';
  v_row record;
  v_owner uuid;
  v_owners integer;
  v_updated integer;
begin
  select r.id, r.client_id, r.status, r.original_amount, r.source_type, r.commercial_sale_id, r.contract_id, r.report_excluded_at
    into v_row from public.receivables r where r.id = v_id for update;
  if not found then raise exception 'Título % não encontrado: nada foi alterado.', v_id; end if;
  if v_row.report_excluded_at is not null then
    raise notice 'Título % já está classificado como teste: nada a fazer.', v_id;
    return;
  end if;
  if v_row.original_amount <> 5.00 or v_row.status <> 'paid' or v_row.source_type <> 'subscription'
     or v_row.commercial_sale_id is not null or v_row.contract_id is not null then
    raise exception 'Título % não corresponde ao registro de teste aprovado: nada foi alterado.', v_id;
  end if;
  if (select count(*) from public.receivables o where o.client_id = v_row.client_id) <> 1 then
    raise exception 'O cliente tem outros títulos além do teste: revisar antes de classificar.';
  end if;
  select count(*), min(p.id::text)::uuid into v_owners, v_owner from public.profiles p where p.role = 'owner' and p.active;
  if v_owners <> 1 then
    raise exception 'Esperado exatamente um proprietário ativo para registrar a classificação (encontrados %).', v_owners;
  end if;

  update public.receivables
     set report_excluded_at = now(),
         report_excluded_by = v_owner,
         report_excluded_reason = 'Cobrança real de teste de R$ 5,00 da homologação de outubro/2026 (Asaas produção); histórico e recibo preservados, fora dos totais oficiais.'
   where id = v_id and report_excluded_at is null;
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'Classificação não aplicada (linhas afetadas: %).', v_updated; end if;
end
$classify$;

commit;

-- Conferência após aplicar (somente leitura):
--   select id, status, original_amount, report_excluded_at, report_excluded_by, left(report_excluded_reason, 60)
--     from public.receivables where id = 'adc14e35-8c5c-4fc7-8151-033ec3966582';
--
-- Reversão (somente com nova aprovação): limpar as três colunas juntas.
--   update public.receivables
--      set report_excluded_at = null, report_excluded_by = null, report_excluded_reason = null
--    where id = 'adc14e35-8c5c-4fc7-8151-033ec3966582';
