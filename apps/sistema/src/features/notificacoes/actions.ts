"use server";
import "server-only";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "../../lib/supabase/server";
import { sendWebPush } from "../../lib/notifications/webPush.server";
import {
  pushTestPayload,
  pushTestRateSubject,
  pushTestRetryAfterSeconds,
  pushTestWindowStart,
  validPushEndpoint,
  type PushTestOutcome,
} from "../../lib/notifications/pushTestPolicy";

/**
 * Teste explícito do próprio dispositivo (05/12/2026): vai direto ao dispositivo solicitado, independentemente das
 * categorias de preferência, sem fila, sem cron e sem alterar preferências. Ver pushTestPolicy.ts.
 * `endpoint`: inscrição Web Push do navegador que fez o pedido; só é aceita se pertencer ao usuário autenticado.
 */
export async function sendMyPushTestAction(endpoint: string): Promise<PushTestOutcome> {
  try {
    if (!validPushEndpoint(endpoint)) return { status: "device_not_active" };
    const browserSession = createSupabaseServerClient();
    const { data: { user }, error: authError } = await browserSession.auth.getUser();
    if (authError || !user) return { status: "session" };
    const { data: profile, error: profileError } = await browserSession.from("profiles")
      .select("active").eq("id", user.id).maybeSingle();
    if (profileError || !profile?.active) return { status: "session" };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !secret || !process.env.PUSH_VAPID_PUBLIC_KEY || !process.env.PUSH_VAPID_PRIVATE_KEY) return { status: "not_configured" };
    const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

    // Somente o dispositivo solicitado, e somente se for do próprio usuário e estiver ativo.
    const { data: device, error: deviceError } = await db.from("notification_devices")
      .select("id,subscription_endpoint,subscription_payload")
      .eq("profile_id", user.id).eq("app_kind", "sistema").eq("enabled", true)
      .eq("subscription_endpoint", endpoint).maybeSingle();
    if (deviceError) return { status: "error" };
    if (!device) return { status: "device_not_active" };
    const keys = (device.subscription_payload as { keys?: { p256dh?: unknown; auth?: unknown } } | null)?.keys;
    if (typeof keys?.p256dh !== "string" || typeof keys?.auth !== "string") return { status: "device_not_active" };

    // Limite e ausência de duplicidade: uma linha por usuário e janela de 2 min (chave primária, atômico).
    const now = Date.now();
    const { data: slot, error: slotError } = await db.from("native_push_rate_limits")
      .upsert({
        client_hash: createHash("sha256").update(pushTestRateSubject(user.id)).digest("hex"),
        window_start: pushTestWindowStart(now),
        requests: 1,
      }, { onConflict: "client_hash,window_start", ignoreDuplicates: true })
      .select("client_hash");
    if (slotError) return { status: "error" };
    if (!slot || slot.length === 0) return { status: "rate_limited", retryAfterSeconds: pushTestRetryAfterSeconds(now) };

    const result = await sendWebPush(
      { endpoint: device.subscription_endpoint as string, keys: { p256dh: keys.p256dh, auth: keys.auth } },
      pushTestPayload(),
    );
    if (result.expired) {
      // Mesma regra da rota de envio: inscrição recusada pelo provedor deixa de ser usada.
      await db.from("notification_devices").update({ enabled: false, updated_at: new Date().toISOString() }).eq("id", device.id);
      return { status: "expired", httpStatus: result.status };
    }
    return result.ok ? { status: "accepted", httpStatus: result.status } : { status: "rejected", httpStatus: result.status };
  } catch {
    // Nunca devolver chaves, inscrição ou detalhes internos ao navegador.
    return { status: "error" };
  }
}
