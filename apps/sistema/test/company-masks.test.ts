import assert from "node:assert/strict";
import test from "node:test";
import { maskCnpjInput, maskCpfInput, maskMunicipalRegistrationInput, maskStateRegistrationInput, maskUfInput } from "../src/lib/contracts/companyMasks";
import { validateCompanyProfile } from "../src/lib/contracts/companySettingsValidation";

test("CNPJ e CPF", () => {
  assert.equal(maskCnpjInput("23970969000190"), "23.970.969/0001-90");
  assert.equal(maskCnpjInput("2397"), "23.97");
  assert.equal(maskCnpjInput("23.970.969/0001-90999"), "23.970.969/0001-90");
  assert.equal(maskCpfInput("52998224725"), "529.982.247-25");
});
test("inscrição estadual por UF", () => {
  assert.equal(maskStateRegistrationInput("123456789", "SC"), "123.456.789");
  assert.equal(maskStateRegistrationInput("1234567890", "RS"), "123/4567890");
  assert.equal(maskStateRegistrationInput("123456789012", "sp"), "123.456.789.012");
  assert.equal(maskStateRegistrationInput("12345", "AM"), "12345");
  assert.equal(maskStateRegistrationInput("isento", "SC"), "ISENTO");
  assert.equal(maskStateRegistrationInput("1234567890123", "SC"), "123.456.789");
});
test("inscrição municipal e UF", () => {
  assert.equal(maskMunicipalRegistrationInput(" ab 12.3-4/5 "), "AB12.3-4/5");
  assert.equal(maskUfInput("sc1x"), "SC");
});
test("o que é exibido com máscara continua válido ao salvar (dígitos)", () => {
  const r = validateCompanyProfile({
    legalName: "INFORMATIVO REGIONAL LTDA", tradeName: "", cnpj: "23.970.969/0001-90", stateRegistration: "123.456.789", municipalRegistration: "AB-12",
    addressStreet: "R JOAQUIM PEREIRA MACIEL", addressNumber: "256", addressComplement: "", addressDistrict: "CENTRO", addressCity: "SAO JOAO DO SUL",
    addressState: "SC", addressZip: "88970-000", email: "", phone: "(48) 3539-0367", website: "",
  } as never);
  assert.ok(r.ok, JSON.stringify(r));
  if (r.ok) { assert.equal(r.value.cnpj, "23970969000190"); assert.equal(r.value.addressZip, "88970000"); }
});
