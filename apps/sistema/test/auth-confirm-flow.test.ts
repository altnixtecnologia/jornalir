import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseAuthConfirmType,
  isValidAuthTokenHash,
  authConfirmSuccessDestination,
  authConfirmErrorDestination,
  INVALID_LINK_DESTINATION,
  decideAuthConfirmPost,
  isValidAuthConfirmNonce,
} from "../src/lib/auth/authConfirmFlow";

test("só invite e recovery são tipos válidos; qualquer outro valor é rejeitado", () => {
  assert.equal(parseAuthConfirmType("invite"), "invite");
  assert.equal(parseAuthConfirmType("recovery"), "recovery");
  for (const invalid of ["signup", "magiclink", "email_change", "email", "", null,
    "invite ", "INVITE", "../definir-senha", "https://evil.invalid"]) {
    assert.equal(parseAuthConfirmType(invalid), null, `"${invalid}" não deveria ser aceito`);
  }
});

test("convite confirmado leva a /definir-senha sem recovery=1", () => {
  assert.equal(authConfirmSuccessDestination("invite"), "/definir-senha");
});

test("recuperação confirmada leva a /definir-senha?recovery=1", () => {
  assert.equal(authConfirmSuccessDestination("recovery"), "/definir-senha?recovery=1");
});

test("link de convite expirado/usado volta para /definir-senha com aviso, preservando o tipo", () => {
  assert.equal(authConfirmErrorDestination("invite"), "/definir-senha?erro=link-expirado");
});

test("link de recuperação expirado/usado preserva recovery=1 e o aviso", () => {
  assert.equal(authConfirmErrorDestination("recovery"), "/definir-senha?recovery=1&erro=link-expirado");
});

test("nenhum destino desta rota aponta para fora do próprio domínio (sem open redirect)", () => {
  const destinations = [
    INVALID_LINK_DESTINATION,
    authConfirmSuccessDestination("invite"),
    authConfirmSuccessDestination("recovery"),
    authConfirmErrorDestination("invite"),
    authConfirmErrorDestination("recovery"),
  ];
  for (const destination of destinations) {
    assert.ok(destination.startsWith("/"), `${destination} precisa ser um caminho relativo interno`);
    assert.ok(!destination.startsWith("//"), `${destination} não pode ser um redirecionamento disfarçado de protocolo-relativo`);
  }
});

test("tokens devem possuir formato seguro e comprimento limitado", () => {
  assert.ok(isValidAuthTokenHash("a".repeat(64)));
  assert.ok(isValidAuthTokenHash("aB7.-_~".repeat(10)));
  for (const invalid of [null, "", "abc", "<script>alert(1)</script>",
    "a".repeat(1025), "a".repeat(31), "a b c".repeat(12),
    "https://example.com/alguma-coisa"]) {
    assert.equal(isValidAuthTokenHash(invalid), false);
  }
});

// 02/12/2026 — recuperação em produção voltava ao login: sob no-referrer o POST legítimo chega com Origin "null".
const OWN = "https://controle.altnix.com.br";
const N = "a".repeat(43);
const base = { origin: "null", secFetchSite: "same-origin", ownOrigin: OWN, cookieNonce: N, formNonce: N };

test("POST legítimo sob no-referrer (Origin null + same-origin + token do cookie) chama verifyOtp", () => {
  assert.equal(decideAuthConfirmPost(base), "verify");
  assert.equal(decideAuthConfirmPost({ ...base, origin: OWN }), "verify");
  assert.equal(decideAuthConfirmPost({ ...base, origin: null, secFetchSite: null }), "verify", "navegador antigo sem cabeçalhos: o token decide");
});

test("origem de outro site é sempre recusada, mesmo com token", () => {
  assert.equal(decideAuthConfirmPost({ ...base, origin: "https://evil.invalid" }), "reject");
  assert.equal(decideAuthConfirmPost({ ...base, origin: "https://controle.altnix.com.br.evil.invalid" }), "reject");
  for (const site of ["cross-site", "same-site", "none"]) assert.equal(decideAuthConfirmPost({ ...base, secFetchSite: site }), "reject", site);
});

test("sem o cookie, ou token diferente/malformado, nunca chama verifyOtp (pede nova confirmação)", () => {
  assert.equal(decideAuthConfirmPost({ ...base, cookieNonce: undefined }), "reconfirm");
  assert.equal(decideAuthConfirmPost({ ...base, formNonce: "b".repeat(43) }), "reconfirm");
  assert.equal(decideAuthConfirmPost({ ...base, cookieNonce: "x", formNonce: "x" }), "reconfirm");
  assert.equal(isValidAuthConfirmNonce("a".repeat(42)), false);
  assert.equal(isValidAuthConfirmNonce("a".repeat(43)), true);
});

test("rota: no-referrer mantido, cookie HttpOnly/SameSite=Strict restrito a /auth/confirm, token nunca em URL", () => {
  const route = readFileSync(new URL("../src/app/auth/confirm/route.ts", import.meta.url), "utf8");
  assert.match(route, /"Referrer-Policy": "no-referrer"/);
  assert.match(route, /<meta name="referrer" content="no-referrer">/);
  assert.match(route, /httpOnly: true,\s+sameSite: "strict" as const,/);
  assert.match(route, /path: "\/auth\/confirm",/);
  assert.match(route, /name="confirm_nonce"/);
  assert.match(route, /if \(decision === "reject"\) return/);
  assert.match(route, /expires: new Date\(0\)/);
  assert.doesNotMatch(route, /if \(origin && origin !== request\.nextUrl\.origin\)/, "regra antiga que recusava Origin null");
});
