import assert from "node:assert/strict";
import test from "node:test";
import { buildAssetLinks, parseCertFingerprints, resolveInAppPath } from "../src/lib/deepLinks/irControleLinks";

const FP = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, "0").toUpperCase()).join(":");

test("aceita só links HTTPS do host oficial e dos caminhos do app", () => {
  assert.equal(resolveInAppPath("https://controle.altnix.com.br/sistema/financeiro/contas-a-receber/abc"), "/sistema/financeiro/contas-a-receber/abc");
  assert.equal(resolveInAppPath("https://controle.altnix.com.br/sistema/publicidade/solicitacoes?tab=open"), "/sistema/publicidade/solicitacoes?tab=open");
  assert.equal(resolveInAppPath("https://controle.altnix.com.br/agenda?date=2026-12-01"), "/agenda?date=2026-12-01");
});

test("rejeita outro host, esquema, porta, credenciais, caminhos fora da lista e open redirect", () => {
  for (const bad of [
    "http://controle.altnix.com.br/sistema/x", "https://evil.example/sistema/x", "https://controle.altnix.com.br.evil.example/sistema/x",
    "https://controle.altnix.com.br:8443/sistema/x", "https://user:pw@controle.altnix.com.br/sistema/x",
    "https://controle.altnix.com.br/login", "https://controle.altnix.com.br/api/cron/push", "https://controle.altnix.com.br/agendaX",
    "https://controle.altnix.com.br//evil.example/sistema/", "https://controle.altnix.com.br/sistema/../api/x", "javascript:alert(1)", "jornalir://sistema/x", "", null, 42,
  ]) assert.equal(resolveInAppPath(bad), null, String(bad));
});

test("assetlinks só existe com impressão SHA-256 válida (nunca fictícia)", () => {
  assert.equal(buildAssetLinks(undefined), null);
  assert.equal(buildAssetLinks(""), null);
  assert.equal(buildAssetLinks("AA:BB"), null);
  assert.deepEqual(parseCertFingerprints(FP.toLowerCase() + ", lixo"), [FP]);
  const doc = buildAssetLinks(FP)!;
  assert.equal((doc[0].target as { package_name: string }).package_name, "com.jornalir.controle");
  assert.deepEqual((doc[0].target as { sha256_cert_fingerprints: string[] }).sha256_cert_fingerprints, [FP]);
});
