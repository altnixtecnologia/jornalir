import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const route = read("../src/app/api/integrations/altnix/platform-clients/route.ts");
const informativoRoute = read("../src/app/api/integrations/altnix/clients/route.ts");
const action = read("../src/app/sistema/clientes/digital-export-actions.ts");
const control = read("../src/features/clientes/DigitalExportControl.tsx");
const migration = read("../../../supabase/migrations/20261201130000_client_platform_availability.sql");

test("rota do Platform filtra no servidor pela autorização do Platform, com segredo e flag próprios", () => {
  assert.match(route, /client_platform_export_permissions!inner\(enabled\)/);
  assert.match(route, /\.eq\("client_platform_export_permissions\.enabled", true\)\.eq\("status", "active"\)/);
  assert.match(route, /ALTNIX_PLATFORM_CLIENT_SYNC_SECRET/);
  assert.match(route, /ALTNIX_PLATFORM_CLIENT_SYNC_ENABLED/);
  assert.match(route, /process\.env\.VERCEL_ENV !== "production"/);
  assert.doesNotMatch(route, /client_digital_export_permissions/);
  assert.doesNotMatch(route, /ALTNIX_CLIENT_SYNC_SECRET/);
  assert.match(route, /selection: "altnix_platform"/);
});

test("rota do Platform é somente leitura e sem busca livre", () => {
  assert.match(route, /export async function GET/);
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/);
  assert.doesNotMatch(route, /\.(insert|upsert|delete)\(|\.from\("[^"]+"\)\s*\.update\(/);
  assert.match(route, /params\.has\("q"\)/);
});

test("rota do Informativo continua isolada do Platform", () => {
  assert.match(informativoRoute, /client_digital_export_permissions/);
  assert.doesNotMatch(informativoRoute, /client_platform_export_permissions|ALTNIX_PLATFORM/);
});

test("tela e ação: seleção independente por sistema usando RPC próprio do Platform", () => {
  assert.match(action, /set_client_platform_export_permission/);
  assert.match(action, /set_client_digital_export_permission/);
  assert.match(action, /system !== "altnix_informativo" && system !== "altnix_platform"/);
  assert.match(control, /Altnix Platform/);
  assert.match(control, /Altnix Informativo/);
});

test("migration não cria contrato/cobrança/licença/usuário e não apaga nada", () => {
  assert.doesNotMatch(migration, /\b(delete from|truncate|drop table)\b/i);
  assert.doesNotMatch(migration, /insert into public\.(commercial_|receivables|institutional_|profiles|staff_)/i);
  assert.match(migration, /on delete restrict/);
});
