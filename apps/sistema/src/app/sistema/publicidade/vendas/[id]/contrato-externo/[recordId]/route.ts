import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "../../../../../../../lib/supabase/server";
import { createSupabaseAdminClient } from "../../../../../../../lib/supabase/admin";
import { checkModuleAction } from "../../../../../../../lib/permissions/checkModuleAction";

export const dynamic = "force-dynamic";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Abre o PDF original do contrato externo por link assinado de curta duração (60 s), só para quem pode ver. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string; recordId: string }> }): Promise<NextResponse> {
  const { id, recordId } = await context.params;
  if (!uuid.test(id) || !uuid.test(recordId)) return NextResponse.json({ error: "Identificador inválido." }, { status: 400 });
  const denied = await checkModuleAction("publicidade", "contratos_preparar");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  // A leitura passa pela RLS do usuário: sem permissão, a linha não aparece.
  const supabase = createSupabaseServerClient();
  const { data: record } = await supabase.from("external_contract_records")
    .select("document_path").eq("id", recordId).eq("commercial_sale_id", id).maybeSingle();
  if (!record) return NextResponse.json({ error: "Registro não encontrado." }, { status: 404 });
  const { data, error } = await createSupabaseAdminClient().storage.from("contract-documents").createSignedUrl(record.document_path as string, 60);
  if (error || !data?.signedUrl) return NextResponse.json({ error: "Documento indisponível." }, { status: 503 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "Cache-Control": "no-store" } });
}
