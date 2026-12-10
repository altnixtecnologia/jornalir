"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useAuth } from "../../lib/auth/AuthProvider";
import { disableMyPushDeviceAction, listMyPushDevicesAction, sendMyPushTestAction } from "./actions";
import { notify } from "../../lib/feedback/notify";
import {
  NOTIFICATION_PREFERENCES_CHANGED_EVENT,
  PREFERENCE_NOTICE_TEXT,
  preferenceNotice,
  type NotificationPreferenceFlags,
} from "../../lib/notifications/notificationPreferenceDefaults";
import { pushTestMessage } from "../../lib/notifications/pushTestPolicy";
import {
  PUSH_DEVICE_HEALTH_TEXT,
  pushDeviceSuggestedAction,
  type PushDeviceSummary,
} from "../../lib/notifications/pushDeviceInventory";

/** "stale": este navegador tem inscrição criada com outra chave de envio; precisa recadastrar. */
type Setup = "loading" | "unsupported" | "unconfigured" | "blocked" | "ready" | "active" | "stale";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function decodePublicKey(base64: string): Uint8Array {
  const padded = base64.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - padded.length % 4) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function matchesServerKey(subscription: PushSubscription, key: string): boolean {
  const registered = subscription.options.applicationServerKey;
  if (!registered) return false;
  const current = new Uint8Array(registered);
  const expected = decodePublicKey(key);
  return current.length === expected.length && current.every((value, index) => value === expected[index]);
}

