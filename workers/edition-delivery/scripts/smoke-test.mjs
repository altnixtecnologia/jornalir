// Smoke test do Worker publicado. Poucas requisições (≈6 no modo fechado, ≈10 no aberto), sem rajada,
// sem carga e sem baixar PDF inteiro (Range de 512 KiB). Nunca imprime segredos.
//
// Uso:
//   node scripts/smoke-test.mjs --url https://jornalir-edition-delivery.<sub>.workers.dev --modo fechado
//   node scripts/smoke-test.mjs --url ... --modo aberto [--edicao-liberada <uuid>] [--edicao-retirada <uuid>]
//        --supabase-url https://iqnzrpdccecgalqboeyf.supabase.co --anon-key <publishable>   (só p/ descobrir uma edição liberada)
// "fechado": DELIVERY_ENABLED=false (estado após a publicação). "aberto": janela de homologação com DELIVERY_ENABLED=true.
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? [...acc, [v.slice(2), a[i + 1]]] : acc), []));
const base = String(args.url ?? "").replace(/\/$/, "");
const modo = args.modo ?? "fechado";
const ORIGEM_OK = args.origem ?? "https://jornalir-one.vercel.app";
const ORIGEM_ESTRANHA = "https://origem-nao-autorizada.example";
const RANGE = 512 * 1024;
if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/i.test(base)) { console.error("--url deve ser https://<worker>.<subdominio>.workers.dev"); process.exit(2); }

const resultados = [];
let requisicoes = 0;
let bytesRecebidos = 0;
async function chamar(path, { method = "GET", headers = {}, origem = null, lerCorpo = false } = {}) {
  requisicoes++;
  const h = { ...headers };
  if (origem) h.Origin = origem;
  const r = await fetch(base + path, { method, headers: h, redirect: "manual" });
  let corpo = null;
  if (lerCorpo) { const buf = new Uint8Array(await r.arrayBuffer()); bytesRecebidos += buf.length; corpo = buf; }
  else await r.body?.cancel();
  return { status: r.status, h: r.headers, corpo };
}
function checar(nome, ok, detalhe = "") { resultados.push({ nome, ok: Boolean(ok), detalhe }); console.log(`${ok ? "OK   " : "FALHA"} ${nome}${detalhe ? " — " + detalhe : ""}`); }

async function comuns() {
  const health = await chamar("/health", { lerCorpo: true });
  const j = health.status === 200 ? JSON.parse(new TextDecoder().decode(health.corpo)) : {};
  checar("/health responde 200", health.status === 200, `HTTP ${health.status}`);
  checar("rate limiter ativo (binding presente)", j.rateLimiter === true);
  checar("entrega administrativa desligada", j.adminDelivery === false);
  const idFalso = "00000000-0000-4000-8000-000000000000";
  const estranha = await chamar("/editions/" + idFalso + "/cover", { method: "OPTIONS", origem: ORIGEM_ESTRANHA });
  checar("OPTIONS de origem não autorizada → 403", estranha.status === 403, `HTTP ${estranha.status}`);
  const ok = await chamar("/editions/" + idFalso + "/cover", { method: "OPTIONS", origem: ORIGEM_OK });
  checar("OPTIONS de origem autorizada → 204 com eco exato da origem", ok.status === 204 && ok.h.get("access-control-allow-origin") === ORIGEM_OK, `HTTP ${ok.status}`);
  checar("sem Access-Control-Allow-Origin curinga", ok.h.get("access-control-allow-origin") !== "*");
  const naoUuid = await chamar("/editions/abc/pdf", { origem: ORIGEM_OK });
  checar("identificador inválido → 404", naoUuid.status === 404, `HTTP ${naoUuid.status}`);
  return { j, idFalso };
}

async function descobrirEdicao() {
  if (args["edicao-liberada"]) return args["edicao-liberada"];
  if (!args["supabase-url"] || !args["anon-key"]) return null;
  const agora = new Date().toISOString();
  const u = `${args["supabase-url"].replace(/\/$/, "")}/rest/v1/newspaper_editions?select=id&active=eq.true&archive_provider=eq.r2&available_at=lte.${encodeURIComponent(agora)}&order=available_at.desc&limit=1`;
  requisicoes++;
  const r = await fetch(u, { headers: { apikey: args["anon-key"], Authorization: `Bearer ${args["anon-key"]}`, Accept: "application/json" } });
  const rows = r.ok ? await r.json() : [];
  return rows[0]?.id ?? null;
}

