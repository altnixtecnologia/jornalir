import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { GET as runPushCron } from "../push/route";
import { GET as runNativePushCron } from "../native-push/route";
import { flushSiteRequestTelegram, readSiteRequestTelegramConfig, type SiteRequestRow } from "../../../../lib/notifications/siteRequestTelegram";
import { reportRemote, withRemoteAnalyzer } from "../../../../lib/analyzer/remote-client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type AgendaRow = {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  event_date: string;
  start_time: string | null;
  reminder_minutes: number | null;
};
const TZ = "America/Sao_Paulo";

function nowLocal(): string {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return map.year + "-" + map.month + "-" + map.day + "T" + map.hour + ":" + map.minute;
}

function atMinute(local: string, difference: number): string {
  // A conta em UTC serve apenas para somar minutos, preservando
  // os componentes da data/hora local, sem converter o fuso.
  const date = new Date(local + ":00Z");
  date.setUTCMinutes(date.getUTCMinutes() + difference);
  return date.toISOString().slice(0, 16);
}

async function sendTelegramReminders(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const token = process.env.AGENDA_TELEGRAM_BOT_TOKEN;
  const chatId = process.env.AGENDA_TELEGRAM_GROUP_CHAT_ID;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!token || !chatId || !url || !serviceRoleKey) {
    return NextResponse.json({ error: "Telegram ou Supabase não configurados." }, { status: 503 });
  }

  const supabase = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    // Next.js pode reter respostas GET do PostgREST entre chamadas do cron.
    // Compromissos cancelados, editados ou excluidos devem ser lidos imediatamente.
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  const current = nowLocal();
  const date = current.slice(0, 10);
  const tomorrow = atMinute(date + "T00:00", 1440).slice(0, 10);
  const { data, error } = await supabase
    .from("agenda_events")
    .select("id,title,description,location,event_date,start_time,reminder_minutes")
    .eq("status", "scheduled")
    .gte("event_date", date)
    .lte("event_date", tomorrow);
  if (error) return NextResponse.json({ error: "Falha ao buscar compromissos." }, { status: 500 });

  let sent = 0;
  let failed = 0;
  for (const event of (data ?? []) as AgendaRow[]) {
    if (event.reminder_minutes === null || !event.start_time) continue;
    const dueAt = atMinute(event.event_date + "T" + (event.start_time ?? "00:00").slice(0, 5), -event.reminder_minutes);
    // A chamada deve ocorrer em até 10 minutos do vencimento.
    if (dueAt > current || atMinute(dueAt, 10) <= current) continue;
    const eventKey = event.id + ":" + dueAt + ":" + event.reminder_minutes;
    // A reserva UNIQUE vem antes do envio: chamadas concorrentes não duplicam avisos.
    const claim = await supabase.from("agenda_telegram_delivery")
      .insert({ event_key: eventKey, event_id: event.id, delivery_status: "pending" });
    if (claim.error?.code === "23505") continue;
    if (claim.error) { failed += 1; continue; }

    const assignees = await supabase.from("agenda_event_assignees")
      .select("profile_id").eq("event_id", event.id);
    const ids = (assignees.data ?? []).map((row) => row.profile_id);
    const profiles = ids.length ? await supabase.from("profiles").select("name").in("id", ids) : null;
    const names = (profiles?.data ?? []).map((row) => row.name).filter(Boolean).join(", ");
    const lines = [
      "📅 Jornal IR | Lembrete da Agenda",
      event.title,
      "Quando: " + event.event_date.split("-").reverse().join("/") + " às " + event.start_time?.slice(0, 5) + "h",
      names ? "Responsáveis: " + names : null,
      event.location ? "Local: " + event.location : null,
      event.description ? "Observações: " + event.description.slice(0, 1500) : null,
    ].filter(Boolean);
    try {
      const response = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: lines.join("\n"), disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        const message = "Telegram HTTP " + response.status;
        await supabase.from("agenda_telegram_delivery").update({
          delivery_status: "failed", last_error: message,
        }).eq("event_key", eventKey);
        failed += 1;
        continue;
      }
      const result = await supabase.from("agenda_telegram_delivery").update({
        delivery_status: "sent", sent_at: new Date().toISOString(), last_error: null,
      }).eq("event_key", eventKey);
      if (result.error) { failed += 1; continue; }
      sent += 1;
    } catch (error) {
      // Resposta perdida pode significar envio efetivado: nao repetir automaticamente.
      await supabase.from("agenda_telegram_delivery").update({
        delivery_status: "uncertain", last_error: error instanceof Error ? error.message.slice(0, 300) : "Sem resposta",
      }).eq("event_key", eventKey);
      failed += 1;
    }
  }
  return NextResponse.json({ sent, failed });
}

