import Link from "next/link";
import { notFound } from "next/navigation";
import { ClientNotFoundError } from "@ir/core";
import { CLIENT_ICMS_STATUS_LABELS, CLIENT_KIND_LABELS, CLIENT_ROLE_LABELS, clientDisplayName, computeReceivableDueFlag, CONTRACT_STATUS_LABELS, RECEIVABLE_SOURCE_TYPE_LABELS } from "@ir/types";
import { ModuleHeader } from "../../../../components/admin/ModuleHeader";
import { NFSE_AVAILABLE_IN_THIS_RELEASE } from "../../../../lib/release/releasePolicy";
import { isRestrictedSefinEnvironment, restrictedSefinEnvironmentFromServer } from "../../../../lib/nfse/restrictedSefinGate";
import { DigitalExportControl } from "../../../../features/clientes/DigitalExportControl";
import { FamilyAndRelatedPersonsControl } from "../../../../features/clientes/FamilyAndRelatedPersonsControl";
import { CompletionLinkControl } from "../../../../features/clientes/CompletionLinkControl";
import { ClientPreRegistrationPanel, type ClientPreRegistrationView } from "../../../../features/clientes/ClientPreRegistrationPanel";
import { formatBrazilPhoneDisplay, isPreRegistrationStage, type PreRegistrationPayload, type PreRegistrationSendStatus } from "../../../../lib/clientes/preRegistration";
import { getClientService } from "../../../../composition/clientes";
import { getSubscriptionService } from "../../../../composition/assinaturas";
import { getContractService, getReceivableService, getClientCreditService } from "../../../../composition/financeiro";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR");
}

