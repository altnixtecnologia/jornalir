import assert from "node:assert/strict";
import test from "node:test";
import {
  brDateToIso, isoToBrDate, maskBirthDateInput, personIsMinor, relationshipOptions, validatePreRegistrationData, validateRelatedPeople,
} from "../src/lib/clientes/preRegistration";
import { rowsToPeople, newPersonRow } from "../src/features/clientes/RelatedPeopleEditor";

const base = { kind: "individual", full_name: "Maria Teste", cpf: "52998224725", email: "maria@example.com" };

test("máscara e conversão de data DD/MM/AAAA", () => {
  assert.equal(maskBirthDateInput("01022010"), "01/02/2010");
  assert.equal(maskBirthDateInput("0102"), "01/02");
  assert.equal(brDateToIso("29/02/2012"), "2012-02-29");
  assert.equal(brDateToIso("29/02/2013"), null);
  assert.equal(brDateToIso("31/04/2000"), null);
  assert.equal(brDateToIso("01/01/1899"), null);
  assert.equal(brDateToIso("01/01/2999"), null);
  assert.equal(isoToBrDate("2010-02-01"), "01/02/2010");
});

test("menor de 18 anos", () => {
  const today = new Date("2026-12-14T12:00:00Z");
  assert.equal(personIsMinor("2009-12-15", today), true);
  assert.equal(personIsMinor("2008-12-14", today), false);
});

test("vínculos por tipo de cadastro", () => {
  assert.ok(relationshipOptions("individual").some((o) => o.code === "filho"));
  assert.ok(!relationshipOptions("individual").some((o) => o.code === "socio"));
  assert.ok(relationshipOptions("company").some((o) => o.code === "socio"));
});

test("lista opcional: ausente ou vazia não exige autorização", () => {
  for (const people of [undefined, null, []]) {
    const r = validatePreRegistrationData({ ...base, related_people: people });
    assert.ok("data" in r);
    assert.equal("related_people" in (r as { data: object }).data, false);
  }
});

test("pessoas exigem autorização e vínculo/data válidos", () => {
  const person = { name: "  João   Teste ", relationship: "filho", birth_date: "2015-03-04" };
  assert.ok("error" in validatePreRegistrationData({ ...base, related_people: [person] }));
  const ok = validatePreRegistrationData({ ...base, related_people: [person], related_people_authorization: true });
  assert.ok("data" in ok);
  assert.deepEqual((ok as { data: { related_people: unknown } }).data.related_people, [{ name: "João Teste", relationship: "filho", birth_date: "2015-03-04" }]);
  assert.ok("error" in validateRelatedPeople("individual", [{ ...person, relationship: "socio" }], true));
  assert.ok("error" in validateRelatedPeople("individual", [{ ...person, birth_date: "2015-02-30" }], true));
  assert.ok("error" in validateRelatedPeople("individual", [{ ...person, name: "A" }], true));
  assert.ok("error" in validateRelatedPeople("individual", [{ ...person, extra: 1 }], true));
  assert.ok("error" in validateRelatedPeople("individual", [person, { ...person, name: "joão teste" }], true));
  assert.ok("error" in validateRelatedPeople("individual", Array.from({ length: 21 }, (_, i) => ({ ...person, name: `Pessoa ${i}` })), true));
});

test("empresa usa vínculos próprios", () => {
  const company = { kind: "company", company_name: "Empresa X", cnpj: "11222333000181", email: "x@example.com" };
  const r = validatePreRegistrationData({ ...company, related_people: [{ name: "Ana Sócia", relationship: "socio", birth_date: "1980-05-06" }], related_people_authorization: true });
  assert.ok("data" in r);
  assert.ok("error" in validatePreRegistrationData({ ...company, related_people: [{ name: "Ana Sócia", relationship: "filho", birth_date: "1980-05-06" }], related_people_authorization: true }));
});

test("linhas da tela: vazias ignoradas, incompletas rejeitadas", () => {
  assert.deepEqual(rowsToPeople([newPersonRow()], "individual"), { people: [] });
  const r = rowsToPeople([newPersonRow({ name: "Ana Lima", relationship: "mae", date: "10/10/1960" })], "individual");
  assert.deepEqual(r, { people: [{ name: "Ana Lima", relationship: "mae", birth_date: "1960-10-10" }] });
  assert.ok("error" in rowsToPeople([newPersonRow({ name: "Ana Lima", relationship: "mae", date: "10/10" })], "individual"));
  assert.ok("error" in rowsToPeople([newPersonRow({ name: "Ana Lima", relationship: "", date: "10/10/1960" })], "individual"));
  assert.ok("error" in rowsToPeople([newPersonRow({ name: "Ana Lima", relationship: "mae", date: "10/10/1960" })], "company"));
});