const { j, idFalso } = await comuns();
if (modo === "fechado") {
  checar("entrega pública DESLIGADA (health)", j.publicDelivery === false);
  const r = await chamar(`/editions/${idFalso}/cover`, { origem: ORIGEM_OK });
  checar("GET público com entrega desligada → 503 (falha fechada)", r.status === 503, `HTTP ${r.status}`);
} else if (modo === "aberto") {
  checar("entrega pública LIGADA para a homologação (health)", j.publicDelivery === true);
  const id = await descobrirEdicao();
  if (!id) checar("edição liberada informada/descoberta", false, "use --edicao-liberada ou --supabase-url + --anon-key");
  else {
    const capa = await chamar(`/editions/${id}/cover`, { origem: ORIGEM_OK, headers: { Range: `bytes=0-${RANGE - 1}` }, lerCorpo: true });
    checar("capa: 200/206 e imagem", [200, 206].includes(capa.status) && /^image\//.test(capa.h.get("content-type") ?? ""), `HTTP ${capa.status}, ${capa.corpo?.length ?? 0} B`);
    const pdf = await chamar(`/editions/${id}/pdf`, { origem: ORIGEM_OK, headers: { Range: `bytes=0-${RANGE - 1}` }, lerCorpo: true });
    const cr = pdf.h.get("content-range") ?? "";
    checar("PDF: 206 com Content-Range e bloco ≤ 512 KiB", pdf.status === 206 && /^bytes 0-\d+\/\d+$/.test(cr) && (pdf.corpo?.length ?? 0) <= RANGE, `HTTP ${pdf.status}, ${pdf.corpo?.length ?? 0} B, ${cr}`);
    checar("PDF: magic %PDF no primeiro bloco", new TextDecoder().decode(pdf.corpo?.slice(0, 5) ?? new Uint8Array()) === "%PDF-");
    checar("CORS: eco exato da origem no GET", pdf.h.get("access-control-allow-origin") === ORIGEM_OK);
    const etag = pdf.h.get("etag");
    checar("PDF: ETag presente", Boolean(etag));
    const head = await chamar(`/editions/${id}/pdf`, { method: "HEAD", origem: ORIGEM_OK });
    checar("HEAD → 200 com Content-Length", head.status === 200 && Number(head.h.get("content-length")) > 0, `HTTP ${head.status}`);
    if (etag) { const c = await chamar(`/editions/${id}/pdf`, { origem: ORIGEM_OK, headers: { "If-None-Match": etag } }); checar("If-None-Match → 304", c.status === 304, `HTTP ${c.status}`); }
    const multi = await chamar(`/editions/${id}/pdf`, { origem: ORIGEM_OK, headers: { Range: "bytes=0-1,5-6" } });
    checar("Range múltiplo rejeitado (416)", multi.status === 416, `HTTP ${multi.status}`);
  }
  const nao = await chamar(`/editions/${idFalso}/pdf`, { origem: ORIGEM_OK });
  checar("edição inexistente → 404", nao.status === 404, `HTTP ${nao.status}`);
  if (args["edicao-retirada"]) {
    const ret = await chamar(`/editions/${args["edicao-retirada"]}/pdf`, { origem: ORIGEM_OK, headers: { Range: "bytes=0-1023" } });
    checar("edição retirada/agendada não entrega bytes (404)", ret.status === 404, `HTTP ${ret.status}`);
  } else console.log("AVISO edição retirada não informada (--edicao-retirada <uuid>): retirada NÃO verificada.");
} else { console.error("--modo deve ser fechado ou aberto"); process.exit(2); }

const falhas = resultados.filter((r) => !r.ok).length;
console.log(`\nModo ${modo}: ${resultados.length - falhas}/${resultados.length} verificações OK; ${requisicoes} requisições ao Worker/Supabase; ${bytesRecebidos} B de corpo recebidos.`);
process.exit(falhas ? 1 : 0);
