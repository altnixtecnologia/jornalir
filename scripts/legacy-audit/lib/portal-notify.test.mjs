import test from "node:test";
import assert from "node:assert/strict";
import { portalNotifyConfigFromEnv, notifyPortalOnce } from "./portal-notify.mjs";

const SECRET = "x".repeat(32);

test("sem configuração, http público ou segredo curto: desligado", () => {
  assert.equal(portalNotifyConfigFromEnv({}), null);
  assert.equal(portalNotifyConfigFromEnv({ PORTAL_REVALIDATE_URL: "http://portal.example/api/revalidar", PORTAL_REVALIDATE_SECRET: SECRET }), null);
  assert.equal(portalNotifyConfigFromEnv({ PORTAL_REVALIDATE_URL: "https://portal.example/api/revalidar", PORTAL_REVALIDATE_SECRET: "curto" }), null);
  assert.ok(portalNotifyConfigFromEnv({ PORTAL_REVALIDATE_URL: "https://portal.example/api/revalidar", PORTAL_REVALIDATE_SECRET: SECRET }));
});

test("uma única chamada com eventos deduplicados e Bearer", async () => {
  const calls = [];
  const fake = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; };
  const r = await notifyPortalOnce(["article", "media", "article"], { url: "https://p/api/revalidar", secret: SECRET }, fake);
  assert.deepEqual(r, { sent: true, status: 200 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.body, JSON.stringify({ events: ["article", "media"] }));
  assert.equal(calls[0].init.headers.authorization, `Bearer ${SECRET}`);
});

test("falha de rede nunca lança", async () => {
  const r = await notifyPortalOnce(["article"], { url: "https://p/api/revalidar", secret: SECRET }, async () => { throw Object.assign(new Error("x"), { name: "TimeoutError" }); });
  assert.deepEqual(r, { sent: false, reason: "TimeoutError" });
});
