import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type System = "altnix_informativo" | "altnix_platform";
/** Mesmos segredos/flags do cadastro de cada sistema: o segredo de um não abre a consulta do outro. */
const SYSTEMS: Record<System, { secret: string; flag: string }> = {
  altnix_informativo: { secret: "ALTNIX_CLIENT_SYNC_SECRET", flag: "ALTNIX_CLIENT_SYNC_ENABLED" },
  altnix_platform: { secret: "ALTNIX_PLATFORM_CLIENT_SYNC_SECRET", flag: "ALTNIX_PLATFORM_CLIENT_SYNC_ENABLED" },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MANAGE_BASE = "https://controle.altnix.com.br";

function respond(payload: unknown, status = 200): NextResponse {
  return NextResponse.json(payload, { status, headers: { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" } });
}
function secretValid(request: NextRequest, system: System): boolean {
  const configured = process.env[SYSTEMS[system].secret];
  if (!configured || configured.length < 32 || configured.length > 512) return false;
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return false;
  const supplied = auth.slice(7);
  if (!supplied || supplied.length > 512) return false;
  return timingSafeEqual(createHash("sha256").update(supplied).digest(), createHash("sha256").update(configured).digest());
}

/**
 * Consulta (somente leitura, servidor a servidor) dos contratos externos centralizados no Jornal IR.
 * GET ?system=altnix_informativo|altnix_platform&client=<id canônico>
 * Só devolve clientes disponibilizados para o sistema solicitado (filtro no banco). Nunca devolve o PDF nem o
 * caminho do arquivo: o gerenciamento (abrir o original, corrigir, histórico) é no Jornal IR, via `manageUrl`,
 * sujeito ao login e às permissões de lá.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const system = params.get("system");
  if (system !== "altnix_informativo" && system !== "altnix_platform") return respond({ error: "Sistema inválido." }, 400);
  if (process.env.VERCEL_ENV !== "production" || process.env[SYSTEMS[system].flag] !== "true") {
    return respond({ error: "Consulta de contratos desativada." }, 503);
  }
  if (!secretValid(request, system)) return respond({ error: "Não autorizado." }, 401);
  const client = params.get("client") ?? "";
  if (!UUID.test(client)) return respond({ error: "Identificador inválido." }, 400);
  try {
    const { data, error } = await createSupabaseAdminClient().rpc("external_contracts_for_system", { p_client: client, p_system: system });
    if (error) return respond({ error: "Consulta indisponível." }, 503);
    const records = (data ?? []) as Array<Record<string, unknown>>;
    return respond({
      source: "jornalir", mode: "readonly", system, canonicalClientId: client, count: records.length,
      contracts: records.map((record) => ({
        id: record.id, scope: record.scope, saleId: record.commercial_sale_id ?? null, institutionalContractId: record.institutional_contract_id ?? null,
        signatureMethod: record.signature_method, signedOn: record.signed_on, validFrom: record.valid_from, validUntil: record.valid_until,
        parties: record.parties, documentSha256: record.document_sha256, sizeBytes: record.size_bytes,
        originSystem: record.origin_system, registeredAt: record.created_at, superseded: record.superseded === true,
        manageUrl: record.commercial_sale_id
          ? MANAGE_BASE + "/sistema/publicidade/vendas/" + record.commercial_sale_id
          : MANAGE_BASE + "/sistema/financeiro/contratos/" + record.institutional_contract_id,
      })),
    });
  } catch {
    return respond({ error: "Consulta indisponível." }, 503);
  }
}
