// v2 (Fase de correção do cache): a v1 fazia cache-first para TODO GET,
// inclusive navegação/HTML/RSC — uma matéria publicada/destacada no painel
// podia nunca aparecer num F5 normal, porque a navegação respondia direto
// do cache antigo sem nem tentar a rede. Mudar o nome do cache aqui é o
// que faz o `activate` abaixo apagar o cache velho ("informativo-regional-v1")
// de quem já tinha o SW anterior instalado — sem isso, o cache antigo nunca
// seria limpo (o nome nunca mudava entre deploys).
// v3 (Módulo 1 — cache inteligente, 03/12/2026): mesma política da v2 (rede primeiro para navegação/dados; cache só
// para arquivos estáticos), com LIMITE de armazenamento e remoção dos arquivos mais antigos — antes, cada publicação
// do portal acrescentava arquivos /_next/static novos e os antigos ficavam guardados para sempre. Trocar a versão
// apaga, no activate, todo o cache das versões anteriores.
const CACHE_VERSION = "v3";
const CACHE_NAME = `informativo-regional-${CACHE_VERSION}`;
const MAX_STATIC_ENTRIES = 160;
// Ajuste após a revisão: além da quantidade, limite de VOLUME e de VALIDADE.
const MAX_STATIC_BYTES = 25 * 1024 * 1024; // teto do Cache Storage deste SW (~25 MB)
const MAX_ENTRY_BYTES = 2 * 1024 * 1024; // arquivo maior que 2 MB não é guardado (fica com o cache HTTP)
const MAX_ENTRY_AGE_MS = 30 * 24 * 60 * 60 * 1000; // entrada com mais de 30 dias é descartada
const UNKNOWN_SIZE_ESTIMATE = 256 * 1024; // resposta sem Content-Length conta como 256 KB
const OFFLINE_URL = "/offline.html";

// Só o essencial para o fallback offline — nunca uma página de conteúdo
// editorial (home/listagem/matéria), que é exatamente o que congelava.
const PRECACHE_ASSETS = [OFFLINE_URL];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Assets com hash no caminho (/_next/static/...) são imutáveis por
// definição do Next — uma mudança de conteúdo sempre gera um caminho novo,
// então cache-first aqui nunca serve algo desatualizado.
function isImmutableBuildAsset(url) {
  return url.pathname.startsWith("/_next/static/");
}

// Ícones/logo/manifest: pasta /public, sem relação com conteúdo editorial, mas SEM hash no nome (podem ser
// trocados na mesma URL) — por isso usam stale-while-revalidate, não cache primeiro permanente.
function isKnownStaticAsset(url) {
  if (url.pathname === "/manifest.webmanifest" || url.pathname === "/favicon.ico") return true;
  if (url.pathname.startsWith("/icons/") || url.pathname.startsWith("/brand/")) return true;
  return false;
}

// Limite de armazenamento (a ordem de keys() é a de inserção): descarta entradas vencidas (> 30 dias, pela data da
// resposta) e, depois, as mais antigas até caber em 160 entradas E 25 MB. Nunca remove a página offline.
function entrySize(response) {
  const length = Number(response.headers.get("content-length"));
  return Number.isFinite(length) && length > 0 ? length : UNKNOWN_SIZE_ESTIMATE;
}
function entryExpired(response, now) {
  const date = Date.parse(response.headers.get("date") || "");
  return Number.isFinite(date) && now - date > MAX_ENTRY_AGE_MS;
}
async function trimCache(cache) {
  const now = Date.now();
  const entries = [];
  for (const request of await cache.keys()) {
    if (new URL(request.url).pathname === OFFLINE_URL) continue;
    const response = await cache.match(request);
    if (!response || entryExpired(response, now)) { await cache.delete(request); continue; }
    entries.push({ request, size: entrySize(response) });
  }
  let bytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  let count = entries.length;
  for (const entry of entries) {
    if (count <= MAX_STATIC_ENTRIES && bytes <= MAX_STATIC_BYTES) break;
    await cache.delete(entry.request);
    count -= 1;
    bytes -= entry.size;
  }
}

