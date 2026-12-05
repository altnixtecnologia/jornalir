"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { useAuth } from "../../lib/auth/AuthProvider";
import { notify } from "../../lib/feedback/notify";
import {
  INITIAL_SISTEMA_PREFERENCES,
  NOTIFICATION_PREFERENCES_CHANGED_EVENT,
  NOTIFICATION_PREFERENCES_OFF,
  PREFERENCE_NOTICE_TEXT,
  preferenceNotice,
  type NotificationPreferenceFlags as Flags,
} from "../../lib/notifications/notificationPreferenceDefaults";

const OPTIONS: { id: keyof Flags; label: string; description: string }[] = [
  { id: "ordinary_enabled", label: "Avisos administrativos", description: "Notificações sobre atividades do sistema. O teste do dispositivo usa este tipo." },
  { id: "urgent_enabled", label: "Avisos importantes", description: "Alertas relevantes do jornal, quando esse canal estiver ativo." },
  { id: "agenda_enabled", label: "Avisos da Agenda", description: "Lembretes de tarefas e convites individuais para reuniões, no dispositivo em que você ativar o Web Push." },
  { id: "sound_enabled", label: "Permitir som", description: "Quando compatível com as permissões do celular." },
  { id: "vibration_enabled", label: "Permitir vibração", description: "Quando o sistema operacional e o dispositivo permitirem." },
];
export function NotificationPreferences(): JSX.Element {
  const client = useMemo(() => createSupabaseBrowserClient(), []);
  const { profile, localPreview } = useAuth();
  const [flags, setFlags] = useState<Flags>(NOTIFICATION_PREFERENCES_OFF);
  /** null = carregando; false = ainda não há preferências salvas (nenhum push é enviado). */
  const [saved, setSaved] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (isCancelled: () => boolean = () => false): Promise<void> => {
    if (!profile || localPreview) { setSaved(false); return; }
    const { data, error } = await client.from("notification_preferences")
      .select("ordinary_enabled,urgent_enabled,agenda_enabled,sound_enabled,vibration_enabled")
      .eq("profile_id", profile.id).eq("app_kind", "sistema").maybeSingle();
    if (isCancelled()) return;
    if (error) {
      notify.error("Não foi possível carregar as preferências", error.message);
      setSaved(false);
      return;
    }
    const current = data ? (data as Flags) : INITIAL_SISTEMA_PREFERENCES; // sem linha: sugestão inicial, ainda não gravada
    setFlags(current);
    setSaved(Boolean(data));
    // Informa a seção do dispositivo (mesma página) sem ela repetir a consulta.
    window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFERENCES_CHANGED_EVENT, { detail: { source: "preferences", saved: Boolean(data), flags: current } }));
  }, [client, profile, localPreview]);

  useEffect(() => {
    let cancelled = false;
    void load(() => cancelled);
    // Recarrega uma vez quando a ativação do dispositivo (mesma página) cria a configuração inicial.
    const onChanged = (event: Event) => {
      if ((event as CustomEvent<{ source?: string }>).detail?.source === "preferences") return; // o próprio salvamento
      void load(() => cancelled);
    };
    window.addEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, onChanged);
    return () => { cancelled = true; window.removeEventListener(NOTIFICATION_PREFERENCES_CHANGED_EVENT, onChanged); };
  }, [load]);

  async function save(): Promise<void> {
    if (!profile || localPreview || saving) return;
    setSaving(true);
    const { error } = await client.from("notification_preferences").upsert({
      profile_id: profile.id,
      app_kind: "sistema",
      ...flags,
      updated_at: new Date().toISOString(),
    }, { onConflict: "profile_id,app_kind" });
    if (error) notify.error("Preferências não salvas", error.message);
    else {
      setSaved(true);
      window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFERENCES_CHANGED_EVENT, { detail: { source: "preferences", saved: true, flags } }));
      notify.success("Preferências salvas", "Suas preferências de notificação foram registradas.");
    }
    setSaving(false);
  }

  const notice = saved === null || localPreview ? null : preferenceNotice(saved, flags);

  return (
    <section className="form-section" aria-label="Preferências de notificação">
      <h2>Notificações do aplicativo</h2>
      <p className="helper-text">Escolha quais notificações push deseja receber nos dispositivos em que ativar o push (seção abaixo). Os avisos do sininho do sistema aparecem sempre, independentemente destas escolhas e da permissão do navegador. O Telegram da Agenda permanece independente.</p>
      {localPreview ? <p className="helper-text">Pré-visualização: configurações não são salvas.</p> : null}
      {notice ? <p className="helper-text" role="status"><strong>{PREFERENCE_NOTICE_TEXT[notice]}</strong>{notice === "not_saved" ? " A sugestão abaixo liga apenas os avisos da Agenda; ajuste e salve." : null}</p> : null}
      {saved === null ? <p>Carregando preferências...</p> : (
        <>
          <div className="notification-preferences-list">
            {OPTIONS.map((option) => (
              <label key={option.id} className="notification-preference-item">
                <input
                  type="checkbox"
                  checked={flags[option.id]}
                  disabled={saving || localPreview}
                  onChange={(event) => setFlags((current) => ({ ...current, [option.id]: event.target.checked }))}
                />
                <span><strong>{option.label}</strong><small>{option.description}</small></span>
              </label>
            ))}
          </div>
          <button type="button" className="form-action-primary" disabled={saving || localPreview} onClick={() => void save()}>
            {saving ? "Salvando..." : "Salvar preferências"}
          </button>
        </>
      )}
    </section>
  );
}
