// Correções de interface (13/12/2026): máscara de WhatsApp, mensagens de erro de banco/PostgREST e proteções de template.
import assert from "node:assert/strict";
import test from "node:test";
import { applyCepResult, formatBrazilPhoneDisplay, maskBrazilPhoneInput, maskCepInput, preRegistrationTemplateBody, validatePreRegistrationDraft } from "../src/lib/clientes/preRegistration";
import { databaseErrorMessage, isMissingResourceError } from "../src/lib/errors/databaseErrorMessage";
import { approvedTemplateName, buildTemplateParams, EXPECTED_PARAM_COUNT, readNotificationConfig, SIGNATURE_AND_SUBSCRIPTION_TEMPLATES, TEMPLATE_DEFINITIONS } from "../src/lib/notifications/whatsappTemplates";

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

test("CEP: máscara e preenchimento sem sobrescrever o que foi editado à mão", () => {
  assert.equal(maskCepInput("88000000"), "88000-000");
  assert.equal(maskCepInput("88000"), "88000");
  assert.equal(maskCepInput("88.000-0001234"), "88000-000");
  const result = { street: "Rua das Flores", neighborhood: "Centro", city: "Florianópolis", state: "sc" };
  const filled = applyCepResult({ kind: "individual", address_zip: "88000000" }, result, new Set());
  assert.deepEqual([filled.address_street, filled.address_neighborhood, filled.address_city, filled.address_state], ["Rua das Flores", "Centro", "Florianópolis", "SC"]);
  const manual = applyCepResult({ address_street: "Rua digitada", address_city: "Outra" }, result, new Set(["address_street", "address_city"]));
  assert.equal(manual.address_street, "Rua digitada");
  assert.equal(manual.address_city, "Outra");
  assert.equal(manual.address_neighborhood, "Centro");
  const partial = applyCepResult({}, { street: "", neighborhood: "", city: "Cidade", state: "SC" }, new Set());
  assert.equal(partial.address_street, undefined, "CEP genérico sem logradouro não apaga nada");
});

test("prévias = textos aprovados pela Meta (cabeçalho, corpo, rodapé) e parâmetros na ordem", () => {
  const approved: Record<string, { header: string | null; params: number }> = {
    new_obligation: { header: "INFORMATIVO FINANCEIRO", params: 4 }, due_soon: { header: "LEMBRETE FINANCEIRO", params: 4 },
    overdue: { header: "INFORMATIVO FINANCEIRO", params: 4 }, suspension_notice: { header: "COMUNICADO IMPORTANTE", params: 5 },
    receipt_available: { header: "RECIBO DISPONÍVEL", params: 4 }, manual_receipt: { header: "RECIBO DISPONÍVEL", params: 4 },
    service_suspended: { header: "COMUNICADO SOBRE SEU SERVIÇO", params: 1 }, service_restored: { header: "DIVULGAÇÃO RESTABELECIDA", params: 1 },
  };
  for (const [event, expected] of Object.entries(approved)) {
    const d = TEMPLATE_DEFINITIONS[event as keyof typeof TEMPLATE_DEFINITIONS];
    assert.equal(d.approved, true, event);
    assert.equal(d.header, expected.header, event);
    assert.equal(d.footer, "Mensagem automática. Este canal não recebe respostas.", event);
    assert.equal(new Set([...d.body.matchAll(/\{\{(\d)\}\}/g)].map((m) => m[1])).size, expected.params, event);
    assert.equal(d.parameters.length, expected.params, event);
    assert.doesNotMatch(d.body, /\{\{\d\}\}\s*$/, "variável fora do fim do corpo");
  }
  assert.match(TEMPLATE_DEFINITIONS.overdue.body, /Caso já tenha efetuado o pagamento, por favor, desconsidere esta mensagem\./);
  assert.match(TEMPLATE_DEFINITIONS.suspension_notice.body, /Caso já tenha efetuado o pagamento, por favor, desconsidere esta mensagem\./);
  // Modelos antigos preservados (nomes e parâmetros).
  assert.equal(TEMPLATE_DEFINITIONS.manual_billing.proposedName, "fatura_disponivel");
  assert.equal(TEMPLATE_DEFINITIONS.manual_billing.parameters.length, 5);
  assert.equal(TEMPLATE_DEFINITIONS.manual_confirmation.proposedName, "confirmacao_pagamento_ir");
  assert.equal(TEMPLATE_DEFINITIONS.manual_confirmation.parameters.length, 5);
  const sig = SIGNATURE_AND_SUBSCRIPTION_TEMPLATES;
  assert.equal(sig.signature_invite.templateName, "convite_assinatura_ir");
  assert.equal(sig.signature_invite.parameters.length, 3);
  assert.equal(sig.subscription_due_reminder.templateName, "vencimento_assinatura_ir");
  assert.equal(sig.subscription_due_reminder.parameters.length, 3);
  assert.match(preRegistrationTemplateBody("{{1}}"), /\{\{1\}\}/);
});

test("as oito variáveis de template não ligam a rotina automática (continua exigindo chaves próprias)", () => {
  const env = {
    WHATSAPP_TEMPLATE_NEW_OBLIGATION: "nova_cobranca_ir", WHATSAPP_TEMPLATE_DUE_SOON: "lembrete_vencimento_ir",
    WHATSAPP_TEMPLATE_OVERDUE: "cobranca_em_atraso_ir", WHATSAPP_TEMPLATE_SUSPENSION_NOTICE: "aviso_suspensao_ir",
    WHATSAPP_TEMPLATE_SERVICE_SUSPENDED: "servico_suspenso_ir", WHATSAPP_TEMPLATE_SERVICE_RESTORED: "servico_restabelecido_ir",
    WHATSAPP_TEMPLATE_RECEIPT_AVAILABLE: "recibo_disponivel_ir", VERCEL_ENV: "production",
  };
  assert.equal(readNotificationConfig(env).enabled, false);
  assert.equal(readNotificationConfig({ ...env, WHATSAPP_AUTOMATIC_FINANCE_ENABLED: "true" }).enabled, false, "sem classificação e data de início continua desligado");
  assert.equal(readNotificationConfig(env).templates.receipt_available, null, "recibo automático exige o portal pronto");
});