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
import {
  httpStatusFromDeliveryError,
  orderPushDevices,
  pushDeviceHealth,
  pushDeviceLabel,
  samePushEndpoint,
  type DeliveryFact,
  type PushDeviceSummary,
} from "../../lib/notifications/pushDeviceInventory";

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Lista os dispositivos da PRÓPRIA conta (05/12/2026) com rótulo, datas e situação da última entrega.
 * Consulta sob demanda (abertura da página ou depois de uma ação), nunca periódica. Não devolve endpoint, chaves ou
 * ids do provedor: "este dispositivo" é reconhecido comparando, no servidor, o endpoint enviado pelo navegador.
 */
export async function listMyPushDevicesAction(currentEndpoint: string | null): Promise<{ ok: true; devices: PushDeviceSummary[] } | { ok: false }> {
  try {
    const browserSession = createSupabaseServerClient();
    const { data: { user }, error: authError } = await browserSession.auth.getUser();
    if (authError || !user) return { ok: false };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !secret) return { ok: false };
    const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: rows, error } = await db.from("notification_devices")
      .select("id,platform,subscription_endpoint,enabled,created_at")
      .eq("profile_id", user.id).eq("app_kind", "sistema")
      .order("created_at", { ascending: false }).limit(30);
    if (error) return { ok: false };
    const devices = rows ?? [];
    const ids = devices.map((d) => d.id as string);
    const facts = new Map<string, { latest: DeliveryFact | null; lastSuccessAt: string | null; lastFailure: DeliveryFact | null }>();
    if (ids.length > 0) {
      const { data: deliveries, error: deliveryError } = await db.from("notification_deliveries")
        .select("device_id,status,last_error,created_at")
        .in("device_id", ids).order("created_at", { ascending: false }).limit(300);
      if (deliveryError) return { ok: false };
      for (const row of deliveries ?? []) {
        const id = row.device_id as string;
        const fact: DeliveryFact = { status: row.status as string, at: row.created_at as string, lastError: (row.last_error as string | null) ?? null };
        const entry = facts.get(id) ?? { latest: null, lastSuccessAt: null, lastFailure: null };
        if (!entry.latest) entry.latest = fact;
        if (fact.status === "sent" && !entry.lastSuccessAt) entry.lastSuccessAt = fact.at;
        if (fact.status !== "sent" && fact.status !== "pending" && !entry.lastFailure) entry.lastFailure = fact;
        facts.set(id, entry);
      }
    }
    const summaries: PushDeviceSummary[] = devices.map((d) => {
      const f = facts.get(d.id as string);
      return {
        id: d.id as string,
        label: pushDeviceLabel(d.subscription_endpoint as string, d.platform as string),
        platform: (d.platform as string) ?? "web",
        createdAt: d.created_at as string,
        enabled: d.enabled === true,
        lastSuccessAt: f?.lastSuccessAt ?? null,
        lastFailureAt: f?.lastFailure?.at ?? null,
        lastFailureStatus: httpStatusFromDeliveryError(f?.lastFailure?.lastError),
        health: pushDeviceHealth(d.enabled === true, f?.latest ?? null),
        isCurrent: samePushEndpoint(d.subscription_endpoint as string, currentEndpoint),
      };
    });
    return { ok: true, devices: orderPushDevices(summaries) };
  } catch {
    return { ok: false };
  }
}

/**
 * Desativa um dispositivo da PRÓPRIA conta (não exclui a linha nem o histórico; preferências intactas).
 * Usa a sessão do usuário: a política RLS `device_owner_update` garante que só o dono altera.
 */
export async function disableMyPushDeviceAction(deviceId: string): Promise<{ ok: boolean }> {
  try {
    if (!UUID.test(deviceId)) return { ok: false };
    const browserSession = createSupabaseServerClient();
    const { data: { user }, error: authError } = await browserSession.auth.getUser();
    if (authError || !user) return { ok: false };
    const { data, error } = await browserSession.from("notification_devices")
      .update({ enabled: false, updated_at: new Date().toISOString() })
      .eq("id", deviceId).eq("profile_id", user.id).eq("app_kind", "sistema")
      .select("id");
    return { ok: !error && (data?.length ?? 0) === 1 };
  } catch {
    return { ok: false };
  }
}
