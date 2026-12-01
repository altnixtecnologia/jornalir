import { isIP } from "node:net";

/**
 * IP de origem da requisição, SOMENTE de fonte confiável do servidor (03/12/2026).
 *
 * Cabeçalhos como "X-Forwarded-For" podem ser enviados pelo próprio cliente; por isso não são aceitos diretamente:
 *  - na Vercel (VERCEL definido), usa "x-vercel-forwarded-for" (preenchido pela plataforma) ou "x-real-ip";
 *  - atrás de outro proxy confiável, o cabeçalho deve ser configurado explicitamente em SIGNATURE_TRUSTED_IP_HEADER
 *    (ex.: "cf-connecting-ip" com Cloudflare);
 *  - fora disso (ex.: desenvolvimento local), nenhum IP é considerado confiável e nada é registrado.
 * O valor é validado como endereço IPv4/IPv6; qualquer outra coisa é descartada.
 */
export function trustedRequestIp(headers: Pick<Headers, "get">, env: NodeJS.ProcessEnv = process.env): string | null {
  const first = (name: string): string | null => headers.get(name)?.split(",")[0]?.trim() || null;
  const custom = env.SIGNATURE_TRUSTED_IP_HEADER?.trim().toLowerCase();
  let ip: string | null = null;
  if (custom) ip = first(custom);
  else if (env.VERCEL) ip = first("x-vercel-forwarded-for") ?? first("x-real-ip");
  return ip && isIP(ip) ? ip : null;
}

/**
 * Impressão do IP no carimbo do documento assinado: desligada até a aprovação jurídica e de privacidade da cláusula
 * de assinatura eletrônica (SIGNATURE_STAMP_IP_ENABLED=true). O registro na auditoria (hash) segue como antes.
 */
export function stampIpEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SIGNATURE_STAMP_IP_ENABLED === "true";
}
