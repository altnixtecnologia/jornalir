import { canonicalIdOrNull } from "./altnixFinanceReadContract";

/** Contrato do resumo financeiro em lote (somente leitura). */
export const FINANCE_PORTFOLIO_VERSION = "1" as const;
export const FINANCE_PORTFOLIO_MAX_LIMIT = 50;
export const FINANCE_PORTFOLIO_MAX_SUBSET = 50;
export const FINANCE_PORTFOLIO_MAX_ALLOWLIST = 500;
export const FINANCE_PORTFOLIO_STATUSES = ["overdue", "upcoming", "settled", "none"] as const;
export type FinancePortfolioStatus = typeof FINANCE_PORTFOLIO_STATUSES[number];

export type FinancePortfolioRequest = {
  periodStart: string; periodEnd: string; status: FinancePortfolioStatus | null;
  subset: string[] | null; offset: number; limit: number;
};

const KEYS = ["periodStart", "periodEnd", "status", "subset", "offset", "limit"];
const isoDate = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** Valida estritamente o corpo. Retorna null para qualquer desvio. O navegador
 * nunca fala com este contrato; quem envia é o servidor do Informativo. */
export function parseFinancePortfolioRequest(raw: unknown): FinancePortfolioRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  if (Object.keys(v).some((k) => !KEYS.includes(k))) return null;
  if (!isoDate(v.periodStart) || !isoDate(v.periodEnd) || v.periodEnd < v.periodStart) return null;
  if ((Date.parse(v.periodEnd) - Date.parse(v.periodStart)) / 86_400_000 > 366) return null;
  const status = v.status ?? null;
  if (status !== null && !FINANCE_PORTFOLIO_STATUSES.includes(status as FinancePortfolioStatus)) return null;
  const offset = v.offset ?? 0, limit = v.limit ?? 20;
  if (!Number.isSafeInteger(offset) || (offset as number) < 0 || (offset as number) > 100_000) return null;
  if (!Number.isSafeInteger(limit) || (limit as number) < 1 || (limit as number) > FINANCE_PORTFOLIO_MAX_LIMIT) return null;
  let subset: string[] | null = null;
  if (v.subset !== undefined && v.subset !== null) {
    if (!Array.isArray(v.subset) || v.subset.length < 1 || v.subset.length > FINANCE_PORTFOLIO_MAX_SUBSET) return null;
    const ids = v.subset.map(canonicalIdOrNull);
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
    subset = ids as string[];
  }
  return { periodStart: v.periodStart, periodEnd: v.periodEnd, status: status as FinancePortfolioStatus | null, subset, offset: offset as number, limit: limit as number };
}

/** Allowlist configurada no servidor (a mesma do finance-preview). IDs inválidos são ignorados. */
export function parseFinanceAllowlist(raw: string | undefined): string[] {
  if (!raw) return [];
  const ids = raw.split(/[\s,;]+/).map((s) => canonicalIdOrNull(s.toLowerCase())).filter((s): s is string => Boolean(s));
  return [...new Set(ids)].slice(0, FINANCE_PORTFOLIO_MAX_ALLOWLIST);
}
