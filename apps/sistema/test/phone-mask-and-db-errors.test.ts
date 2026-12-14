// Correções de interface (13/12/2026): máscara de WhatsApp, mensagens de erro de banco/PostgREST e proteções de template.
import assert from "node:assert/strict";
import test from "node:test";
import { formatBrazilPhoneDisplay, maskBrazilPhoneInput, validatePreRegistrationDraft } from "../src/lib/clientes/preRegistration";
import { databaseErrorMessage, isMissingResourceError } from "../src/lib/errors/databaseErrorMessage";
import { approvedTemplateName, buildTemplateParams, EXPECTED_PARAM_COUNT, TEMPLATE_DEFINITIONS } from "../src/lib/notifications/whatsappTemplates";

test("máscara: celular, fixo, digitação progressiva e colagem com +55", () => {
  assert.equal(maskBrazilPhoneInput(""), "");
  assert.equal(maskBrazilPhoneInput("4"), "(4");
  assert.equal(maskBrazilPhoneInput("48"), "(48");
  assert.equal(maskBrazilPhoneInput("489"), "(48) 9");
  assert.equal(maskBrazilPhoneInput("489999"), "(48) 9999");
  assert.equal(maskBrazilPhoneInput("48999999"), "(48) 9999-99");
  assert.equal(maskBrazilPhoneInput("4833334444"), "(48) 3333-4444");
  assert.equal(maskBrazilPhoneInput("48999998888"), "(48) 99999-8888");
  assert.equal(maskBrazilPhoneInput("(48) 99999-8888"), "(48) 99999-8888");
  assert.equal(maskBrazilPhoneInput("+55 (48) 99999-8888"), "(48) 99999-8888");
  assert.equal(maskBrazilPhoneInput("5548999998888"), "(48) 99999-8888");
  assert.equal(maskBrazilPhoneInput("048999998888"), "(48) 99999-8888");
  assert.equal(maskBrazilPhoneInput("489999988889999"), "(48) 99999-8888", "limita a 11 dígitos");
  assert.equal(maskBrazilPhoneInput(null), "");
});

test("máscara é só apresentação: o rascunho continua normalizado em dígitos para o banco", () => {
  const draft = validatePreRegistrationDraft({ name: "Pessoa Teste", whatsapp: maskBrazilPhoneInput("48999998888") });
  assert.deepEqual(draft, { name: "Pessoa Teste", whatsapp: "48999998888", notes: null });
  assert.ok("error" in validatePreRegistrationDraft({ name: "Pessoa Teste", whatsapp: maskBrazilPhoneInput("1") }));
});

test("exibição de contatos salvos", () => {
  assert.equal(formatBrazilPhoneDisplay("48999998888"), "(48) 99999-8888");
  assert.equal(formatBrazilPhoneDisplay("4833334444"), "(48) 3333-4444");
  assert.equal(formatBrazilPhoneDisplay("5548999998888"), "(48) 99999-8888");
  assert.equal(formatBrazilPhoneDisplay(""), null);
  assert.equal(formatBrazilPhoneDisplay(null), null);
  assert.equal(formatBrazilPhoneDisplay("ramal 12"), "ramal 12", "valor fora do padrão é preservado");
});

test("erros PostgREST/SQL viram frases em português e nunca vazam texto técnico em inglês", () => {
  const opts = { context: "teste", fallback: "Não foi possível salvar.", feature: "O pré-cadastro" };
  const technical = "Could not find the function public.create_client_pre_registration(p_name) in the schema cache";
  const original = console.error; const logged: string[] = [];
  console.error = (...args: unknown[]) => { logged.push(args.join(" ")); };
  try {
    for (const code of ["PGRST202", "PGRST205", "PGRST204", "42883", "42P01", "42703"]) {
      const text = databaseErrorMessage({ code, message: technical }, opts);
      assert.match(text, /^O pré-cadastro ainda não está disponível neste ambiente/);
      assert.doesNotMatch(text, /function|schema cache|public\.|Could not/i);
      assert.equal(isMissingResourceError({ code }), true);
    }
    assert.match(databaseErrorMessage({ code: "42501", message: "permission denied for table x" }, opts), /não tem permissão/);
    assert.match(databaseErrorMessage({ code: "PGRST301", message: "JWT expired" }, opts), /sessão expirou/);
    assert.match(databaseErrorMessage({ code: "23505", message: "duplicate key value violates unique constraint" }, opts), /Já existe um registro/);
    assert.match(databaseErrorMessage({ code: "57014", message: "canceling statement due to statement timeout" }, opts), /ocupado/);
    // Mensagem própria do banco (em português) é preservada; em inglês é substituída pelo texto genérico.
    assert.equal(databaseErrorMessage({ code: "22023", message: "Informe um CPF válido para o cadastro." }, opts), "Informe um CPF válido para o cadastro.");
    assert.equal(databaseErrorMessage({ code: "22023", message: "invalid parameter value" }, opts), opts.fallback);
    assert.equal(databaseErrorMessage({ code: "XX000", message: "internal error" }, opts), opts.fallback);
    assert.equal(databaseErrorMessage(null, opts), opts.fallback);
    assert.ok(logged.some((line) => line.includes("code=PGRST202")), "diagnóstico fica no log do servidor");
    assert.ok(logged.every((line) => line.length < 330), "log limitado, sem dados de cliente");
  } finally { console.error = original; }
});

test("templates: pré-cadastro e recibo aprovados vêm do ambiente; os demais continuam desligados sem aprovação", () => {
  const env = { WHATSAPP_TEMPLATE_RECEIPT_AVAILABLE: "recibo_disponivel_ir" };
  assert.equal(approvedTemplateName("manual_receipt", env), "recibo_disponivel_ir");
  assert.equal(approvedTemplateName("receipt_available", env), "recibo_disponivel_ir");
  for (const event of ["new_obligation", "due_soon", "overdue", "suspension_notice", "service_suspended", "service_restored"] as const) {
    assert.equal(approvedTemplateName(event, {}), null, `${event} segue desligado até a aprovação informada`);
  }
  assert.equal(approvedTemplateName("manual_receipt", {}), null);
});

test("templates: quantidade e ordem dos parâmetros preservadas, sem botões", () => {
  assert.equal(EXPECTED_PARAM_COUNT.receipt_available, 4);
  assert.equal(EXPECTED_PARAM_COUNT.manual_receipt, 4);
  const params = buildTemplateParams("manual_receipt", { name: "Maria Souza", reference: "Edição 7", amount: 150, portalUrl: "https://cliente.altnix.com.br" });
  assert.equal(params.length, 4);
  assert.equal(params[0], "Maria");
  assert.equal(params[3], "https://cliente.altnix.com.br");
  for (const definition of Object.values(TEMPLATE_DEFINITIONS)) assert.doesNotMatch(JSON.stringify(definition), /\bbutton|botão|botões/i);
});
