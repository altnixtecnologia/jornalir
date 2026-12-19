import { notFound } from "next/navigation";
import { clientDisplayName, deriveCommercialSaleFinancialStatus } from "@ir/types";
import { CommercialSaleNotFoundError } from "@ir/core";
import { ModuleHeader } from "../../../../../components/admin/ModuleHeader";
import { ALTNIX_SERVICE_AUTH_RELEASED } from "../../../../../lib/integrations/altnixServiceAuthorization";
import { AltnixServiceAuthorizationPanel } from "../../../../../features/comercial/AltnixServiceAuthorizationPanel";
import { CommercialSaleDetail } from "../../../../../features/comercial/CommercialSaleDetail";
import { ExternalContractPanel, type ExternalContractRecordView } from "../../../../../features/comercial/ExternalContractPanel";
import { CommercialContractPreparationPanel, type CommercialContractServiceView } from "../../../../../features/comercial/CommercialContractPreparationPanel";
import { CommercialSignersPreparationPanel, type CommercialSignerPreparation } from "../../../../../features/comercial/CommercialSignersPreparationPanel";
import {CommercialSignatureRequestsPanel, type CommercialRequestView} from "../../../../../features/comercial/CommercialSignatureRequestsPanel";
import {CommercialAddendaPanel, type CommercialAddendumView} from "../../../../../features/comercial/CommercialAddendaPanel";
import { getCommercialProductService, getCommercialProposalService, getCommercialSaleService } from "../../../../../composition/comercial";
import { getClientService } from "../../../../../composition/clientes";
import { getDraftService } from "../../../../../composition/nfse";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { CompanySignaturePanel } from "../../../../../features/contratos/CompanySignaturePanel";
import { loadCompanySignaturePanel } from "../../../../../lib/signatures/companySigningServer";
import { listReceivablesForCommercialSalesSupabase } from "../../../../../providers/supabase/receivableRepository.supabase";
import { loadRestructurableReceivables, loadSaleBillingComposition } from "../../../../../providers/supabase/saleBillingComposition.supabase";
import { CommercialContractWaiverPanel, type ServiceFormalizationView, type WaiverEventView } from "../../../../../features/comercial/CommercialContractWaiverPanel";
import { PurchaseBillingPanel } from "../../../../../features/financeiro/PurchaseBillingPanel";
import { todayInSaoPauloISO } from "../../../../../lib/date/saoPauloDate";
import { loadContractorProfile } from "../../../../../lib/contracts/contractorProfileLoader";
import { loadCommercialTermsReview } from "../../../../../lib/contracts/commercialTermsReview";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CommercialSaleDetailPage(props: { params: Promise<{ id: string }> }): Promise<JSX.Element> {
  const params = await props.params;
  const supabase = createSupabaseServerClient();
  const sale = await getCommercialSaleService(supabase)
    .getById(params.id)
    .catch((error: unknown) => {
      if (error instanceof CommercialSaleNotFoundError) return null;
      throw error;
    });
  if (!sale) notFound();

  const [client, products, receivables, nfseDraft, proposal] = await Promise.all([
    getClientService(supabase).getById(sale.clientId),
    getCommercialProductService(supabase).list({ activeOnly: true }),
    listReceivablesForCommercialSalesSupabase(supabase, [sale.id]),
    getDraftService(supabase).getByOrigin("jornal_ir", "commercial_sale", sale.id),
    sale.proposalId ? getCommercialProposalService(supabase).getById(sale.proposalId).catch(() => null) : Promise.resolve(null),
  ]);

  // Contratos externos centralizados (migration 20261201140000); tabela ausente antes da migration => lista vazia.
  const externalRecordsResult = await supabase.from("external_contract_records")
    .select("id,signature_method,signed_on,valid_from,valid_until,parties,document_sha256,size_bytes,original_filename,origin_system,origin_reference,created_at,superseded_at,notes")
    .eq("commercial_sale_id", sale.id).order("created_at", { ascending: false });

  const [contractWide, canPrepare, canReview] = await Promise.all([
    supabase.from("commercial_contract_packages")
      .select("id,document_mode,status,formalization,waived_by,waived_at,waiver_reason")
      .eq("commercial_sale_id", sale.id).maybeSingle(),
    supabase.rpc("staff_can_module_action", { p_module: "publicidade", p_action: "contratos_preparar" }),
    supabase.rpc("staff_can_module_action", { p_module: "publicidade", p_action: "contratos_revisar" }),
  ]);
  // Enquanto a migration da dispensa (20261130100000) não existir no banco (42703), segue como antes: tudo "formal".
  const contractResult = contractWide.error?.code === "42703"
    ? await supabase.from("commercial_contract_packages").select("id,document_mode,status")
      .eq("commercial_sale_id", sale.id).maybeSingle()
    : contractWide;
  const pkgRow = contractResult.data as unknown as {
    id: string; document_mode: string; status: string;
    formalization?: "formal" | "waived" | "legacy"; waived_by?: string | null; waived_at?: string | null; waiver_reason?: string | null;
  } | null;
  const pkg = pkgRow;
  const waived = pkgRow?.formalization === "waived";
  // Contrato já existente (antigo): também não gera novo contrato nem nova assinatura; cobranças seguem normais.
  const legacy = pkgRow?.formalization === "legacy";
  const termsResult = pkg
    ? await supabase.from("commercial_contract_services")
      .select("id,item_ordinal,source_snapshot,service_channel,service_title,starts_on,ends_on,service_location,service_scope,execution_conditions,service_parameters,service_recurrence,auto_renewal_enabled")
      .eq("package_id", pkg.id).order("item_ordinal")
    : null;
  const [assignmentResult, templateResult] = pkg && (canPrepare.data === true || canReview.data === true)
    ? await Promise.all([
      supabase.from("commercial_contract_template_assignments")
        .select("service_id,template_id,custom_values").eq("package_id",pkg.id),
      supabase.from("contract_templates")
        .select("id,group_id,version,title,category,active,variables")
        .like("category","commercial_%")
        .order("version",{ascending:false}),
    ]) : [null,null];
  // Somente a versão mais recente de cada família de modelos pode
  // ser selecionada. A RLS e o trigger repetem esta validação.
  const templateFamilies = new Set<string>();
  const templates = (templateResult?.data ?? []).filter(template => {
    if (templateFamilies.has(template.group_id)) return false;
    templateFamilies.add(template.group_id);
    return template.active === true;
  });
  const contractLoadError = contractResult.error?.message ?? termsResult?.error?.message
    ?? assignmentResult?.error?.message ?? templateResult?.error?.message
    ?? canPrepare.error?.message ?? canReview.error?.message;

  // CONTRATADA cadastrada em Configurações: os campos contratada.* do modelo não são pedidos de novo ao operador.
  const contractorConfigured = pkg && (canReview.data === true || canPrepare.data === true)
    ? await loadContractorProfile(supabase, todayInSaoPauloISO()).then(profile => profile.configured, () => false)
    : false;
  // Etapa de revisão das condições: leitura estreita (padrões + condições acordadas); nada é gravado nem enviado.
  const termsReview = pkg && !waived && !legacy && (canReview.data === true || canPrepare.data === true) && !contractLoadError
    ? await loadCommercialTermsReview(supabase, {
      packageId: pkg.id, mode: pkg.document_mode as "combined" | "separate",
      sale: { id: sale.id, contractorRepresentativeId: sale.contractorRepresentativeId, description: sale.description,
        commercialCondition: sale.commercialCondition, installmentsCount: sale.installmentsCount, amount: sale.amount },
      clientName: clientDisplayName(client),
      services: (termsResult?.data ?? []) as unknown as Array<{ service_title: string; service_channel: string; source_snapshot: Record<string, unknown>; starts_on: string | null; ends_on: string | null }>,
    }).catch(() => null)
    : null;
  const issuedDocumentsResult = pkg && (canReview.data === true || canPrepare.data === true)
    ? await supabase.from("commercial_contract_documents")
      .select("id,service_id,title,template_version,sha256,issued_at,addendum_id")
      .eq("package_id", pkg.id).order("issued_at", {ascending:false})
    : null;
  const addendaResult = pkg && (canReview.data===true || canPrepare.data===true)
    ? await supabase.from("commercial_contract_addenda")
      .select("id,original_document_id,addendum_number,title,reason,legal_text,status,last_return_note,commercial_contract_addendum_events(id,event_type,note,created_at)")
      .eq("package_id",pkg.id).order("created_at",{ascending:false})
    : null;
  // Formalização por serviço e histórico de dispensas (somente quem prepara/revisa; leitura direta, sem polling).
  const formalizationResult = pkg && (canReview.data === true || canPrepare.data === true) && contractWide.error?.code !== "42703"
    ? await supabase.from("commercial_contract_service_formalization")
      .select("service_id,service_title,formalization_status").eq("package_id", pkg.id).order("service_title")
    : null;
  const waiverEventsResult = pkg && canReview.data === true && contractWide.error?.code !== "42703"
    ? await supabase.from("commercial_contract_waiver_events")
      .select("id,event_type,reason,occurred_at,actor_id").eq("package_id", pkg.id).order("occurred_at", { ascending: false })
    : null;
  const waiverActorIds = [...new Set([
    ...(waiverEventsResult?.data ?? []).map((event) => event.actor_id as string),
    ...(pkgRow?.waived_by ? [pkgRow.waived_by] : []),
  ])];
  const waiverActors = waiverActorIds.length
    ? await supabase.from("profiles").select("id,name").in("id", waiverActorIds)
    : null;
  const actorName = (id: string | null | undefined): string => (waiverActors?.data ?? []).find((p) => p.id === id)?.name ?? "usuário do sistema";
  const reviewEventsResult = pkg && canReview.data === true
    ? await supabase.from("commercial_contract_review_events")
      .select("id,event_type,note,occurred_at")
      .eq("package_id",pkg.id).order("occurred_at",{ascending:false})
    : null;
  const signerPreparationsResult = pkg && canReview.data === true
    ? await supabase.from("commercial_signature_preparations")
      .select("id,document_id,status,commercial_signature_participants(id,signer_role,signer_name,signer_email,signer_phone,signing_order)")
      .eq("status","draft")
      .in("document_id",(issuedDocumentsResult?.data??[]).map(document=>document.id).length
        ? (issuedDocumentsResult?.data??[]).map(document=>document.id) : ["00000000-0000-0000-0000-000000000000"])
    : null;
  const preparationIds=(signerPreparationsResult?.data??[]).map(p=>p.id);
  const signatureRequestsResult=canReview.data===true && preparationIds.length
    ? await supabase.from("commercial_signature_requests")
      .select("id,preparation_id,status,completed_at,commercial_signature_invitations(id,participant_id,status,expires_at,signed_at,commercial_signature_participants(signer_name,signer_role,signer_email),commercial_signature_attempts(created_at))")
      .in("preparation_id",preparationIds)
    : null;
  // Composição por compra/serviço (leitura em lote, sem Asaas). Títulos substitutos de reestruturação entram no
  // status da compra; os substituídos (cancelados) são ignorados pelo cálculo, sem dupla contagem.
  const composition = pkg ? await loadSaleBillingComposition(supabase, sale.id, todayInSaoPauloISO()) : { receivables: [], services: [], complete: false };
  const replacementSummaries = composition.receivables.filter(r => r.replacement).map(r => ({ status: r.status, dueDate: r.dueDate }));
  const financialStatus = deriveCommercialSaleFinancialStatus([...receivables, ...replacementSummaries]);
  const [canCreateTitles, canCancelTitles] = pkg ? await Promise.all([
    supabase.rpc("staff_can_finance_action", { p_action: "titulos_criar" }),
    supabase.rpc("staff_can_finance_action", { p_action: "titulos_cancelar" }),
  ]) : [null, null];
  const canRestructure = canCreateTitles?.data === true && canCancelTitles?.data === true;
  const restructureCandidates = canRestructure ? await loadRestructurableReceivables(supabase, sale.clientId) : [];
  const operationalServices=(termsResult?.data??[]).filter(s=>s.service_channel==="led_panel").map(s=>({id:s.id,title:s.service_title}));
  const operationalEnabled=ALTNIX_SERVICE_AUTH_RELEASED&&process.env.VERCEL_ENV==="production"&&process.env.JORNALIR_SERVICE_AUTH_WRITE_ENABLED==="true";
  const ownerResult=operationalEnabled&&canReview.data===true&&operationalServices.length?await supabase.auth.getUser():null;
  const ownerProfile=ownerResult?.data.user?await supabase.from("profiles").select("role,active").eq("id",ownerResult.data.user.id).maybeSingle():null;
  const showOperational=ownerProfile?.data?.role==="owner"&&ownerProfile.data.active===true;
  // Etapa 3A: assinatura pela EMPRESA antes de qualquer convite ao cliente (um cartão por PDF emitido).
  const companySignatureData = canReview.data === true && (issuedDocumentsResult?.data ?? []).some(document => !document.addendum_id)
    ? await loadCompanySignaturePanel("commercial", (issuedDocumentsResult?.data ?? []).filter(document => !document.addendum_id).map(document => ({ id: document.id, title: document.title })))
    : null;

  return (
    <>
      <ModuleHeader eyebrow={`COMERCIAL / VENDAS / ${sale.reference}`} title={clientDisplayName(client)} description={`${sale.channel} — ${sale.description}`} />
      <CommercialSaleDetail
        sale={sale}
        clientName={clientDisplayName(client)}
        products={products}
        receivables={receivables}
        financialStatus={financialStatus}
        nfseDraft={nfseDraft}
        proposal={proposal}
      />
      {pkg && (
        <PurchaseBillingPanel
          saleId={sale.id} saleReference={sale.reference} composition={composition} candidates={restructureCandidates}
          hasSaleReceivables={receivables.length > 0} canRestructure={canRestructure}
          restructuringEnabled={process.env.JORNALIR_RESTRUCTURING_ENABLED === "true"}
          ledServices={operationalServices} showOperational={showOperational}
        />
      )}
      {showOperational&&<AltnixServiceAuthorizationPanel services={operationalServices}/>}
      <CommercialContractPreparationPanel
        saleId={sale.id}
        clientId={client.id}
        saleStatus={sale.status}
        defaultMode={(sale.itemsSnapshot?.length ?? 1) > 1 ? "combined" : "separate"}
        preferredTemplateId={sale.contractTemplateId}
        pkg={pkg && !contractLoadError ? {
          id: pkg.id,
          document_mode: pkg.document_mode as "combined" | "separate",
          status: pkg.status as "draft" | "pending_legal_review" | "legal_approved",
          services: (termsResult?.data ?? []) as CommercialContractServiceView[],
        } : null}
        canPrepare={canPrepare.data === true}
        canReview={canReview.data === true}
        waived={waived || legacy}
        legacy={legacy}
        contractorConfigured={contractorConfigured}
        termsReview={termsReview}
        issuedDocuments={(issuedDocumentsResult?.data ?? []).filter(doc=>!doc.addendum_id)}
        reviewEvents={reviewEventsResult?.data ?? []}
        templateOptions={templates.map(({id,title,category,version,variables})=>({
          id,title,category:category??"",version,
          variables: (Array.isArray(variables) ? variables : []) as { key:string; label:string; required:boolean }[],
        }))}
        templateAssignments={(assignmentResult?.data ?? []).map(({service_id,template_id,custom_values})=>({
          serviceId:service_id??null,templateId:template_id,
          values: (custom_values ?? {}) as Record<string,string>,
        }))}
        loadError={contractLoadError ?? issuedDocumentsResult?.error?.message ?? reviewEventsResult?.error?.message}
      />
      <ExternalContractPanel saleId={sale.id}
        records={(externalRecordsResult.error ? [] : externalRecordsResult.data ?? []) as unknown as ExternalContractRecordView[]}
        canRegister={canPrepare.data === true} />
      {pkg && !contractLoadError ? (
        <CommercialContractWaiverPanel
          saleId={sale.id}
          packageId={pkg.id}
          formalization={pkgRow?.formalization === "legacy" ? "legacy" : waived ? "waived" : "formal"}
          packageStatus={pkg.status as "draft" | "pending_legal_review" | "legal_approved"}
          waivedAt={pkgRow?.waived_at ?? null}
          waivedByName={pkgRow?.waived_by ? actorName(pkgRow.waived_by) : null}
          waiverReason={pkgRow?.waiver_reason ?? null}
          hasIssuedDocuments={(issuedDocumentsResult?.data ?? []).some(doc => !doc.addendum_id)}
          canReview={canReview.data === true}
          nonMonetary={["trade", "bailment", "courtesy"].includes(sale.commercialCondition)}
          services={(formalizationResult?.data ?? []) as ServiceFormalizationView[]}
          events={(waiverEventsResult?.data ?? []).map((event) => ({
            id: event.id as string, event_type: event.event_type as WaiverEventView["event_type"], reason: event.reason as string,
            occurred_at: event.occurred_at as string, actor_name: actorName(event.actor_id as string),
          })) as WaiverEventView[]}
        />
      ) : null}
      <CommercialAddendaPanel
        saleId={sale.id}
        originalDocuments={(issuedDocumentsResult?.data??[])
          .filter(doc=>!doc.addendum_id).map(doc=>({id:doc.id,title:doc.title}))}
        addenda={(addendaResult?.data??[]) as unknown as CommercialAddendumView[]}
        canPrepare={canPrepare.data===true}
        canReview={canReview.data===true}
        loadError={addendaResult?.error?.message}
      />
      {companySignatureData ? <CompanySignaturePanel data={companySignatureData} heading="Assinatura pela empresa (antes do convite ao cliente)" /> : null}
      <CommercialSignersPreparationPanel
        saleId={sale.id}
        documents={(issuedDocumentsResult?.data??[]).map(document=>({
          id:document.id,title:document.title,
        }))}
        preparations={(signerPreparationsResult?.data??[]) as CommercialSignerPreparation[]}
        lockedPreparationIds={(signatureRequestsResult?.data??[]).map(r=>r.preparation_id)}
        canReview={canReview.data===true}
        loadError={signerPreparationsResult?.error?.message}
      />
      <CommercialSignatureRequestsPanel
        saleId={sale.id}
        preparations={(signerPreparationsResult?.data??[]).map(p=>({
          id:p.id,document_id:p.document_id,status:p.status,
        }))}
        requests={(signatureRequestsResult?.data??[]) as unknown as CommercialRequestView[]}
        canReview={canReview.data===true}
      />
    </>
  );
}
