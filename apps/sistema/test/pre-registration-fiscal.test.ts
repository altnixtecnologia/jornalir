import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeRegistration, validatePreRegistrationData } from "../src/lib/clientes/preRegistration";

// Dados fiscais no pré-cadastro (22/12/2026). O banco repete as mesmas regras (migration 20261222100000, tests/precadastro/p-04).
const pf = { kind: "individual", full_name: "Maria da Silva Teste", cpf: "529.982.247-25", email: "Maria@Example.invalid" };
const pj = { kind: "company", company_name: "Comércio Teste Ltda", cnpj: "11.222.333/0001-81", email: "contato@example.invalid" };

test("pessoa física e jurídica aceitam os campos fiscais e normalizam", () => {
  const a = validatePreRegistrationData({ ...pf, icms_status: "nao_contribuinte", fiscal_email: "Fiscal@Example.invalid", municipal_registration: " 12.345-6 ", address_ibge_code: "4216404" });
  assert.ok("data" in a);
  if ("data" in a) {
    assert.equal(a.data.fiscal_email, "fiscal@example.invalid");
    assert.equal(a.data.municipal_registration, "12.345-6");
    assert.equal(a.data.icms_status, "nao_contribuinte");
  }
  const b = validatePreRegistrationData({ ...pj, icms_status: "contribuinte", state_registration: "255.123.456", municipal_registration: "1000546" });
  assert.ok("data" in b);
});

test("situação pendente de conferência e contribuinte sem IE são aceitos no envio (a equipe decide)", () => {
  assert.ok("data" in validatePreRegistrationData({ ...pj, icms_status: "pendente_conferencia" }));
  assert.ok("data" in validatePreRegistrationData({ ...pj, icms_status: "contribuinte" }));
});

test("isento e não contribuinte não possuem inscrição estadual", () => {
  for (const icms_status of ["isento", "nao_contribuinte"]) {
    const r = validatePreRegistrationData({ ...pj, icms_status, state_registration: "123456" });
    assert.ok("error" in r && /inscrição estadual/i.test(r.error));
  }
});

test("formatos inválidos são recusados", () => {
  assert.ok("error" in validatePreRegistrationData({ ...pj, icms_status: "talvez" }));
  assert.ok("error" in validatePreRegistrationData({ ...pj, municipal_registration: "1234567890123456" }));
  assert.ok("error" in validatePreRegistrationData({ ...pj, fiscal_email: "sem-arroba" }));
  assert.ok("error" in validatePreRegistrationData({ ...pj, address_ibge_code: "123" }));
  assert.ok("error" in validatePreRegistrationData({ ...pj, state_registration: "@@" }));
  assert.equal(normalizeRegistration("1.000-546", "municipal"), "1.000-546");
});

test("pré-cadastro antigo (sem campos fiscais) continua válido", () => {
  assert.ok("data" in validatePreRegistrationData(pf));
  assert.ok("data" in validatePreRegistrationData(pj));
});
