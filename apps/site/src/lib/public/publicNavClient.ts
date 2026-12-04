"use client";

import type { PublicSection } from "./types";

/**
 * Navegação pública no DISPOSITIVO (Módulo 1): editorias do menu e chave do "Assine", lidas de /api/public/navegacao
 * (resposta pública em cache no CDN) e guardadas:
 *   - na memória da aba (todas as montagens do cabeçalho reaproveitam, sem nova requisição);
 *   - no localStorage (poucos bytes; visitas seguintes mostram o menu na hora), com versão e validade.
 * Revalida em segundo plano quando a cópia passa da validade, no máximo uma vez por minuto (foco/visibilidade da aba
 * não disparam nada antes disso). Sem armazenamento disponível (modo privado, cota), funciona só com a memória.
 */
export interface PublicNav { sections: PublicSection[]; assineEnabled: boolean }
interface Stored extends PublicNav { v: number; at: number }

const STORAGE_KEY = "ir:public-nav";
const VERSION = 1;
/** Validade no dispositivo: depois disso, mostra a cópia e busca a nova em segundo plano. */
export const NAV_FRESH_MS = 10 * 60_000;
/** Cópia muito antiga (mais de 7 dias) é descartada. */
const NAV_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/** Intervalo mínimo entre verificações (foco/visibilidade/remontagens). */
export const NAV_MIN_RECHECK_MS = 60_000;

let memory: Stored | null = null;
let inflight: Promise<PublicNav> | null = null;
let lastAttempt = 0;

function valid(value: unknown): value is Stored {
  const v = value as Stored;
  return Boolean(v) && v.v === VERSION && typeof v.at === "number" && Array.isArray(v.sections) && typeof v.assineEnabled === "boolean"
    && v.sections.every((s) => s && typeof s.id === "string" && typeof s.slug === "string" && typeof s.name === "string");
}

function readStorage(): Stored | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (valid(parsed) && Date.now() - parsed.at < NAV_MAX_AGE_MS) return parsed;
  } catch { /* armazenamento indisponível */ }
  return null;
}

function writeStorage(value: Stored): void {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* cota/privado: segue só com a memória */ }
}

/** Cópia local disponível agora (memória ou dispositivo), sem rede. */
export function readCachedPublicNav(): PublicNav | null {
  if (!memory && typeof window !== "undefined") memory = readStorage();
  return memory ? { sections: memory.sections, assineEnabled: memory.assineEnabled } : null;
}

/**
 * Devolve a navegação: a cópia local se ainda estiver na validade; senão busca (uma requisição por vez para a aba toda).
 * `revalidate`: confere em segundo plano se a cópia passou da validade, respeitando o intervalo mínimo.
 */
export function loadPublicNav(): Promise<PublicNav> {
  const cached = readCachedPublicNav();
  const now = Date.now();
  if (cached && memory && now - memory.at < NAV_FRESH_MS) return Promise.resolve(cached);
  if (cached && now - lastAttempt < NAV_MIN_RECHECK_MS) return Promise.resolve(cached);
  if (inflight) return inflight;
  lastAttempt = now;
  inflight = fetch("/api/public/navegacao", { credentials: "omit" })
    .then(async (response) => {
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.json() as { sections?: PublicSection[]; assineEnabled?: boolean };
      const value: Stored = { v: VERSION, at: Date.now(), sections: Array.isArray(body.sections) ? body.sections : [], assineEnabled: body.assineEnabled === true };
      if (!valid(value)) throw new Error("resposta inválida");
      memory = value;
      writeStorage(value);
      return { sections: value.sections, assineEnabled: value.assineEnabled };
    })
    .catch((error) => {
      if (cached) return cached; // falha de rede: mantém a cópia anterior
      throw error;
    })
    .finally(() => { inflight = null; });
  return inflight;
}

/** Somente testes. */
export function __resetPublicNavForTests(): void { memory = null; inflight = null; lastAttempt = 0; }
