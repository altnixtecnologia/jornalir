"use server";

import { revalidatePath } from "next/cache";
import type { ContractDocument, ContractTemplateVariable } from "@ir/types";
import { resolveTemplateVariables } from "@ir/core";
import { getContractService, getContractTemplateService } from "../../../../composition/financeiro";
import { getClientService } from "../../../../composition/clientes";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { checkFinanceAction } from "../../../../lib/permissions/checkFinanceAction";
import { isExternallyDraftedInstitutionalContract } from "../../../../lib/contracts/externalInstitutionalArchive";
import { buildContractTemplatePdf } from "../../../../lib/contracts/contractTemplatePdf";
import { loadContractorProfile } from "../../../../lib/contracts/contractorProfileLoader";
import { buildContracteeHeaderLines } from "../../../../lib/contracts/contractorProfile";
import { checkOfficialTemplate } from "../../../../lib/contracts/officialTemplateGate";
import {
  finalizeInstitutionalContent,
  institutionalCompositionValues,
  readCompositionFromExtraData,
} from "../../../../lib/contracts/institutionalComposition";

const CONTRACT_BUCKET = "contract-documents";
const MAX_GENERATED_PDF_BYTES = 4 * 1024 * 1024; // mesmo limite de uploadContractPdf (actions.ts) — cap de Server Action da Vercel.

type Result<T = never> = { error: string } | ({ ok: true } & T);

/** Mesmo primitivo de signature-actions.ts/modelos-contrato/actions.ts (staff_can_see_module). */
async function requireFinanceAccess(): Promise<void> {
  const supabase = createSupabaseServerClient();
  const { data: userData, error: authError } = await supabase.auth.getUser();
  if (authError || !userData.user) throw new Error("Sessão expirada.");
  const { data: allowed, error } = await supabase.rpc("staff_can_see_module", { p_module: "financeiro" });
  if (error || allowed !== true) throw new Error("Sem permissão para gerar contratos a partir de modelo.");
}

/**
 * Contrato criado pela montagem de contratação (extra_data.services): usa as
 * cláusulas 2.x, a CONTRATADA da Etapa 1 e o representante ESCOLHIDO (vigência
 * e poderes revalidados aqui). Sem composição, devolve null e o fluxo anterior
 * segue idêntico.
 */
async function compositionForContract(
  supabase: ReturnType<typeof createSupabaseServerClient>,
  contract: { extraData?: Record<string, unknown> },
) {
  const composition = readCompositionFromExtraData(contract.extraData);
  if (!composition) return null;
  const contractor = await loadContractorProfile(supabase, new Date().toISOString().slice(0, 10), composition.representativeId);
  if (contractor.preferredInvalid) throw new Error(contractor.preferredInvalid);
  return { composition, contractor, values: institutionalCompositionValues(composition, contractor) };
}

/**
 * Dados da CONTRATADA (Configurações → Dados da empresa) para modelos que usam {{contratada.*}}, mesmo sem a
 * montagem de contratação. Prevalecem sobre valores digitados (nunca redigitar dados cadastrados).
 */
async function contractorValuesFor(
  supabase: ReturnType<typeof createSupabaseServerClient>,
  content: string,
  extra: Awaited<ReturnType<typeof compositionForContract>>,
): Promise<{ values: Record<string, string>; headerLines: string[] | null }> {
  if (extra) return { values: extra.values, headerLines: extra.contractor.configured ? extra.contractor.headerLines : null };
  if (!content.includes("{{contratada.")) return { values: {}, headerLines: null };
  const contractor = await loadContractorProfile(supabase, new Date().toISOString().slice(0, 10));
  if (contractor.preferredInvalid) throw new Error(contractor.preferredInvalid);
  return { values: contractor.variables, headerLines: contractor.configured ? contractor.headerLines : null };
}

/** Com montagem de contratação: cláusulas 2.x + contratada (fluxo existente). Sem ela: só troca os dados cadastrados. */
function applyMasterValues(templateContent: string, resolved: string, values: Record<string, string>, withComposition: boolean): string {
  if (withComposition) return finalizeInstitutionalContent(templateContent, resolved, values).content;
  let content = resolved;
  for (const [key, value] of Object.entries(values)) content = content.split(`{{${key}}}`).join(value);
  return content;
}

/** Marcadores que ficaram sem valor no texto final (ex.: dados da empresa não cadastrados). */
function unresolvedPlaceholders(text: string): string[] {
  return [...new Set([...text.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)].map((m) => m[1]))];
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Não foi possível processar a geração do contrato.";
}

/**
 * Pré-visualização (Item 5, Lote 3, Tarefa 4) — resolve os placeholders
 * com os dados REAIS do cliente/contrato já cadastrados, mas NUNCA
 * grava nada. Se faltar campo obrigatório, devolve a lista exata —
 * nunca um PDF com lacuna ou valor inventado.
 */
