import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import {
  ALTNIX_CLIENT_EXPORT_RELEASED, DIGITAL_CLIENT_BATCH_LIMIT, digitalSelectionPage, parseDigitalClientIds,
  parseDigitalSelectionPage, toAltnixDigitalClient, type ExportableJornalClient,
} from "../../../../../lib/integrations/altnixDigitalClientContract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function respond(payload: unknown, status = 200): NextResponse {
  return NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" } });
}
/** Segredo EXCLUSIVO do Platform: o segredo do Informativo não abre esta rota nem o inverso. */
function secretValid(request: NextRequest): boolean {
  const configured = process.env.ALTNIX_PLATFORM_CLIENT_SYNC_SECRET;
  if (!configured || configured.length < 32 || configured.length > 512) return false;
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const supplied = auth.slice(7);
  if (!supplied || supplied.length > 512) return false;
  return timingSafeEqual(createHash("sha256").update(supplied).digest(), createHash("sha256").update(configured).digest());
}

/**
 * Cadastro Jornal IR → Altnix Platform (somente leitura, servidor a servidor).
 * Só aparecem clientes ativos com client_platform_export_permissions.enabled = true (filtro no servidor, nunca
 * apenas visual). Sem busca livre: descoberta paginada por IDs e detalhe exato em lote. Nenhuma escrita, e a
 * disponibilidade não cria contrato, cobrança, licença, usuário nem ativa serviço.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!ALTNIX_CLIENT_EXPORT_RELEASED) return respond({ error: "Integração Jornal IR–Altnix ainda não autorizada para ativação." }, 503);
  if (process.env.VERCEL_ENV !== "production" || process.env.ALTNIX_PLATFORM_CLIENT_SYNC_ENABLED !== "true") {
    return respond({ error: "Integração de clientes do Platform desativada." }, 503);
  }
  if (!secretValid(request)) return respond({ error: "Não autorizado." }, 401);
  const params = request.nextUrl.searchParams;
  try {
    const db = createSupabaseAdminClient();
    if (params.has("selected") || params.has("after")) {
      const page = parseDigitalSelectionPage(params);
      if (!page) return respond({ error: "Página de seleção inválida." }, 400);
      let query = db.from("clients").select("id,client_platform_export_permissions!inner(enabled)")
        .eq("client_platform_export_permissions.enabled", true).eq("status", "active");
      if (page.after) query = query.gt("id", page.after);
      const { data, error } = await query.order("id", { ascending: true }).limit(DIGITAL_CLIENT_BATCH_LIMIT + 1);
      if (error || !data) return respond({ error: "Seleção indisponível." }, 503);
      const result = digitalSelectionPage((data as unknown as Array<{ id: string }>).map((row) => row.id), page.after);
      if (!result) return respond({ error: "Seleção indisponível." }, 503);
      return respond({ source: "jornalir", mode: "readonly", selection: "altnix_platform", ...result });
    }
    const rawIds = params.get("ids");
    const ids = rawIds === null ? null : parseDigitalClientIds(rawIds);
    if (!ids || params.getAll("ids").length !== 1 || params.has("id") || params.has("q")) {
      return respond({ error: "Informe a seleção paginada ou um lote de identificadores." }, 400);
    }
    const { data, error } = await db.from("clients").select(
      "id,kind,status,full_name,company_name,trade_name,cpf,cnpj,phone_primary,email,whatsapp," +
      "address_zip,address_street,address_number,address_complement,address_city,address_state,updated_at," +
      "client_platform_export_permissions!inner(enabled)",
    ).eq("client_platform_export_permissions.enabled", true).eq("status", "active").in("id", ids)
      .order("updated_at", { ascending: false }).limit(DIGITAL_CLIENT_BATCH_LIMIT);
    if (error) return respond({ error: "Não foi possível consultar o cadastro." }, 503);
    const rows = (data ?? []) as unknown as ExportableJornalClient[];
    const clients = rows.map((row) => toAltnixDigitalClient(row, true)).filter((row): row is NonNullable<typeof row> => row !== null);
    if (clients.length !== rows.length) return respond({ error: "Cadastro indisponível." }, 503);
    return respond({ clients, count: clients.length, source: "jornalir", mode: "readonly", selection: "altnix_platform", requestedCount: ids.length });
  } catch {
    return respond({ error: "Integração indisponível." }, 503);
  }
}
