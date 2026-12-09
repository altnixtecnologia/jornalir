import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import { financeBridgeAuthorized } from "../../../../../lib/integrations/altnixFinanceReadContract";
import {
  FINANCE_PORTFOLIO_VERSION, parseFinanceAllowlist, parseFinancePortfolioRequest,
} from "../../../../../lib/integrations/altnixFinancePortfolioContract";
import { withRemoteAnalyzer } from "../../../../../lib/analyzer/remote-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function respond(value: unknown, status = 200): NextResponse {
  return NextResponse.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

/** Data civil de hoje em America/Sao_Paulo; o Jornal define "vencido", nunca o chamador. */
function todayInSaoPaulo(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/**
 * Resumo financeiro em lote, SOMENTE LEITURA, para o Altnix Informativo.
 * Mesmas travas do finance-preview: produção + flag de leitura + segredo
 * (>=32) + allowlist de clientes canônicos. O escopo da carteira vem da
 * allowlist do servidor; o chamador só pode restringir (subset <= 50), nunca
 * ampliar. Os totais sempre cobrem toda a carteira autorizada.
 */
async function postHandler(request: NextRequest): Promise<NextResponse> {
  if (process.env.VERCEL_ENV !== "production" || process.env.JORNALIR_FINANCE_BRIDGE_READ_ENABLED !== "true") {
    return respond({ error: "Conciliação financeira não ativada." }, 503);
  }
  if (!financeBridgeAuthorized(request.headers.get("authorization"), process.env.JORNALIR_FINANCE_BRIDGE_SECRET)) {
    return respond({ error: "Não autorizado." }, 401);
  }
  const raw = await request.text();
  if (raw.length > 4096) return respond({ error: "Requisição muito extensa." }, 413);
  let parsedBody: unknown;
  try { parsedBody = JSON.parse(raw); } catch { return respond({ error: "Requisição inválida." }, 400); }
  const input = parseFinancePortfolioRequest(parsedBody);
  if (!input) return respond({ error: "Parâmetros inválidos." }, 400);

  const allowlist = parseFinanceAllowlist(process.env.JORNALIR_FINANCE_BRIDGE_ALLOWED_CLIENT_IDS);
  if (!allowlist.length) return respond({ error: "Carteira não autorizada para conciliação." }, 403);
  // Subconjunto fora da allowlist é recusado de forma uniforme (sem revelar existência).
  if (input.subset && input.subset.some((id) => !allowlist.includes(id))) return respond({ error: "Cadastro não autorizado para conciliação." }, 403);

  try {
    const db = createSupabaseAdminClient();
    const { data, error } = await db.rpc("altnix_finance_portfolio_summary", {
      p_client_ids: allowlist, p_subset: input.subset, p_period_start: input.periodStart, p_period_end: input.periodEnd,
      p_status: input.status, p_offset: input.offset, p_limit: input.limit, p_today: todayInSaoPaulo(),
    });
    if (error || !data || typeof data !== "object") return respond({ error: "Consulta temporariamente indisponível." }, 503);
    return respond({ version: FINANCE_PORTFOLIO_VERSION, source: "jornal_ir", mode: "readonly", financeCutoverActive: false, ...(data as Record<string, unknown>) });
  } catch {
    return respond({ error: "Consulta temporariamente indisponível." }, 503);
  }
}

export const POST = withRemoteAnalyzer({ module: "financeiro", operation: "integracao-altnix-carteira", reportAnyAuth: true }, postHandler);
