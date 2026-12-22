import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTomadorSnapshotFromClient, clientDisplayName, type Client, type DpsBuildInput } from "@ir/types";
import { ClientService } from "../src/clientes/client-service";
import type { ClientRepository } from "../src/clientes/client-repository";
import { validateNfseDraft, normalizeTomadorMunicipalRegistration, tomadorIbgeProblem } from "../src/nfse/draft-service";
import { buildDpsXml, NFSE_TOMADOR_IBGE_REQUIRED_BY_LAYOUT } from "../src/nfse/dps-builder";

// Dados fiscais do cadastro (22/12/2026): ICMS/IE/IM/e-mail fiscal -> snapshot do tomador -> DPS. Dados sintéticos.
function repo(): { db: ClientRepository; saved: () => Client | undefined } {
  let received: Client | undefined;
  const db: ClientRepository = {
    list: async () => [],
    getById: async () => null,
    create: async (record) => {
      received = { ...record, id: "c1", reference: "C1", createdAt: "2026-12-22T00:00:00Z", updatedAt: "2026-12-22T00:00:00Z" } as Client;
      return received;
    },
    update: async () => { throw new Error("não deve atualizar"); },
  };
  return { db, saved: () => received };
}

test("ClientService: pessoa física preserva IE, IM e situação do ICMS (nada é descartado por tipo)", async () => {
  const { db, saved } = repo();
  await new ClientService(db).register({
    kind: "individual", status: "active", fullName: "Produtor Rural Teste", cpf: "529.982.247-25", email: "p@example.invalid",
    icmsStatus: "contribuinte", stateRegistration: "255.123.456", municipalRegistration: "12.345", roles: ["cliente"],
  });
  assert.equal(saved()?.icmsStatus, "contribuinte");
  assert.equal(saved()?.stateRegistration, "255.123.456");
  assert.equal(saved()?.municipalRegistration, "12.345");
});

test("ClientService: pendente de conferência é aceito; isento com IE é recusado; não contribuinte pode ter IE", async () => {
  const { db, saved } = repo();
  const service = new ClientService(db);
  await service.register({ kind: "company", status: "active", companyName: "Empresa Teste", cnpj: "11.222.333/0001-81", email: "e@example.invalid", icmsStatus: "pendente_conferencia", roles: ["cliente"] });
  assert.equal(saved()?.icmsStatus, "pendente_conferencia");
  await assert.rejects(
    async () => service.register({ kind: "company", status: "active", companyName: "Empresa Teste", cnpj: "11.222.333/0001-81", email: "e@example.invalid", icmsStatus: "isento", stateRegistration: "123456", roles: ["cliente"] }),
    /inscrição estadual/i,
  );
  await service.register({ kind: "company", status: "active", companyName: "Empresa Teste", cnpj: "11.222.333/0001-81", email: "e@example.invalid", icmsStatus: "nao_contribuinte", stateRegistration: "123456", roles: ["cliente"] });
  assert.equal(saved()?.icmsStatus, "nao_contribuinte");
  assert.equal(saved()?.stateRegistration, "123456");
  await assert.rejects(
    async () => service.register({ kind: "company", status: "active", companyName: "Empresa Teste", cnpj: "11.222.333/0001-81", email: "e@example.invalid", municipalRegistration: "1234567890123456", roles: ["cliente"] }),
    /municipal/i,
  );
});

const base: Client = {
  id: "cliente-sintetico", reference: "S-1", status: "active", roles: [], createdAt: "2026-12-22T00:00:00Z", updatedAt: "2026-12-22T00:00:00Z",
  kind: "company", companyName: "EMPRESA SINTETICA LTDA", cnpj: "11222333000181", email: "contato@example.invalid",
  stateRegistration: "255123456", municipalRegistration: "1000546", icmsStatus: "contribuinte", addressIbgeCode: "4216404",
  address: { zip: "88000000", street: "Rua Teste", number: "1", neighborhood: "Centro", city: "São João do Sul", state: "SC" },
};

test("snapshot do tomador: IE e IM do cadastro; e-mail fiscal tem prioridade; ICMS nunca entra", () => {
  const withFiscal = buildTomadorSnapshotFromClient({ ...base, fiscalEmail: "nfse@example.invalid" }, clientDisplayName(base));
  assert.equal(withFiscal.email, "nfse@example.invalid");
  assert.equal(withFiscal.stateRegistration, "255123456");
  assert.equal(withFiscal.municipalRegistration, "1000546");
  assert.equal(withFiscal.ibgeCode, "4216404");
  assert.equal("icmsStatus" in withFiscal, false);
  const withoutFiscal = buildTomadorSnapshotFromClient(base, clientDisplayName(base));
  assert.equal(withoutFiscal.email, "contato@example.invalid", "sem e-mail fiscal usa o principal");
  const emptyFiscal = buildTomadorSnapshotFromClient({ ...base, fiscalEmail: "" }, clientDisplayName(base));
  assert.equal(emptyFiscal.email, "contato@example.invalid");
});

