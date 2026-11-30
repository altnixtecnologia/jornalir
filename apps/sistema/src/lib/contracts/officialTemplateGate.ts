import { createHash } from "node:crypto";

/**
 * Trava ÚNICA de "modelo oficial" para documentos DEFINITIVOS (emissão comercial e geração institucional).
 *
 * Regras (revisão de segurança jurídica, 02/12/2026):
 *  - A versão mais recente NÃO é, por si, a oficial. Oficial = versão ATIVA com aprovação jurídica registrada
 *    cujo hash aprovado corresponde exatamente ao conteúdo atual (o conteúdo também é imutável no banco).
 *  - Uma versão nova (rascunho/teste) não substitui a oficial vigente: só a ativação autorizada faz a troca.
 *  - Sem modelo oficial compatível, a emissão é BLOQUEADA com o motivo; nunca se usa modelo antigo, genérico ou
 *    não aprovado como alternativa silenciosa.
 * Prévias de conferência não passam por aqui (são marcadas como minuta e nunca viram documento definitivo).
 */
export interface OfficialTemplateCandidate {
  id: string;
  title: string;
  version: number;
  category?: string | null;
  modality?: string | null;
  active: boolean;
  content: string;
  document_mode?: string | null;
  legal_approved_at?: string | null;
  legal_approval_content_sha256?: string | null;
}

export type OfficialTemplateCheck = { ok: true } | { ok: false; reason: string };

export function contentSha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function checkOfficialTemplate(template: OfficialTemplateCandidate): OfficialTemplateCheck {
  const name = `"${template.title}" (versão ${template.version})`;
  if (!template.active) {
    return { ok: false, reason: `O modelo ${name} não está ativo para produção. Documento definitivo exige versão aprovada e ativada.` };
  }
  if (!template.legal_approved_at || !template.legal_approval_content_sha256) {
    return { ok: false, reason: `O modelo ${name} não tem aprovação jurídica registrada.` };
  }
  if (template.legal_approval_content_sha256 !== contentSha256(template.content)) {
    return { ok: false, reason: `O conteúdo do modelo ${name} não corresponde ao texto aprovado juridicamente.` };
  }
  if (template.document_mode && template.document_mode !== "text") {
    return { ok: false, reason: `O modelo ${name} é documento fixo em PDF e não gera documento preenchido automaticamente.` };
  }
  return { ok: true };
}

/** Canais que têm modelo PRÓPRIO: nunca recebem o genérico, nem quando o próprio ainda não está aprovado. */
export const CHANNELS_WITH_SPECIFIC_TEMPLATE = ["newspaper", "website", "led_panel", "equipment_rental"] as const;

/**
 * Categoria exigida para um documento. O genérico só é aceito em documento individual de canal SEM modelo próprio
 * (redes sociais, pacote e outros). Nunca para impresso, site, LED ou locação.
 */
export function templateCategoryAllowed(input: { mode: "combined" | "separate"; channel: string; category: string }): boolean {
  const channel = input.channel.trim().toLowerCase();
  const category = input.category.trim().toLowerCase();
  if (input.mode === "combined") return category === "commercial_combined";
  if (category === "commercial_" + channel) return true;
  return category === "commercial_generic" && !(CHANNELS_WITH_SPECIFIC_TEMPLATE as readonly string[]).includes(channel);
}

/** Valores da venda e dos serviços precisam coincidir (cláusula 2, Anexo e Financeiro) antes de emitir. */
export function servicesMatchSaleAmount(saleAmount: number, serviceTotals: number[]): boolean {
  const cents = (value: number): number => Math.round(value * 100);
  return cents(saleAmount) === serviceTotals.reduce((sum, value) => sum + cents(value), 0);
}
