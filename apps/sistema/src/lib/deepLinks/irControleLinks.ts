// Deep links do IR Controle. Os links enviados (Telegram, sininho, e-mail) são HTTPS comuns de
// https://controle.altnix.com.br/sistema/...: no Android o App Link verificado abre o aplicativo instalado
// diretamente no registro; sem o app (ou no iOS e no computador) o mesmo link abre o navegador/sistema.
// Nenhum esquema de URL paralelo e nenhuma autenticação contornada: a rota aberta continua protegida pelo login.

export const IR_CONTROLE_HOST = "controle.altnix.com.br";
export const IR_CONTROLE_ANDROID_PACKAGE = "com.jornalir.controle";
/** Caminhos que o aplicativo aceita (mesmos do intent-filter do manifest e do middleware). */
export const IR_CONTROLE_LINK_PREFIXES = ["/sistema/", "/agenda"] as const;

/**
 * Converte a URL recebida pelo evento `appUrlOpen` em um caminho interno seguro, ou null.
 * Rejeita outro host, esquema, porta, credenciais embutidas, caminhos fora da lista e `//` (open redirect).
 */
export function resolveInAppPath(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.length > 2048) return null;
  let url: URL;
  try { url = new URL(rawUrl); } catch { return null; }
  if (url.protocol !== "https:" || url.hostname !== IR_CONTROLE_HOST || url.port || url.username || url.password) return null;
  const path = url.pathname;
  if (path.startsWith("//") || path.includes("\\") || path.includes("..")) return null;
  const allowed = IR_CONTROLE_LINK_PREFIXES.some((prefix) => (prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix || path.startsWith(prefix + "/")));
  return allowed ? path + url.search : null;
}

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** Impressões SHA-256 do certificado de assinatura (separadas por vírgula). Entradas inválidas são ignoradas. */
export function parseCertFingerprints(value: string | undefined): string[] {
  return (value ?? "").split(",").map((item) => item.trim().toUpperCase()).filter((item) => FINGERPRINT.test(item));
}

/** Documento Digital Asset Links. Sem impressão válida configurada não há documento (nunca um valor fictício). */
export function buildAssetLinks(value: string | undefined): Array<Record<string, unknown>> | null {
  const fingerprints = parseCertFingerprints(value);
  if (fingerprints.length === 0) return null;
  return [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: IR_CONTROLE_ANDROID_PACKAGE, sha256_cert_fingerprints: fingerprints },
  }];
}
