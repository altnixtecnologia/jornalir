// Links públicos inválidos (06/12/2026): mensagem pública própria, sem levar à tela de login da equipe.
// Conferido também no navegador (Chrome headless, 390×844) com o servidor local e variáveis fictícias.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const PUBLIC = ["verificar-contrato", "pre-cadastro", "assinar-contrato", "assinar-contrato-comercial", "complementar-cadastro", "pagamento", "recibo"];

test("toda rota pública por link tem 404 próprio, sem sessão nem redirecionamento", () => {
  for (const route of PUBLIC) {
    const file = new URL(`../src/app/${route}/not-found.tsx`, import.meta.url);
    assert.ok(existsSync(file), route);
    const source = readFileSync(file, "utf8");
    assert.match(source, /PublicLinkUnavailable/, route);
    assert.doesNotMatch(source, /redirect|supabase|getUser|\/login/i, route);
    assert.match(source, /index: false/, route);
  }
  const component = read("../src/features/publico/PublicLinkUnavailable.tsx");
  assert.doesNotMatch(component, /redirect|supabase|href=/i, "sem consulta nem link para o painel");
});

test("o 404 do painel continua levando ao login quando a sessão expirou", () => {
  assert.match(read("../src/app/not-found.tsx"), /redirect\("\/login\?erro=sessao"\)/);
});
