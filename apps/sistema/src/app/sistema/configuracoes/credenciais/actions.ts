"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";

const DEST = "/sistema/configuracoes/credenciais";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function requireAdmin() {
  const db = createSupabaseServerClient();
  const { data: { user }, error } = await db.auth.getUser();
  if (error || !user) throw Error("Sessão inválida.");
  const { data: profile, error: profileError } = await db.from("profiles").select("active,role").eq("id", user.id).maybeSingle();
  if (profileError || !profile?.active || !["owner", "admin"].includes(profile.role)) {
    throw Error("Somente a administração pode alterar a validade das credenciais.");
  }
  return db;
}

const optionalDate = (value: FormDataEntryValue | null): string | null | false => {
  const text = String(value ?? "").trim();
  if (!text) return null;
  return DATE.test(text) ? text : false;
};

/** Atualiza a validade (ou registra a renovação) — a RPC confere de novo o papel de administrador. Nenhum token aqui. */
export async function updateCredentialAction(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect(DEST + "?erro=dados");
  const tokenNeverExpires = form.get("token_never_expires") === "on";
  const token = tokenNeverExpires ? null : optionalDate(form.get("token_expires_on"));
  const dataAccess = optionalDate(form.get("data_access_expires_on"));
  const renewedOn = optionalDate(form.get("last_renewed_on"));
  const precision = form.get("data_access_precision") === "exact" ? "exact" : "approximate";
  const days = Number(form.get("alert_days_before"));
  const renewed = form.get("intent") === "renew";
  if (token === false || dataAccess === false || renewedOn === false || !Number.isInteger(days) || days < 1 || days > 60
      || (!tokenNeverExpires && token === null)) {
    redirect(DEST + "?erro=dados");
  }
  const db = await requireAdmin();
  const { error } = await db.rpc("update_integration_credential", {
    p_id: id,
    p_token_expires_on: token,
    p_data_access_expires_on: dataAccess,
    p_data_access_precision: precision,
    p_last_renewed_on: renewedOn,
    p_alert_days_before: days,
    p_notes: String(form.get("notes") ?? "").slice(0, 500),
    p_renewed: renewed,
  });
  if (error) redirect(DEST + "?erro=" + (error.code === "42501" ? "permissao" : "salvar"));
  revalidatePath(DEST);
  redirect(DEST + "?resultado=" + (renewed ? "renovada" : "salva"));
}
