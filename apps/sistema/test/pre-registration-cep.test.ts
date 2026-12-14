import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCepResult, maskCepInput } from "../src/lib/clientes/preRegistration";

const result = { street: "Praça da Sé", neighborhood: "Sé", city: "São Paulo", state: "sp" };

test("máscara do CEP: sempre 00000-000, com ou sem formatação, sem passar de 8 dígitos", () => {
  assert.equal(maskCepInput("01001000"), "01001-000");
  assert.equal(maskCepInput("01001-000"), "01001-000");
  assert.equal(maskCepInput("010"), "010");
  assert.equal(maskCepInput("0100100099"), "01001-000");
  assert.equal(maskCepInput(null), "");
  assert.equal(maskCepInput("a1b2c3d4e5f6g7h8"), "12345-678");
});

test("CEP preenche logradouro, bairro, cidade e UF e preserva número e complemento", () => {
  const next = applyCepResult({ address_number: "120", address_complement: "sala 3" }, result, new Set());
  assert.equal(next.address_street, "Praça da Sé");
  assert.equal(next.address_neighborhood, "Sé");
  assert.equal(next.address_city, "São Paulo");
  assert.equal(next.address_state, "SP");
  assert.equal(next.address_number, "120");
  assert.equal(next.address_complement, "sala 3");
});

test("dado já informado ou corrigido à mão nunca é sobrescrito", () => {
  const current = { address_street: "Rua da cliente", address_city: "Cidade da cliente", address_neighborhood: "" };
  const next = applyCepResult(current, result, new Set(["address_street", "address_city"]));
  assert.equal(next.address_street, "Rua da cliente");
  assert.equal(next.address_city, "Cidade da cliente");
  assert.equal(next.address_neighborhood, "Sé");
});

test("trocar o CEP atualiza o que foi preenchido automaticamente, mas não uma edição manual", () => {
  const first = applyCepResult({}, result, new Set());
  const other = { street: "Av. Paulista", neighborhood: "Bela Vista", city: "São Paulo", state: "SP" };
  const second = applyCepResult(first, other, new Set(), result);
  assert.equal(second.address_street, "Av. Paulista");
  assert.equal(second.address_neighborhood, "Bela Vista");
  const edited = { ...second, address_street: "Av. Paulista (entrada lateral)" };
  const third = applyCepResult(edited, result, new Set(), other);
  assert.equal(third.address_street, "Av. Paulista (entrada lateral)");
  assert.equal(third.address_neighborhood, "Sé");
});

test("campo apagado pela pessoa volta a ser preenchido pelo CEP (não está mais tocado)", () => {
  const next = applyCepResult({ address_street: "" }, result, new Set());
  assert.equal(next.address_street, "Praça da Sé");
});

test("função pura: executar duas vezes (React Strict Mode) dá o mesmo resultado", () => {
  const touched = new Set<string>(); const start = { address_street: "Praça da Sé", address_neighborhood: "Sé" };
  const other = { street: "Av. Paulista", neighborhood: "Bela Vista", city: "São Paulo", state: "SP" };
  const a = applyCepResult(start, other, touched, result); const b = applyCepResult(start, other, touched, result);
  assert.deepEqual(a, b); assert.equal(a.address_neighborhood, "Bela Vista"); assert.equal(touched.size, 0);
});