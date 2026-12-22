// Homologação local (22/12/2026): cadastro definitivo aprovado a partir do pré-cadastro -> repositório real do Supabase (cliente
// simulado) -> snapshot do tomador -> validação do rascunho -> DPS. Sem rede, sem emissão. Dados sintéticos.
// Uso: npx tsx --conditions=react-server tests/precadastro/e2e-fiscal-nfse.mts <clients.json>
// (clients.json = linhas de public.clients do banco descartável, após rodar p-04-dados-fiscais.sql, com client_roles = []).
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { buildTomadorSnapshotFromClient, clientDisplayName, type DpsBuildInput } from "../../packages/types/src/index";
import { createClientRepositorySupabase } from "../../apps/sistema/src/providers/supabase/clientRepository.supabase";
import { buildDpsXml } from "../../packages/core/src/nfse/dps-builder";
import { validateNfseDraft } from "../../packages/core/src/nfse/draft-service";

const rows = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as Array<Record<string, unknown>>;
const stub = { from: () => ({ select: () => ({ eq: (_: string, id: string) => ({ maybeSingle: async () => ({ data: rows.find((r) => r.id === id) ?? null, error: null }) }) }) }) };
const repo = createClientRepositorySupabase(stub as never);
let checked = 0;
for (const row of rows) {
  const client = await repo.getById(String(row.id));
  assert.ok(client);
  const tomador = buildTomadorSnapshotFromClient(client, clientDisplayName(client));
  assert.equal(tomador.email, client.fiscalEmail || client.email);
  assert.equal(tomador.municipalRegistration, client.municipalRegistration);
  assert.equal(tomador.stateRegistration, client.stateRegistration);
  assert.equal("icmsStatus" in tomador, false);
  const validation = validateNfseDraft({
    clientId: client.id, tomadorKind: tomador.kind, tomadorName: tomador.name, tomadorCpf: tomador.cpf, tomadorCnpj: tomador.cnpj,
    tomadorCity: "Cidade Teste", tomadorState: "SC", tomadorIbgeCode: tomador.ibgeCode ?? "", tomadorMunicipalRegistration: tomador.municipalRegistration,
    tomadorEmail: tomador.email, serviceProfileId: "p", cTribNac: "140619", competencyDate: "2026-12-01", serviceValue: 100, serviceDescription: "Veiculação", issuerConfigured: true,
  });
  assert.equal(validation.readyForFutureTransmission, true, `rascunho de ${client.reference} pronto: ${validation.missingFields.join(", ")}`);
  const input: DpsBuildInput = {
    issuer: { companyName: "INFORMATIVO REGIONAL LTDA", cnpj: "23970969000190", municipalRegistration: "1000546", ibgeCode: "4216404", municipality: "São João do Sul", state: "SC", simplesNacionalOption: "me_epp", specialTaxRegimeCode: "none" },
    tomador: { ...tomador, city: "Cidade Teste", state: "SC" }, fiscal: { cTribNac: "140619" }, competencyDate: "2026-12-01", serviceValue: 100, serviceDescription: "Veiculação", environment: "homologation", dpsSeries: "1", dpsNumber: 1,
  };
  const xml = buildDpsXml(input);
  const toma = xml.slice(xml.indexOf("<toma>"), xml.indexOf("</toma>"));
  const expectEmail = client.fiscalEmail || client.email;
  assert.ok(toma.includes(`<email>${expectEmail}</email>`), `e-mail da DPS de ${client.reference}`);
  if (client.municipalRegistration) assert.ok(toma.includes(`<IM>${client.municipalRegistration.replace(/[^0-9A-Za-z]/g, "").toUpperCase()}</IM>`));
  else assert.ok(!toma.includes("<IM>"));
  if (client.stateRegistration) assert.ok(!xml.includes(client.stateRegistration), "IE fora da DPS");
  checked += 1;
  console.log(`ok ${client.kind} ${client.reference}: ICMS=${client.icmsStatus ?? "-"} IE=${client.stateRegistration ?? "-"} IM=${client.municipalRegistration ?? "-"} e-mail DPS=${expectEmail}`);
}
console.log(`e2e fiscal -> NFS-e: ${checked} cadastros aprovados geraram rascunho válido e DPS coerente`);
