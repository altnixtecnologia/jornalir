import { test } from "node:test";
import assert from "node:assert/strict";
import { findMunicipalityIbgeCode } from "../src/features/aniversariantes/municipalityAutocomplete";
import { applyCepResult, normalizeRegistration, validatePreRegistrationData } from "../src/lib/clientes/preRegistration";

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

test("isento não possui inscrição estadual; não contribuinte pode ter", () => {
  const isento = validatePreRegistrationData({ ...pj, icms_status: "isento", state_registration: "123456" });
  assert.ok("error" in isento && /inscrição estadual/i.test(isento.error));
  const nao = validatePreRegistrationData({ ...pj, icms_status: "nao_contribuinte", state_registration: "123456" });
  assert.ok(!("error" in nao));
  if (!("error" in nao)) assert.equal(nao.data.state_registration, "123456");
});

test("município + UF resolvem o código IBGE oficial; nome ambíguo, UF errada ou inexistente não chutam", () => {
  const rows = [
    { id: 4216404, nome: "São João do Sul", "UF-sigla": "SC" },
    { id: 4205407, nome: "Florianópolis", "UF-sigla": "SC" },
    { id: 4100001, nome: "Santa Rosa", "UF-sigla": "PR" },
    { id: 4200001, nome: "Santa Rosa", "UF-sigla": "SC" },
    { id: 4200002, nome: "Duplicada", "UF-sigla": "SC" },
    { id: 4200003, nome: "Duplicada", "UF-sigla": "SC" },
  ];
  assert.equal(findMunicipalityIbgeCode(rows, "sao joao do sul", "sc"), "4216404");
  assert.equal(findMunicipalityIbgeCode(rows, "Santa Rosa", "PR"), "4100001");
  assert.equal(findMunicipalityIbgeCode(rows, "Santa Rosa", "SC"), "4200001");
  assert.equal(findMunicipalityIbgeCode(rows, "Duplicada", "SC"), null);
  assert.equal(findMunicipalityIbgeCode(rows, "Florianópolis", "PR"), null);
  assert.equal(findMunicipalityIbgeCode(rows, "Cidade Inexistente", "SC"), null);
  assert.equal(findMunicipalityIbgeCode(rows, "Florianópolis", "SCX"), null);
  // Formato real da API do IBGE (view=nivelado): o código vem em "municipio-id".
  const nivelado = [{ "municipio-id": 4205407, "municipio-nome": "Florianópolis", "UF-sigla": "SC" }, { "municipio-id": 4216404, "municipio-nome": "São João do Sul", "UF-sigla": "SC" }];
  assert.equal(findMunicipalityIbgeCode(nivelado, "Florianopolis", "SC"), "4205407");
  assert.equal(findMunicipalityIbgeCode(nivelado, "são joão do sul", "sc"), "4216404");
});

test("CEP preenche o código IBGE sem sobrescrever o que a equipe digitou", () => {
  const cep = { street: "Rua A", neighborhood: "Centro", city: "São João do Sul", state: "SC", ibgeCode: "4216404" };
  assert.equal(applyCepResult({ ...pj }, cep, new Set()).address_ibge_code, "4216404");
  assert.equal(applyCepResult({ ...pj, address_ibge_code: "4205407" }, cep, new Set()).address_ibge_code, "4205407");
  assert.equal(applyCepResult({ ...pj }, cep, new Set(["address_ibge_code"])).address_ibge_code, undefined);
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
