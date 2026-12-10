/**
 * Dispositivos de notificação da própria conta (05/12/2026) — regras puras (sem rede, sem banco).
 *
 * Motivo: um aparelho cadastrado em 10/11 (Firefox, serviço de push da Mozilla) recebia `Web Push HTTP 401` a cada
 * envio e continuava ativo. 401/403 do serviço de push significam que a assinatura VAPID não corresponde à chave com
 * que a inscrição foi criada (p.ex. inscrição feita com outra chave pública). Diferente de 404/410 (inscrição expirada,
 * desativada automaticamente desde sempre), 401/403 NÃO desativam sozinhos: a pessoa vê o motivo e decide desativar
 * ou recadastrar. Preferências nunca são alteradas por estas ações.
 *
 * Nada aqui expõe endpoint, chaves ou identificadores do provedor ao navegador: só rótulo, datas e situação.
 */

export type PushProvider = "google" | "mozilla" | "apple" | "microsoft" | "desconhecido";

export type PushDeviceHealth =
  | "ok"            // última entrega aceita pelo serviço de push
  | "sem_entregas"  // ativo, ainda sem nenhum envio registrado
  | "chave_diferente" // 401/403: precisa recadastrar no próprio aparelho
  | "expirado"      // 404/410: o serviço de push encerrou a inscrição
  | "falha"         // outra falha (rede, 5xx, 429...): pode ser temporária
  | "desativado";

export interface PushDeviceSummary {
  id: string;
  label: string;
  platform: string;
  createdAt: string;
  enabled: boolean;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastFailureStatus: number | null;
  health: PushDeviceHealth;
  isCurrent: boolean;
}

export function pushProviderFromEndpoint(endpoint: string | null | undefined): PushProvider {
  if (!endpoint) return "desconhecido";
  let host: string;
  try { host = new URL(endpoint).hostname.toLowerCase(); } catch { return "desconhecido"; }
  if (host === "fcm.googleapis.com") return "google";
  if (host === "updates.push.services.mozilla.com") return "mozilla";
  if (host === "web.push.apple.com" || host.endsWith(".push.apple.com")) return "apple";
  if (host.endsWith(".notify.windows.com")) return "microsoft";
  return "desconhecido";
}

const PROVIDER_LABEL: Record<PushProvider, string> = {
  google: "Chrome, Edge ou Android",
  mozilla: "Firefox",
  apple: "Safari (iPhone, iPad ou Mac)",
  microsoft: "Windows",
  desconhecido: "Navegador",
};

const PLATFORM_LABEL: Record<string, string> = { android: "Android", ios: "iPhone/iPad", web: "computador ou navegador" };

export function pushDeviceLabel(endpoint: string | null | undefined, platform: string | null | undefined): string {
  const provider = PROVIDER_LABEL[pushProviderFromEndpoint(endpoint)];
  const where = PLATFORM_LABEL[platform ?? ""] ?? null;
  return where ? provider + " · " + where : provider;
}

/** Converte `last_error` gravado pela rota ("Web Push HTTP 401") no código HTTP; outras mensagens → null. */
export function httpStatusFromDeliveryError(lastError: string | null | undefined): number | null {
  const match = /^Web Push HTTP (\d{3})$/.exec((lastError ?? "").trim());
  return match ? Number(match[1]) : null;
}

/** Inscrição criada com outra chave VAPID (ou assinatura recusada): só se resolve recadastrando no aparelho. */
export function isKeyMismatchStatus(status: number | null | undefined): boolean {
  return status === 401 || status === 403;
}

export function isExpiredStatus(status: number | null | undefined): boolean {
  return status === 404 || status === 410;
}

export interface DeliveryFact { status: string; at: string; lastError: string | null }

/**
 * Situação do aparelho a partir da entrega mais recente (a ordem importa: um sucesso posterior a uma falha
 * significa que o aparelho voltou a funcionar).
 */
export function pushDeviceHealth(enabled: boolean, latest: DeliveryFact | null): PushDeviceHealth {
  if (!enabled) return "desativado";
  if (!latest) return "sem_entregas";
  if (latest.status === "sent") return "ok";
  const http = httpStatusFromDeliveryError(latest.lastError);
  if (latest.status === "expired" || isExpiredStatus(http)) return "expirado";
  if (isKeyMismatchStatus(http)) return "chave_diferente";
  return "falha";
}

export const PUSH_DEVICE_HEALTH_TEXT: Record<PushDeviceHealth, string> = {
  ok: "Funcionando: o último aviso foi aceito pelo serviço de push.",
  sem_entregas: "Ativo, ainda sem avisos enviados.",
  chave_diferente: "Inscrição inválida (chave de envio diferente). Abra o sistema neste aparelho e use \"Recadastrar este dispositivo\", ou desative-o.",
  expirado: "Inscrição encerrada pelo serviço de push. Ative novamente no próprio aparelho, se quiser continuar recebendo.",
  falha: "Último envio falhou (pode ser temporário).",
  desativado: "Desativado: não recebe avisos.",
};

/** Ação sugerida na lista (o aparelho atual pode ser recadastrado aqui; os demais, só no próprio aparelho). */
export function pushDeviceSuggestedAction(device: Pick<PushDeviceSummary, "health" | "isCurrent">): "recadastrar" | "desativar" | null {
  if (device.health === "chave_diferente" || device.health === "expirado") return device.isCurrent ? "recadastrar" : "desativar";
  return null;
}

/** Mesmo identificador que o navegador usa para reconhecer "este dispositivo" sem enviar o endpoint de volta. */
export function samePushEndpoint(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === "string" && typeof b === "string" && a.length > 0 && a === b;
}

/** Limite de linhas mostradas: os ativos primeiro, depois os desativados mais recentes. */
export const PUSH_DEVICE_LIST_LIMIT = 12;

export function orderPushDevices(devices: PushDeviceSummary[]): PushDeviceSummary[] {
  return [...devices]
    .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || Number(b.enabled) - Number(a.enabled) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, PUSH_DEVICE_LIST_LIMIT);
}