function cacheable(response) {
  // Só respostas completas do próprio portal (nunca parciais, redirecionadas, opacas ou grandes demais).
  return response.ok && response.status === 200 && response.type === "basic" && entrySize(response) <= MAX_ENTRY_BYTES
    && !/no-store|private/i.test(response.headers.get("cache-control") || "");
}

function store(request, response) {
  if (!cacheable(response)) return;
  const cloned = response.clone();
  caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned).then(() => trimCache(cache))).catch(() => {});
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navegação de página (HTML) e qualquer payload de dados do Next
  // (RSC, _next/data) são conteúdo editorial em potencial — sempre rede
  // primeiro. Nunca armazenados; o cache só entra como fallback se a rede
  // falhar de verdade (offline), nunca como resposta normal com internet.
  const isNavigation = request.mode === "navigate";
  const isNextDataOrRsc = url.pathname.startsWith("/_next/data/") || url.searchParams.has("_rsc");
  if (isNavigation || isNextDataOrRsc) {
    event.respondWith(
      fetch(request).catch(() => (isNavigation ? caches.match(OFFLINE_URL) : Response.error())),
    );
    return;
  }

  // Arquivos do build com hash no caminho: imutáveis; cache primeiro.
  if (isImmutableBuildAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((response) => { store(request, response); return response; })),
    );
    return;
  }

  // Ícones, logo, manifest e favicon: URL fixa que PODE mudar de conteúdo. Mostra a cópia guardada na hora e confere
  // a versão nova em segundo plano (stale-while-revalidate): um arquivo trocado na mesma URL aparece na visita seguinte,
  // sem depender de uma nova versão do SW. A conferência usa o cache HTTP (max-age=86400), sem custo extra na maioria.
  if (isKnownStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request).then((response) => { store(request, response); return response; });
        if (!cached) return network;
        event.waitUntil(network.catch(() => {}));
        return cached;
      }),
    );
    return;
  }

  // Qualquer outro GET (imagens de capa/R2, APIs, dados editoriais em
  // geral): segue direto para a rede, sem interceptar — nunca cacheado pelo SW.
  // O reaproveitamento desses recursos fica com o cache HTTP do navegador
  // (imagens do R2 com nome único e cabeçalho imutável; /api/public/navegacao
  // com validade curta), sem duplicar o armazenamento no Cache Storage.
});


// Notificações futuras do jornal (envio permanece desabilitado até configurar
// assinatura voluntária e emissor Web Push). Não interferem no cache editorial.
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let payload;
  try { payload = event.data.json(); } catch { return; }
  if (!payload || typeof payload !== "object") return;
  const title = typeof payload.title === "string" ? payload.title.slice(0, 150) : "Jornal IR";
  const body = typeof payload.body === "string" ? payload.body.slice(0, 350) : "";
  const href = typeof payload.href === "string" ? payload.href : "/";
  const target = new URL(href, self.location.origin);
  if (target.origin !== self.location.origin) return;
  const urgent = payload.kind === "urgent";
  const tag = typeof payload.tag === "string" ? payload.tag.slice(0, 100) : (urgent ? "jornal-ir-urgente" : undefined);
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: "/icons/icon-ir-192.png",
    badge: "/icons/icon-ir-192.png",
    tag,
    renotify: urgent,
    data: { href: target.pathname + target.search },
    // Android/Web permitem vibração em algumas versões.
    // O modo silencioso e ajustes do usuário podem impedir o alerta.
    vibrate: urgent ? [250, 100, 250, 100, 350] : [120],
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data?.href || "/";
  const target = new URL(href, self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
    const found = clients.find((client) => client.url.startsWith(self.location.origin) && "focus" in client);
    if (found) {
      await found.focus();
      if ("navigate" in found) return found.navigate(target.href);
    }
    return self.clients.openWindow(target.href);
  }));
});