export async function previewContractFromTemplateAction(input: {
  contractId: string; templateId: string; customValues: Record<string, string>;
}): Promise<Result<{ missingRequired: ContractTemplateVariable[]; resolvedContent: string }>> {
  try {
    await requireFinanceAccess();
    const supabase = createSupabaseServerClient();
    const [contract, template] = await Promise.all([
      getContractService(supabase).getById(input.contractId),
      getContractTemplateService(supabase).getById(input.templateId),
    ]);
    if (isExternallyDraftedInstitutionalContract(contract))
      return { error: "Contrato redigido externamente: o sistema não gera minutas nem documentos para assinatura." };
    const client = await getClientService(supabase).getById(contract.clientId);
    const extra = await compositionForContract(supabase, contract);
    const master = await contractorValuesFor(supabase, template.content, extra);
    const result = resolveTemplateVariables({
      content: template.content, variables: template.variables, client, contract,
      customValues: { ...input.customValues, ...master.values }, generatedAt: new Date(),
    });
    const resolvedContent = result.missingRequired.length === 0
      ? applyMasterValues(template.content, result.resolvedContent, master.values, Boolean(extra))
      : result.resolvedContent;
    return { ok: true, missingRequired: result.missingRequired, resolvedContent };
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

/**
 * Geração definitiva (Item 5, Lote 3, Tarefas 3/4) — monta o PDF e
 * SEMPRE cria um `contract_documents` NOVO (nunca atualiza/substitui
 * um documento já existente — mesmo princípio de
 * uploadContractDocumentAction em actions.ts: documento anexado nunca
 * é editado depois). Por isso regenerar o mesmo contrato (ex.: depois
 * de corrigir um dado) nunca apaga a versão anterior nem as evidências
 * de assinatura que já apontem pra ela.
 */
export async function generateContractFromTemplateAction(input: {
  contractId: string; templateId: string; customValues: Record<string, string>;
}): Promise<Result<{ document: ContractDocument }>> {
  const permissionError = await checkFinanceAction("contratos_editar");
  if (permissionError) return { error: permissionError };
  try {
    await requireFinanceAccess();
    const supabase = createSupabaseServerClient();
    const [contract, template] = await Promise.all([
      getContractService(supabase).getById(input.contractId),
      getContractTemplateService(supabase).getById(input.templateId),
    ]);
    if (isExternallyDraftedInstitutionalContract(contract))
      return { error: "Contrato redigido externamente: o sistema não gera minutas nem documentos para assinatura." };
    // Documento DEFINITIVO: só modelo oficial (ativo + aprovação jurídica + texto idêntico ao aprovado), validado
    // AQUI no servidor — a tela lista só os ativos, mas um identificador enviado diretamente também é conferido.
    if (template.modality === "commercial") {
      return { error: "Modelos comerciais são emitidos somente pela contratação comercial (venda), não por este contrato." };
    }
    const official = checkOfficialTemplate({
      id: template.id, title: template.title, version: template.version, category: template.category,
      modality: template.modality, active: template.active, content: template.content,
      document_mode: template.documentMode,
      legal_approved_at: template.legalApproval?.approvedAt ?? null,
      legal_approval_content_sha256: template.legalApproval?.contentSha256 ?? null,
    });
    if (!official.ok) return { error: official.reason };
    const client = await getClientService(supabase).getById(contract.clientId);
    const generatedAt = new Date();
    const extra = await compositionForContract(supabase, contract);
    const master = await contractorValuesFor(supabase, template.content, extra);
    const result = resolveTemplateVariables({
      content: template.content, variables: template.variables, client, contract,
      customValues: { ...input.customValues, ...master.values }, generatedAt,
    });
    if (result.missingRequired.length > 0) {
      return { error: "Preencha os campos obrigatórios antes de gerar: " + result.missingRequired.map((v) => v.label).join(", ") + "." };
    }
    const finalContent = applyMasterValues(template.content, result.resolvedContent, master.values, Boolean(extra));
    // Nenhum documento definitivo com informação essencial pendente (ex.: Dados da empresa não cadastrados).
    const pending = unresolvedPlaceholders(finalContent);
    if (pending.length > 0) {
      return { error: "Informações essenciais ausentes, documento não gerado: " + pending.join(", ") + ". Complete o cadastro correspondente." };
    }

    // Identificador do arquivo gerado ANTES do PDF: alimenta o código de verificação impresso no rodapé.
    const fileId = crypto.randomUUID();
    const pdfBytes = await buildContractTemplatePdf({
      title: template.title,
      content: finalContent,
      contractReference: contract.reference,
      templateTitle: template.title,
      templateVersion: template.version,
      generatedAt: generatedAt.toISOString(),
      parties: master.headerLines
        ? { contractor: master.headerLines, contractee: buildContracteeHeaderLines(result.fieldValues) }
        : undefined,
      // Rodapé: tipo e número do CONTRATO (não da venda); sem número cadastrado, a referência do contrato.
      document: {
        verificationSeed: fileId, signatureSection: true,
        label: `${template.title} nº ${contract.contractNumber?.trim() || contract.reference}`,
      },
    });
    if (pdfBytes.byteLength > MAX_GENERATED_PDF_BYTES) {
      return { error: "O PDF gerado excedeu 4 MB — reduza o conteúdo do modelo antes de gerar." };
    }

    const fileReference = `contracts/${contract.id}/${fileId}.pdf`;
    const { error: uploadError } = await supabase.storage.from(CONTRACT_BUCKET).upload(fileReference, pdfBytes, {
      contentType: "application/pdf", cacheControl: "0", upsert: false,
    });
    if (uploadError) return { error: "Falha ao armazenar o PDF gerado: " + uploadError.message };

    const document = await getContractService(supabase).addDocument(contract.id, {
      documentType: "contract",
      name: `${template.title} (gerado automaticamente — v${template.version})`,
      fileReference,
      documentDate: generatedAt.toISOString().slice(0, 10),
      templateId: template.id,
      templateVersion: template.version,
    });

    revalidatePath(`/sistema/financeiro/contratos/${contract.id}`);
    return { ok: true, document };
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}
