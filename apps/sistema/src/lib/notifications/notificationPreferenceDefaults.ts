/**
 * Preferências de notificação do IR Controle (05/12/2026).
 *
 * Sem linha em `notification_preferences` o envio (rota /api/cron/push e condição push_work_pending) não manda
 * nenhum push — é a regra vigente e continua assim no servidor. Em 05/12 nenhum funcionário tinha linha: ativar o
 * dispositivo e salvar preferências eram passos separados, a tela ainda dizia que o push "seria ativado depois" e
 * todas as opções começavam desmarcadas.
 *
 * Configuração inicial (só quando a pessoa ATIVA o push neste dispositivo e ainda não tem preferências): apenas a
 * Agenda — hoje o único tipo enviado pelo sistema à equipe (lembretes e convites dirigidos à própria pessoa). Avisos
 * administrativos (inclui o teste do dispositivo) e importantes ficam desligados até a pessoa marcar. Preferências
 * já salvas nunca são alteradas (insert ... on conflict do nothing).
 *
 * Os avisos do sininho do sistema não dependem destas escolhas nem da permissão do navegador.
 */

export type NotificationPreferenceFlags = {
  ordinary_enabled: boolean;
  urgent_enabled: boolean;
  agenda_enabled: boolean;
  sound_enabled: boolean;
  vibration_enabled: boolean;
};

export const NOTIFICATION_PREFERENCES_OFF: NotificationPreferenceFlags = {
  ordinary_enabled: false,
  urgent_enabled: false,
  agenda_enabled: false,
  sound_enabled: false,
  vibration_enabled: false,
};

export const INITIAL_SISTEMA_PREFERENCES: NotificationPreferenceFlags = {
  ordinary_enabled: false,
  urgent_enabled: false,
  agenda_enabled: true,
  sound_enabled: true,
  vibration_enabled: true,
};

/** Avisa a seção de preferências (mesma página) que a linha foi criada/alterada; não gera consulta periódica. */
export const NOTIFICATION_PREFERENCES_CHANGED_EVENT = "ir:notification-preferences-changed";

/** Linha a gravar na ativação do dispositivo; usar com upsert ignoreDuplicates (não sobrescreve escolhas salvas). */
export function initialPreferenceRow(profileId: string, nowIso: string): NotificationPreferenceFlags & { profile_id: string; app_kind: "sistema"; updated_at: string } {
  return { profile_id: profileId, app_kind: "sistema", ...INITIAL_SISTEMA_PREFERENCES, updated_at: nowIso };
}

export type PreferenceNotice = "not_saved" | "no_push_type" | "test_needs_ordinary" | null;

/**
 * Aviso a mostrar na tela. `saved=false` significa que não existe linha: nenhum push será enviado.
 * `forTest`: o botão "Enviar teste" usa o tipo administrativo.
 */
export function preferenceNotice(saved: boolean, flags: NotificationPreferenceFlags, forTest = false): PreferenceNotice {
  if (!saved) return "not_saved";
  if (!flags.ordinary_enabled && !flags.urgent_enabled && !flags.agenda_enabled) return "no_push_type";
  if (forTest && !flags.ordinary_enabled) return "test_needs_ordinary";
  return null;
}

export const PREFERENCE_NOTICE_TEXT: Record<Exclude<PreferenceNotice, null>, string> = {
  not_saved: "Suas preferências ainda não foram salvas: nenhuma notificação push é enviada a você até salvar. Os avisos do sininho continuam aparecendo normalmente.",
  no_push_type: "Nenhum tipo de aviso está marcado: você não receberá notificações push. Os avisos do sininho continuam aparecendo normalmente.",
  test_needs_ordinary: "O teste do dispositivo usa o tipo \"Avisos administrativos\". Marque e salve essa opção para recebê-lo.",
};