function formatAmount(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDoc(kind: "individual" | "company", value: string | undefined): string {
  if (!value) return "—";
  return kind === "individual"
    ? value.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")
    : value.replace(/([A-Z0-9]{2})([A-Z0-9]{3})([A-Z0-9]{3})([A-Z0-9]{4})([0-9]{2})/i, "$1.$2.$3/$4-$5");
}

function Field({ label, value }: { label: string; value?: string | null }): JSX.Element {
  return (
    <div className="form-field">
      <span className="field-label">{label}</span>
      <span>{value || "—"}</span>
    </div>
  );
}

export default async function ClienteDetailPage(props: { params: Promise<{ id: string }> }): Promise<JSX.Element> {
  const params = await props.params;
  const supabase = createSupabaseServerClient();
  const client = await getClientService(supabase)
    .getById(params.id)
    .catch((error: unknown) => {
      if (error instanceof ClientNotFoundError) return null;
      throw error;
    });
  if (!client) notFound();

  const isIndividual = client.kind === "individual";

  const [subscriptions, contracts, receivables, availableCredits] = await Promise.all([
    getSubscriptionService(supabase).list({ clientId: client.id }),
    getContractService(supabase).list({ clientId: client.id }),
    getReceivableService(supabase).list({ clientId: client.id }),
    getClientCreditService(supabase).list({ clientId: client.id, availableOnly: true }),
  ]);
  const [commercialReviewer, financeModule] = await Promise.all([
    supabase.rpc("staff_can_module_action",{p_module:"publicidade",p_action:"contratos_revisar"}),
    supabase.rpc("staff_can_see_module",{p_module:"financeiro"}),
  ]);
  const canSeeCommercialContracts = commercialReviewer.data === true || financeModule.data === true;
  const [{ data: familyMemberRows }, { data: relatedPersonRows }, { data: clientFlagsRow }] = await Promise.all([
    isIndividual
      ? supabase
          .from("birthday_entries")
          .select("id, display_name, birth_month, birth_day, relationship, consent_status, is_minor")
          .eq("group_client_id", client.id)
          .eq("origin", "familiar")
          .eq("active", true)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as never[] }),
    !isIndividual
      ? supabase
          .from("client_related_persons")
          .select("id, full_name, role_type, cpf, phone, email")
          .eq("client_id", client.id)
          .eq("active", true)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as never[] }),
    supabase.from("clients").select("family_members_confirmed_empty").eq("id", client.id).maybeSingle(),
  ]);
  const familyMembers = (familyMemberRows ?? []).map((row: any) => ({
    id: row.id as string,
    displayName: row.display_name as string,
    birthMonth: row.birth_month as number,
    birthDay: row.birth_day as number,
    relationship: row.relationship as string | null,
    consentStatus: row.consent_status as "pending" | "granted" | "denied",
    isMinor: row.is_minor as boolean | null,
  }));
  const relatedPersons = (relatedPersonRows ?? []).map((row: any) => ({
    id: row.id as string,
    fullName: row.full_name as string,
    roleType: row.role_type as "responsavel" | "socio" | "colaborador" | "outro",
    cpf: row.cpf as string | null,
    phone: row.phone as string | null,
    email: row.email as string | null,
  }));
  const familyConfirmedEmpty = Boolean((clientFlagsRow as { family_members_confirmed_empty?: boolean } | null)?.family_members_confirmed_empty);

  // Pré-cadastro (migration 20261215100000). Sem a tabela (42P01) ou sem registro, a ficha segue como antes.
  const { data: preRegistrationRow } = await supabase.from("client_pre_registrations")
    .select("stage,internal_notes,submitted_data,submitted_at,duplicate_client_id").eq("client_id", client.id).maybeSingle();
  const preRegistrationOpen = Boolean(preRegistrationRow && isPreRegistrationStage(preRegistrationRow.stage) && preRegistrationRow.stage !== "completo");
  let preRegistrationView: ClientPreRegistrationView | null = null;
  let canEditPreRegistration = false;
  if (preRegistrationOpen && preRegistrationRow) {
    const [{ data: activeLink }, { data: duplicateRow }, { data: canEditClients }, { data: lastSendRow }] = await Promise.all([
      supabase.from("client_completion_tokens").select("expires_at").eq("client_id", client.id)
        .eq("purpose", "pre_registration").eq("status", "pending").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      preRegistrationRow.duplicate_client_id
        ? supabase.from("clients").select("id,internal_reference,full_name,company_name").eq("id", preRegistrationRow.duplicate_client_id).maybeSingle()
        : Promise.resolve({ data: null }),
      supabase.rpc("staff_can_module_action", { p_module: "clientes", p_action: "clientes_editar" }),
      // Último envio pela API oficial (migration 20261215101000; sem a coluna, a consulta falha e nada é exibido).
      supabase.from("client_completion_tokens").select("whatsapp_status,whatsapp_attempted_at").eq("client_id", client.id)
        .eq("purpose", "pre_registration").not("whatsapp_status", "is", null)
        .order("whatsapp_attempted_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const lastSend = lastSendRow as { whatsapp_status?: string; whatsapp_attempted_at?: string } | null;
    canEditPreRegistration = canEditClients === true;
    const duplicate = duplicateRow as { id: string; internal_reference: string; full_name: string | null; company_name: string | null } | null;
    preRegistrationView = {
      clientId: client.id,
      stage: preRegistrationRow.stage as ClientPreRegistrationView["stage"],
      provisionalName: client.fullName ?? client.companyName ?? "",
      whatsapp: client.whatsapp ?? null,
      internalNotes: (preRegistrationRow.internal_notes as string | null) ?? null,
      submittedData: (preRegistrationRow.submitted_data as PreRegistrationPayload | null) ?? null,
      submittedAt: (preRegistrationRow.submitted_at as string | null) ?? null,
      linkExpiresAt: (activeLink as { expires_at?: string } | null)?.expires_at ?? null,
      lastSend: lastSend?.whatsapp_status && lastSend.whatsapp_attempted_at && ["accepted", "failed", "uncertain", "sending"].includes(lastSend.whatsapp_status)
        ? { status: lastSend.whatsapp_status as PreRegistrationSendStatus, at: lastSend.whatsapp_attempted_at } : null,
      duplicate: duplicate ? { id: duplicate.id, label: `${duplicate.internal_reference} · ${duplicate.full_name ?? duplicate.company_name ?? ""}` } : null,
    };
  }

  const { data: canApproveDigital } = await supabase.rpc("is_active_admin_or_owner");
  const { data: exportPermission } = canApproveDigital === true
    ? await supabase.from("client_digital_export_permissions").select("enabled")
      .eq("client_id", client.id).maybeSingle()
    : { data: null };
  // Platform: tabela própria (migration 20261201130000); ausente antes da migration => tratado como não habilitado.
  const { data: platformPermission } = canApproveDigital === true
    ? await supabase.from("client_platform_export_permissions").select("enabled")
      .eq("client_id", client.id).maybeSingle()
    : { data: null };
  // "formalization" vem da migration 20261130100000; sem ela (42703) tudo segue como "formal".
  type CommercialPackageRow = {id:string;commercial_sale_id:string;status:string;document_mode:string;approved_at:string|null;formalization?:"formal"|"waived"|"legacy";waived_at?:string|null};
  const packagesWide = canSeeCommercialContracts
    ? await supabase.from("commercial_contract_packages")
      .select("id,commercial_sale_id,status,document_mode,approved_at,formalization,waived_at")
      .eq("client_id",client.id).order("created_at",{ascending:false})
    : null;
  const packagesResult = packagesWide?.error?.code==="42703"
    ? await supabase.from("commercial_contract_packages")
      .select("id,commercial_sale_id,status,document_mode,approved_at")
      .eq("client_id",client.id).order("created_at",{ascending:false})
    : packagesWide;
  const commercialPackages=(packagesResult?.data??[]) as unknown as CommercialPackageRow[];
  const commercialError=packagesResult?.error??null;
  const packageIds=(commercialPackages??[]).map(pkg=>pkg.id);
  const {data:commercialDocuments,error:documentsError}=packageIds.length
    ? await supabase.from("commercial_contract_documents")
      .select("id,package_id,title,template_version,sha256,issued_at")
      .in("package_id",packageIds).order("issued_at",{ascending:false})
    : {data:[],error:null};
  const commercialDocumentIds=(commercialDocuments??[]).map(doc=>doc.id);
  const {data:commercialPreps,error:commercialPrepsError}=commercialDocumentIds.length
    ? await supabase.from("commercial_signature_preparations")
      .select("id,document_id").in("document_id",commercialDocumentIds)
    : {data:[],error:null};
  const commercialPrepIds=(commercialPreps??[]).map(prep=>prep.id);
  const {data:commercialSignatureRequests,error:signatureRequestsError}=commercialPrepIds.length
    ? await supabase.from("commercial_signature_requests")
      .select("id,preparation_id,status,completed_at")
      .in("preparation_id",commercialPrepIds)
    : {data:[],error:null};
  const activeSubscriptions = subscriptions.filter((subscription) => subscription.status === "active").length;
  const totalOpen = receivables.filter((item) => item.status === "open" || item.status === "partially_paid").reduce((sum, item) => sum + item.balance, 0);
  const totalOverdue = receivables
    .filter((item) => computeReceivableDueFlag(item.dueDate, item.status) === "overdue")
    .reduce((sum, item) => sum + item.balance, 0);
  const totalReceived = receivables.reduce((sum, item) => sum + item.totalReceived, 0);
  const totalAvailableCredit = availableCredits.reduce((sum, item) => sum + item.balance, 0);

  return (
    <>
      <ModuleHeader
        eyebrow={`CLIENTES / ${client.reference}`}
        title={clientDisplayName(client)}
        description={CLIENT_KIND_LABELS[client.kind]}
        action={
          <div className="materias-toolbar-actions">
            {!preRegistrationOpen ? (<>
            <Link className="secondary-link" href={`/sistema/publicidade/contratacao?clientId=${client.id}`}>
              Nova contratação
            </Link>
            <Link className="secondary-link" href={`/sistema/assinaturas/nova?clientId=${client.id}`}>
              Nova assinatura
            </Link>
            <Link className="secondary-link" href={`/sistema/financeiro/contas-a-receber/novo?clientId=${client.id}`}>
              Novo título
            </Link>
            <Link className="secondary-link" href={`/sistema/financeiro/contratos/novo?clientId=${client.id}`}>
              Novo contrato institucional
            </Link>
            {(NFSE_AVAILABLE_IN_THIS_RELEASE || isRestrictedSefinEnvironment(restrictedSefinEnvironmentFromServer())) ? (
              <Link className="secondary-link" href={`/sistema/nfse/nova?clientId=${client.id}`}>
                Nova NFS-e
              </Link>
            ) : null}
            </>) : null}
            <Link className="form-action-primary" href={`/sistema/clientes/${client.id}/editar`}>
              Editar
            </Link>
          </div>
        }
      />

      {preRegistrationView ? <ClientPreRegistrationPanel view={preRegistrationView} canEdit={canEditPreRegistration} /> : null}

      <section className={`form-section${preRegistrationView ? "" : " form-section--first"}`}>
        <h2>Dados principais</h2>
        <div className="form-grid">
          <Field label="Status" value={client.status === "active" ? "Ativo" : "Inativo"} />
          {isIndividual ? (
            <>
              <Field label="Nome completo" value={client.fullName} />
              <Field label="CPF" value={formatDoc("individual", client.cpf)} />
              <Field label="Data de nascimento" value={client.birthDate ? new Date(`${client.birthDate}T00:00:00`).toLocaleDateString("pt-BR") : undefined} />
              {client.icmsStatus || client.stateRegistration || client.municipalRegistration ? (
                <>
                  <Field label="Situação ICMS" value={client.icmsStatus ? CLIENT_ICMS_STATUS_LABELS[client.icmsStatus] : undefined} />
                  <Field label="Inscrição estadual" value={client.stateRegistration} />
                  <Field label="Inscrição municipal" value={client.municipalRegistration} />
                </>
              ) : null}
            </>
          ) : (
            <>
              <Field label="Razão social" value={client.companyName} />
              <Field label="Nome fantasia" value={client.tradeName} />
              <Field label="CNPJ" value={formatDoc("company", client.cnpj)} />
              <Field label="Inscrição estadual" value={client.stateRegistration} />
              <Field label="Inscrição municipal" value={client.municipalRegistration} />
              <Field label="Situação ICMS" value={client.icmsStatus
                ? CLIENT_ICMS_STATUS_LABELS[client.icmsStatus] : undefined} />
              <Field label="Responsável" value={client.responsibleName} />
              <Field label="CPF do responsável" value={formatDoc("individual", client.responsibleCpf)} />
            </>
          )}
        </div>
      </section>

      <section className="form-section">
        <h2>Contatos</h2>
        <div className="form-grid">
          <Field label="Telefone principal" value={formatBrazilPhoneDisplay(client.phonePrimary)} />
          <Field label="Telefone secundário" value={formatBrazilPhoneDisplay(client.phoneSecondary)} />
          <Field label="WhatsApp" value={formatBrazilPhoneDisplay(client.whatsapp)} />
          <Field label="E-mail" value={client.email} />
          <Field label="E-mail fiscal" value={client.fiscalEmail || client.email} />
        </div>
      </section>

      <section className="form-section">
        <h2>Endereço</h2>
        <div className="form-grid">
          <Field label="CEP" value={client.address.zip} />
          <Field label="Logradouro" value={client.address.street} />
          <Field label="Número" value={client.address.number} />
          <Field label="Complemento" value={client.address.complement} />
          <Field label="Bairro" value={client.address.neighborhood} />
          <Field label="Cidade" value={client.address.city} />
          <Field label="UF" value={client.address.state} />
          <Field label="Município IBGE" value={client.addressIbgeCode} />
        </div>
      </section>

      <section className="form-section">
        <h2>Papéis</h2>
        {client.roles.length === 0 ? (
          <p className="helper-text">Nenhum papel atribuído ainda.</p>
        ) : (
          <div className="form-grid">
            {client.roles.map((role) => (
              <span key={role} className="status-pill status-pill--published">
                {CLIENT_ROLE_LABELS[role]}
              </span>
            ))}
          </div>
        )}
      </section>

      {canApproveDigital === true && !preRegistrationOpen ? (
        <DigitalExportControl clientId={client.id}
          initiallyEnabled={exportPermission?.enabled === true}
          initiallyPlatformEnabled={platformPermission?.enabled === true}
          clientActive={client.status === "active"} />
      ) : null}

      <FamilyAndRelatedPersonsControl
        clientId={client.id}
        clientKind={client.kind}
        familyMembers={familyMembers}
        familyConfirmedEmpty={familyConfirmedEmpty}
        relatedPersons={relatedPersons}
      />

      {/* Com pré-cadastro aberto, o link de complementação revogaria o link do pré-cadastro (um ativo por cliente). */}
      {!preRegistrationOpen ? (
        <CompletionLinkControl
          clientId={client.id}
          hasWhatsapp={Boolean(client.whatsapp?.trim())}
          hasEmail={Boolean(client.email?.trim())}
        />
      ) : null}

      <section className="form-section">
        <h2>Observações</h2>
        <p className="helper-text">{client.notes || "Nenhuma observação registrada."}</p>
      </section>

      <section className="form-section">
        <h2>Cadastro</h2>
        <div className="form-grid">
          <Field label="Data de cadastro" value={formatDate(client.createdAt)} />
          <Field label="Última atualização" value={formatDate(client.updatedAt)} />
        </div>
      </section>

      {/* Resumo financeiro compacto (Parte 3B, item 14) — não é um
          dashboard, só os números essenciais para dar contexto rápido
          na tela do cliente. Publicidade e histórico de relacionamento
          continuam pendentes de fases futuras. */}
      {preRegistrationOpen ? (
        <section className="form-section form-section--compact">
          <h2>Comercial e financeiro</h2>
          <p className="helper-text">
            Contratações, serviços, cobranças e resumo financeiro ficam disponíveis depois que o cadastro for concluído.
            Até lá, nada comercial ou financeiro é criado para este cliente.
          </p>
        </section>
      ) : (<>
      <section className="form-section form-section--compact">
        <h2>Resumo financeiro</h2>
        <div className="form-grid">
          <Field label="Total em aberto" value={formatAmount(totalOpen)} />
          <Field label="Total vencido" value={formatAmount(totalOverdue)} />
          <Field label="Total recebido" value={formatAmount(totalReceived)} />
          <Field label="Créditos disponíveis" value={formatAmount(totalAvailableCredit)} />
          <Field label="Quantidade de títulos" value={String(receivables.length)} />
          <Field label="Assinaturas ativas" value={String(activeSubscriptions)} />
          <Field label="Contratos institucionais vinculados" value={String(contracts.length)} />
        </div>
        {availableCredits.length > 0 ? (
          <ul className="helper-text" style={{ marginTop: "8px" }}>
            {availableCredits.map((credit) => (
              <li key={credit.id}>
                {formatAmount(credit.balance)} disponível — origem: {RECEIVABLE_SOURCE_TYPE_LABELS[credit.sourceType]}, criado em {formatDate(credit.createdAt)} (usado: {formatAmount(credit.totalApplied)} de {formatAmount(credit.originalAmount)})
              </li>
            ))}
          </ul>
        ) : null}
        {contracts.length > 0 ? (
          <ul className="helper-text" style={{ marginTop: "8px" }}>
            {contracts.map((contract) => (
              <li key={contract.id}>
                <Link className="materia-title-link" href={`/sistema/financeiro/contratos/${contract.id}`}>
                  {contract.reference}
                </Link>
                {" "}— {CONTRACT_STATUS_LABELS[contract.status]}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="helper-text">Os documentos comerciais emitidos são consultados na seção abaixo e não são somados aos contratos institucionais.</p>
      </section>
      {canSeeCommercialContracts ? (
        <section className="form-section">
          <h2>Contratações e documentos comerciais</h2>
          {commercialError || documentsError || commercialPrepsError || signatureRequestsError ? (
            <p role="alert" className="form-error">
              Não foi possível consultar o histórico comercial nesta sessão.
            </p>
          ) : (commercialPackages??[]).length === 0 ? (
            <p className="helper-text">Nenhuma contratação comercial vinculada a este cliente.</p>
          ) : (
            <div>
              {(commercialPackages??[]).map(pkg=>{
                const documents=(commercialDocuments??[]).filter(doc=>doc.package_id===pkg.id);
                return (
                  <div key={pkg.id} className="form-section">
                    <strong>Venda comercial · {pkg.document_mode === "combined"
                      ? "Documento único" : "Documentos por serviço"}</strong>
                    <p className="helper-text">
                      Situação: {pkg.formalization === "legacy"
                        ? `Contrato já existente (antigo)${pkg.waived_at ? " registrado em " + new Date(pkg.waived_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : ""} (sem novo documento; serviços e financeiro normais)`
                        : pkg.formalization === "waived"
                        ? `Formalização dispensada${pkg.waived_at ? " em " + new Date(pkg.waived_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : ""} (sem documento formal)`
                        : pkg.status === "legal_approved"
                        ? "Conferência jurídica aprovada"
                        : pkg.status === "pending_legal_review"
                          ? "Pendente de revisão jurídica" : "Em preparação"}
                    </p>
                    {documents.length ? (
                      <ul className="helper-text">
                        {documents.map(doc=>{
                          const preparation=(commercialPreps??[]).find(p=>p.document_id===doc.id);
                          const request=(commercialSignatureRequests??[]).find(r=>r.preparation_id===preparation?.id);
                          return <li key={doc.id}>
                            <Link href={"/sistema/publicidade/vendas/"+pkg.commercial_sale_id+
                              "/documentos/"+doc.id}>
                              {doc.title} · versão {doc.template_version} · PDF privado
                            </Link>
                            {" "}— emitido em {formatDate(doc.issued_at)}.
                            {request?.status==="completed" ? (
                              <Link href={"/sistema/publicidade/vendas/"+pkg.commercial_sale_id+
                                "/assinaturas/"+request.id+"/documento?tipo=final"}>
                                {" "}Baixar PDF assinado por todos
                              </Link>
                            ) : request?.status==="pending" ?
                              " Assinaturas em andamento." : " Aguardando assinaturas."}
                          </li>;
                        })}
                      </ul>
                    ) : <p className="helper-text">Nenhum PDF definitivo emitido nesta contratação.</p>}
                    {commercialReviewer.data===true ? (
                      <Link className="secondary-link"
                        href={"/sistema/publicidade/vendas/"+pkg.commercial_sale_id}>
                        Abrir contratação comercial
                      </Link>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}
      </>)}
    </>
  );
}