test("snapshot é independente: alterar o cadastro depois não muda um rascunho/nota já gerado", () => {
  const client: Client = { ...base, fiscalEmail: "antigo@example.invalid" };
  const snapshot = buildTomadorSnapshotFromClient(client, clientDisplayName(client));
  client.fiscalEmail = "novo@example.invalid";
  client.municipalRegistration = "999";
  assert.equal(snapshot.email, "antigo@example.invalid");
  assert.equal(snapshot.municipalRegistration, "1000546");
});

const draftBase = {
  clientId: "c1", tomadorKind: "company" as const, tomadorName: "EMPRESA", tomadorCnpj: "11222333000181", tomadorCity: "São João do Sul", tomadorState: "SC",
  serviceProfileId: "p1", cTribNac: "140619", competencyDate: "2026-12-01", serviceValue: 100, serviceDescription: "Veiculação", issuerConfigured: true,
};

test("IBGE: aviso por padrão; quando o leiaute exigir (requireTomadorIbge) bloqueia ausente, malformado e de outra UF", () => {
  for (const code of ["", "123", "4216404x"]) {
    const draft = validateNfseDraft({ ...draftBase, tomadorIbgeCode: code });
    assert.equal(draft.readyForFutureTransmission, true);
    assert.ok(draft.warnings?.some((w) => /IBGE/.test(w) && /Não bloqueia/.test(w)));
    const tx = validateNfseDraft({ ...draftBase, tomadorIbgeCode: code, requireTomadorIbge: true });
    assert.equal(tx.readyForFutureTransmission, false);
    assert.ok(tx.missingFields.some((m) => /IBGE/.test(m)));
  }
  const wrongUf = validateNfseDraft({ ...draftBase, tomadorState: "SC", tomadorIbgeCode: "3550308", requireTomadorIbge: true });
  assert.equal(wrongUf.readyForFutureTransmission, false);
  assert.ok(wrongUf.missingFields.some((m) => /UF/.test(m)));
  assert.equal(tomadorIbgeProblem("4216404", "SC"), undefined);
  assert.equal(validateNfseDraft({ ...draftBase, tomadorIbgeCode: "4216404", requireTomadorIbge: true }).readyForFutureTransmission, true);
});

test("rascunho: IBGE ausente só avisa; IM acima de 15 e e-mail acima de 80 bloqueiam (limites do XSD)", () => {
  const warn = validateNfseDraft({ ...draftBase, tomadorIbgeCode: "" });
  assert.equal(warn.readyForFutureTransmission, true);
  assert.ok(warn.warnings?.some((w) => /IBGE/.test(w)));
  const ok = validateNfseDraft({ ...draftBase, tomadorIbgeCode: "4216404", tomadorMunicipalRegistration: "1.000.546", tomadorEmail: "a@example.invalid" });
  assert.equal(ok.readyForFutureTransmission, true);
  assert.equal(ok.warnings, undefined);
  const longIm = validateNfseDraft({ ...draftBase, tomadorMunicipalRegistration: "1234567890123456" });
  assert.equal(longIm.readyForFutureTransmission, false);
  const longMail = validateNfseDraft({ ...draftBase, tomadorEmail: `${"a".repeat(75)}@example.invalid` });
  assert.equal(longMail.readyForFutureTransmission, false);
  assert.equal(normalizeTomadorMunicipalRegistration("1.000-546"), "1000546");
});

test("DPS: IM do tomador sem pontuação; inscrição estadual e ICMS não vão para a DPS; e-mail fiscal vai no toma", () => {
  const tomador = buildTomadorSnapshotFromClient({ ...base, municipalRegistration: "1.000-546", fiscalEmail: "nfse@example.invalid" }, clientDisplayName(base));
  const input: DpsBuildInput = {
    issuer: { companyName: "INFORMATIVO REGIONAL LTDA", cnpj: "23970969000190", municipalRegistration: "1000546", ibgeCode: "4216404", municipality: "São João do Sul", state: "SC", simplesNacionalOption: "me_epp", specialTaxRegimeCode: "none" },
    tomador, fiscal: { cTribNac: "140619" }, competencyDate: "2026-12-01", serviceValue: 100, serviceDescription: "Veiculação de anúncio", environment: "homologation", dpsSeries: "1", dpsNumber: 7,
  };
  const xml = buildDpsXml(input);
  const toma = xml.slice(xml.indexOf("<toma>"), xml.indexOf("</toma>"));
  assert.match(toma, /<IM>1000546<\/IM>/);
  assert.match(toma, /<email>nfse@example\.invalid<\/email>/);
  assert.doesNotMatch(xml, /255123456/, "inscrição estadual fica fora da DPS");
  assert.doesNotMatch(xml, /contribuinte/i);
  // Leiaute atual: o endereço do tomador (toma/end/endNac/cMun) não vai na DPS, então o IBGE não é obrigatório.
  assert.equal(NFSE_TOMADOR_IBGE_REQUIRED_BY_LAYOUT, false);
  assert.doesNotMatch(toma, /<end>|<endNac>|<cMun>/);
});