async function sendSiteRequestNotices(): Promise<Record<string, unknown>> {
  const config = readSiteRequestTelegramConfig(process.env);
  if (!config.enabled) return { status: "disabled" };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return { status: "error" };
  const supabase = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  return await flushSiteRequestTelegram(config, {
    async claim(limit) {
      const { data, error } = await supabase.rpc("claim_site_request_telegram", { p_limit: limit });
      if (error) throw new Error(error.message);
      return (data ?? []) as SiteRequestRow[];
    },
    async finish(requestId, status, providerId, error) {
      const { error: finishError } = await supabase.rpc("finish_site_request_telegram", {
        p_request_id: requestId, p_status: status, p_provider_id: providerId, p_error: error,
      });
      if (finishError) throw new Error(finishError.message);
    },
  });
}

// Uma única chamada do pg_cron executa os dois processadores isoladamente.
// Mesmo uma falha na configuração/consulta do Telegram não interrompe o push,
// e uma falha no push não impede o lembrete Telegram de ser processado.
async function getHandler(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const [telegram, push, nativePush] = await Promise.allSettled([
    sendTelegramReminders(request),
    runPushCron(request),
    runNativePushCron(request),
  ]);

  // Avisos de solicitações do portal ao mesmo grupo (desligado por padrão; sem novo cron).
  let siteRequests: Record<string, unknown>;
  try { siteRequests = await sendSiteRequestNotices(); } catch { siteRequests = { status: "error" }; }

  let telegramResult: Record<string, unknown>;
  if (telegram.status === "fulfilled") {
    telegramResult = await telegram.value.json() as Record<string, unknown>;
    if (!telegram.value.ok) telegramResult.status = telegram.value.status;
  } else {
    telegramResult = { status: "unavailable", sent: 0, failed: 1 };
  }
  let pushResult: Record<string, unknown>;
  if (push.status === "fulfilled") {
    pushResult = await push.value.json() as Record<string, unknown>;
    if (!push.value.ok) pushResult.status = push.value.status;
  } else {
    pushResult = { status: "unavailable", enabled: false };
  }
  let nativeResult: Record<string, unknown>;
  if (nativePush.status === "fulfilled") {
    nativeResult = await nativePush.value.json() as Record<string, unknown>;
    if (!nativePush.value.ok) nativeResult.status = nativePush.value.status;
  } else {
    nativeResult = { enabled: false, status: "unavailable", acceptedByFcm: 0 };
  }
  // O 200 agregado esconde falhas parciais: registra apenas o que e anormal (Analyzer, sem efeito na resposta).
  // "enabled:false" (flag desligada) e ociosidade NAO sao incidentes (modo soneca).
  const tgStatus = Number(telegramResult.status ?? 0);
  if (tgStatus >= 500 || Number(telegramResult.failed ?? 0) > 0) {
    await reportRemote({ module: "agenda", operation: "lembretes-telegram", severity: tgStatus === 503 ? "high" : "medium",
      errorCode: tgStatus ? "telegram_http_" + tgStatus : "telegram_send_failed", message: tgStatus === 503 ? "Telegram ou Supabase nao configurados na Vercel" : "Falha ao enviar lembrete da agenda", context: { http_status: tgStatus || undefined } });
  }
  if (pushResult.enabled !== false && Number(pushResult.status ?? 0) >= 500) {
    await reportRemote({ module: "notificacoes", operation: "push-web", severity: "medium", errorCode: "push_http_" + pushResult.status, message: "Falha no processamento de Web Push" });
  }
  if (nativeResult.enabled !== false && Number(nativeResult.status ?? 0) >= 500) {
    await reportRemote({ module: "notificacoes", operation: "push-nativo", severity: "medium", errorCode: "native_push_http_" + nativeResult.status, message: "Falha no processamento de push nativo" });
  }
  return NextResponse.json({ ...telegramResult, push: pushResult, nativePush: nativeResult, siteRequests }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export const GET = withRemoteAnalyzer({ module: "agenda", operation: "lembretes-telegram", routine: "agenda-telegram-reminders", authBearer: true }, getHandler);
