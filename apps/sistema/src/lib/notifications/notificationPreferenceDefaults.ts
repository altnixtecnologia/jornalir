/**
 * Preferências de notificação do IR Controle (05/12/2026).
 *
 * Sem linha em `notification_preferences` o envio (rota /api/cron/push e condição push_work_pending) não manda
 * nenhum push — é a regra vigente e continua assim no servidor. Em 05/12 nenhum funcionário tinha linha: ativar o
 * dispositivo e salvar preferências eram passos separados, a tela ainda dizia que o push "seria ativado depois" e
 * todas as opções começavam desmarcadas.
 *
 * Consentimento explícito (aprovado em 05/12): ausência de linha NÃO autoriza envio. Sem linha, a tela apenas
 * SUGERE a configuração inicial abaixo (marcada, ainda não gravada); a pessoa confere, altera e confirma. A
 * confirmação inicial usa insert ... on conflict do nothing: preferências já cadastradas nunca são sobrescritas.
 * Categorias existentes reaproveitadas: convites e lembretes da Agenda são a mesma categoria `agenda_enabled`.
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

/** Sugestão inicial: Agenda (convites e lembretes) e importantes ligados; administrativos comuns desligados. */
export const INITIAL_SISTEMA_PREFERENCES: NotificationPreferenceFlags = {
  ordinary_enabled: false,
  urgent_enabled: true,
  agenda_enabled: true,
  sound_enabled: true,
  vibration_enabled: true,
};

/** Avisa a seção de preferências (mesma página) que a linha foi criada/alterada; não gera consulta periódica. */
export const NOTIFICATION_PREFERENCES_CHANGED_EVENT = "ir:notification-preferences-changed";

export type PreferenceNotice = "not_saved" | "no_push_type" | null;

/** Aviso a mostrar na tela. `saved=false` significa que não existe linha: nenhum push de rotina será enviado. */
export function preferenceNotice(saved: boolean, flags: NotificationPreferenceFlags): PreferenceNotice {
  if (!saved) return "not_saved";
  if (!flags.ordinary_enabled && !flags.urgent_enabled && !flags.agenda_enabled) return "no_push_type";
  return null;
}

export const PREFERENCE_NOTICE_TEXT: Record<Exclude<PreferenceNotice, null>, string> = {
  not_saved: "Suas preferências ainda não foram confirmadas: nenhuma notificação push é enviada a você até confirmar. Os avisos do sininho continuam aparecendo normalmente.",
  no_push_type: "Nenhum tipo de aviso está marcado: você não receberá notificações push. Os avisos do sininho continuam aparecendo normalmente.",
};