export function PushDeviceRegistration(): JSX.Element {
  const client = useMemo(() => createSupabaseBrowserClient(), []);
  const { profile, localPreview } = useAuth();
  const [setup, setSetup] = useState<Setup>("loading");
  const [key, setKey] = useState("");
  const [working, setWorking] = useState(false);
  /** Estado das preferências informado pela seção acima (mesma página); nenhuma consulta extra. */
  const [prefs, setPrefs] = useState<{ saved: boolean; flags: NotificationPreferenceFlags } | null>(null);
  /** Lista dos dispositivos da conta: carregada uma vez ao abrir e depois de cada ação (nunca por intervalo). */
  const [devices, setDevices] = useState<PushDeviceSummary[] | null>(null);
  const [devicesError, setDevicesError] = useState(false);
  const [listVersion, setListVersion] = useState(0);
  /** Só depois da verificação inicial (evita duas cargas); mudanças posteriores recarregam por listVersion. */
  const checked = setup !== "loading";

  useEffect(() => {
    if (localPreview || !profile?.id || !checked) return;
    let cancelled = false;
    void (async () => {
      let endpoint: string | null = null;
      try {
        const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration("/") : undefined;
        endpoint = (await registration?.pushManager.getSubscription())?.endpoint ?? null;
      } catch { endpoint = null; }
      const result = await listMyPushDevicesAction(endpoint);
      if (cancelled) return;
      if (result.ok) { setDevices(result.devices); setDevicesError(false); } else setDevicesError(true);
    })();
    return () => { cancelled = true; };
  }, [checked, localPreview, profile?.id, listVersion]);

  useEffect(() => {
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; saved?: boolean; flags?: NotificationPreferenceFlags }>).detail;
      if (detail?.source === "preferences" && detail.flags) setPrefs({ saved: detail.saved === true, flags: detail.flags });
    };
    window.addEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, onChanged);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function check(): Promise<void> {
      if (localPreview || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (!cancelled) setSetup("unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (!cancelled) setSetup("blocked");
        return;
      }
      try {
        const response = await fetch("/api/push/config", { cache: "no-store" });
        if (!response.ok) throw new Error("Configuração indisponível");
        const config = await response.json() as { publicKey?: string; enabled?: boolean };
        if (cancelled) return;
        if (!config.enabled || !config.publicKey) {
          setSetup("unconfigured");
          return;
        }
        setKey(config.publicKey);
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = registration ? await registration.pushManager.getSubscription() : null;
        if (subscription && !matchesServerKey(subscription, config.publicKey)) {
          if (!cancelled) setSetup("stale");
          return;
        }
        if (!subscription || !profile?.id) {
          if (!cancelled) setSetup("ready");
          return;
        }
        const { data, error } = await client.from("notification_devices")
          .select("id")
          .eq("profile_id", profile.id)
          .eq("app_kind", "sistema")
          .eq("subscription_endpoint", subscription.endpoint)
          .eq("enabled", true)
          .maybeSingle();
        if (cancelled) return;
        if (error) throw new Error(error.message);
        setSetup(data ? "active" : "ready");
      } catch {
        if (!cancelled) setSetup("unconfigured");
      }
    }
    void check();
    return () => { cancelled = true; };
  }, [client, localPreview, profile?.id]);

  async function activate(forceNew = false): Promise<void> {
    if (!profile || !key || working || localPreview) return;
    setWorking(true);
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setSetup("blocked");
        notify.warning("Notificações bloqueadas", "O navegador não autorizou notificações. Você pode revisar a permissão nas configurações do dispositivo.");
        return;
      }
      let existing = await registration.pushManager.getSubscription();
      if (existing && (forceNew || !matchesServerKey(existing, key))) {
        // A linha antiga deixa de receber (não é excluída; preferências intactas). Antes, ficava ativa e falhando.
        await client.from("notification_devices")
          .update({ enabled: false, updated_at: new Date().toISOString() })
          .eq("profile_id", profile.id).eq("app_kind", "sistema")
          .eq("subscription_endpoint", existing.endpoint);
        await existing.unsubscribe();
        existing = null;
      }
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodePublicKey(key) as BufferSource,
      });
      const json = subscription.toJSON();
      const endpoint = subscription.endpoint;
      if (!endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error("Assinatura push incompleta");
      const platform = /android/i.test(navigator.userAgent) ? "android"
        : /iphone|ipad|ipod/i.test(navigator.userAgent) ? "ios" : "web";
      const { error } = await client.from("notification_devices").upsert({
        profile_id: profile.id, app_kind: "sistema", platform,
        subscription_endpoint: endpoint, subscription_payload: json,
        enabled: true, updated_at: new Date().toISOString(),
      }, { onConflict: "app_kind,subscription_endpoint" });
      if (error) throw new Error(error.message);
      setSetup("active");
      setListVersion((v) => v + 1);
      // Preferências não são gravadas aqui (consentimento explícito): a pessoa confere e confirma na seção acima.
      if (prefs && !prefs.saved) notify.success("Dispositivo registrado", "Agora confira e confirme acima os tipos de aviso que deseja receber.");
      else notify.success("Dispositivo registrado", "Este dispositivo receberá os tipos de aviso marcados acima.");
    } catch (error) {
      notify.error("Dispositivo não registrado", error instanceof Error ? error.message : "Não foi possível registrar este dispositivo.");
    } finally {
      setWorking(false);
    }
  }

  async function sendTest(): Promise<void> {
    if (working || !profile) return;
    setWorking(true);
    try {
      // Teste explícito: só para a inscrição deste navegador; independe das categorias marcadas.
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) {
        setSetup("ready");
        notify.error("Dispositivo não ativo", "Ative as notificações neste dispositivo primeiro.");
        return;
      }
      const outcome = await sendMyPushTestAction(subscription.endpoint);
      const message = pushTestMessage(outcome);
      if (outcome.status === "expired" || outcome.status === "device_not_active") setSetup("ready");
      if (outcome.status === "rejected" && (outcome.httpStatus === 401 || outcome.httpStatus === 403)) setSetup("stale");
      if (outcome.status !== "rate_limited") setListVersion((v) => v + 1);
      if (message.ok) notify.success(message.title, message.text);
      else if (outcome.status === "rate_limited") notify.warning(message.title, message.text);
      else notify.error(message.title, message.text);
    } catch {
      notify.error("Teste não enviado", "Não foi possível enviar o teste agora.");
    } finally {
      setWorking(false);
    }
  }

  async function deactivate(): Promise<void> {
    if (!profile || working) return;
    setWorking(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        const { error } = await client.from("notification_devices")
          .update({ enabled: false, updated_at: new Date().toISOString() })
          .eq("profile_id", profile.id).eq("app_kind", "sistema")
          .eq("subscription_endpoint", subscription.endpoint);
        if (error) throw new Error(error.message);
        await subscription.unsubscribe();
      }
      setSetup("ready");
      setListVersion((v) => v + 1);
      notify.success("Dispositivo desativado", "Este dispositivo foi desativado para notificações.");
    } catch (error) {
      notify.error("Não foi possível desativar", error instanceof Error ? error.message : "Não foi possível desativar este dispositivo.");
    } finally {
      setWorking(false);
    }
  }

  async function disableOther(device: PushDeviceSummary): Promise<void> {
    if (working) return;
    if (!window.confirm("Desativar \"" + device.label + "\"? Ele deixa de receber avisos. As preferências continuam como estão e é possível ativar de novo no próprio aparelho.")) return;
    setWorking(true);
    try {
      const result = await disableMyPushDeviceAction(device.id);
      if (!result.ok) throw new Error("falha");
      if (device.isCurrent) setSetup("ready");
      setListVersion((v) => v + 1);
      notify.success("Dispositivo desativado", "As preferências não foram alteradas.");
    } catch {
      notify.error("Não foi possível desativar", "Tente novamente em instantes.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
    <section className="form-section" aria-label="Registro do dispositivo">
      <h2>Dispositivo atual</h2>
      <p className="helper-text">O navegador pedirá permissão somente quando você escolher ativar. Os tipos de aviso recebidos são os confirmados acima. O teste vai somente a este dispositivo, independentemente dos tipos marcados.</p>
      {setup === "loading" ? <p className="helper-text">Verificando compatibilidade...</p> : null}
      {setup === "unsupported" ? <p className="helper-text">Este navegador ou modo de visualização não suporta notificações push.</p> : null}
      {setup === "unconfigured" ? <p className="helper-text">Cadastro de dispositivos preparado; aguardando a configuração de envio push.</p> : null}
      {setup === "blocked" ? <p className="helper-text">Notificações bloqueadas pelo navegador.</p> : null}
      {setup === "stale" ? (
        <>
          <p className="helper-text" role="status">A inscrição deste dispositivo foi criada com outra chave de envio e não recebe avisos. Recadastre para voltar a receber; as preferências continuam as mesmas.</p>
          <button type="button" className="form-action-primary" disabled={working} onClick={() => void activate(true)}>{working ? "Recadastrando..." : "Recadastrar este dispositivo"}</button>
        </>
      ) : null}
      {setup === "ready" ? <button type="button" className="form-action-primary" disabled={working} onClick={() => void activate()}>{working ? "Registrando..." : "Ativar notificações neste dispositivo"}</button> : null}
      {setup === "active" && prefs ? (() => {
        const notice = preferenceNotice(prefs.saved, prefs.flags);
        return notice ? <p className="helper-text" role="status">{PREFERENCE_NOTICE_TEXT[notice]}</p> : null;
      })() : null}
      {setup === "active" ? (
        <div className="flex flex-wrap gap-3">
          <button type="button" className="form-action-primary" disabled={working} onClick={() => void sendTest()}>
            {working ? "Aguarde..." : "Enviar teste ao meu dispositivo"}
          </button>
          <button type="button" disabled={working} onClick={() => void deactivate()}>
            Desativar notificações neste dispositivo
          </button>
          <button type="button" disabled={working} onClick={() => void activate(true)}>
            Recadastrar este dispositivo
          </button>
        </div>
      ) : null}
    </section>
    <section className="form-section" aria-label="Meus dispositivos">
      <h2>Meus dispositivos</h2>
      <p className="helper-text">Aparelhos e navegadores cadastrados na sua conta. Desativar não apaga histórico nem preferências. Para recadastrar outro aparelho, abra o sistema nele.</p>
      {devicesError ? <p className="helper-text">Não foi possível carregar a lista agora.</p> : null}
      {devices && devices.length === 0 ? <p className="helper-text">Nenhum dispositivo cadastrado.</p> : null}
      {devices && devices.length > 0 ? (
        <ul className="grid gap-3">
          {devices.map((device) => {
            const action = pushDeviceSuggestedAction(device);
            return (
              <li key={device.id} className="rounded-md border p-3">
                <p><strong>{device.label}</strong>{device.isCurrent ? " — este dispositivo" : ""}</p>
                <p className="helper-text">Cadastrado em {formatDate(device.createdAt)} · último aviso aceito: {formatDate(device.lastSuccessAt)}
                  {device.lastFailureAt ? " · última falha: " + formatDate(device.lastFailureAt) + (device.lastFailureStatus ? " (HTTP " + device.lastFailureStatus + ")" : "") : ""}</p>
                <p className="helper-text" role="status">{PUSH_DEVICE_HEALTH_TEXT[device.health]}</p>
                <div className="flex flex-wrap gap-3">
                  {action === "recadastrar" ? (
                    <button type="button" className="form-action-primary" disabled={working} onClick={() => void activate(true)}>Recadastrar este dispositivo</button>
                  ) : null}
                  {device.enabled ? (
                    <button type="button" disabled={working} onClick={() => void disableOther(device)}>Desativar</button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
    </>
  );
}
