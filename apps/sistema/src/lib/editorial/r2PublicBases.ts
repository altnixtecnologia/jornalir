/**
 * Endereços públicos aceitos para objetos do R2 de mídias (04/12/2026).
 *
 * Preparação para o futuro domínio oficial de mídias (ex.: midias.informativoregional.net) SEM alterar nada hoje:
 * - `R2_PUBLIC_BASE_URL` continua sendo o endereço usado para GRAVAR novas URLs (hoje o r2.dev);
 * - `R2_PUBLIC_BASE_URL_ALIASES` (opcional, separado por vírgula) lista outros endereços do MESMO bucket que devem
 *   continuar reconhecidos — quando o domínio próprio entrar, o r2.dev vai para cá e os links históricos seguem válidos.
 *
 * Comparação estrita por origem (protocolo + host + porta) e prefixo de caminho com "/" final: antes, um simples
 * `startsWith("https://pub-….r2.dev")` também aceitava `https://pub-….r2.dev.outro-dominio.com/...`.
 */
export function r2PublicBases(env: Record<string, string | undefined> = process.env): string[] {
  const raw = [env.R2_PUBLIC_BASE_URL, ...(env.R2_PUBLIC_BASE_URL_ALIASES ?? "").split(",")];
  const bases: string[] = [];
  for (const value of raw) {
    const trimmed = value?.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
      const normalized = parsed.origin + parsed.pathname.replace(/\/+$/, "");
      if (!bases.includes(normalized)) bases.push(normalized);
    } catch {
      // valor inválido na variável: ignorado (nunca amplia o que é aceito)
    }
  }
  return bases;
}

/** true somente se `url` é um objeto sob um dos endereços públicos configurados do bucket de mídias. */
export function isTrustedR2PublicUrl(url: string, bases: string[] = r2PublicBases()): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  for (const base of bases) {
    const b = new URL(base);
    if (parsed.origin !== b.origin) continue;
    const prefix = b.pathname.replace(/\/+$/, "") + "/";
    if (parsed.pathname.startsWith(prefix) && parsed.pathname.length > prefix.length) return true;
  }
  return false;
}
