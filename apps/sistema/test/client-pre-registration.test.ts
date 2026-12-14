// Pré-cadastro (06/12/2026): validação, link individual e limites do formulário público. Dados fictícios.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  formatPreRegistrationWhatsapp, PRE_REGISTRATION_FIELDS, PRE_REGISTRATION_TEMPLATE_FOOTER, PRE_REGISTRATION_TEMPLATE_NAME, preRegistrationTemplateBody, preRegistrationUrl,
  validatePreRegistrationData, validatePreRegistrationDraft,
} from "../src/lib/clientes/preRegistration";
import { failureKind, WhatsappProviderError } from "../src/lib/notifications/whatsappErrors";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("campos do cliente: somente cadastrais (nada comercial ou financeiro)", () => {
  for (const field of PRE_REGISTRATION_FIELDS) {
    assert.doesNotMatch(field, /^status$|plan|service|price|amount|discount|due|billing|contract|issuer|responsible_company/, field);
  }
  const base = { kind: "individual", full_name: "Pessoa Teste", cpf: "529.982.247-25", email: "t@exemplo.com" };
  assert.ok("data" in validatePreRegistrationData(base));
  for (const extra of ["plan_id", "amount", "discount", "due_day", "issuer_company_id", "services"]) {
    assert.deepEqual(validatePreRegistrationData({ ...base, [extra]: "1" }), { error: "Campo não permitido." }, extra);
  }
});

test("validação: CPF/CNPJ reais (sem fictícios), campos por tipo", () => {
  assert.ok("error" in validatePreRegistrationData({ kind: "individual", full_name: "Pessoa Teste", cpf: "111.111.111-11", email: "a@exemplo.com" }));
  assert.ok("error" in validatePreRegistrationData({ kind: "individual", full_name: "Pessoa Teste", email: "a@exemplo.com" }));
  assert.ok("error" in validatePreRegistrationData({ kind: "company", company_name: "Empresa Teste", cnpj: "00.000.000/0000-00", email: "a@exemplo.com" }));
  assert.ok("data" in validatePreRegistrationData({ kind: "company", company_name: "Empresa Teste", cnpj: "11.222.333/0001-81", email: "a@exemplo.com" }));
  assert.ok("error" in validatePreRegistrationData(null));
});

test("rascunho interno: nome e WhatsApp obrigatórios, observações limitadas", () => {
  assert.ok("error" in validatePreRegistrationDraft({ name: "", whatsapp: "48999999999" }));
  assert.ok("error" in validatePreRegistrationDraft({ name: "Contato", whatsapp: "123" }));
  assert.ok("error" in validatePreRegistrationDraft({ name: "Contato", whatsapp: "48999999999", notes: "x".repeat(2001) }));
  assert.ok(!("error" in validatePreRegistrationDraft({ name: "Contato", whatsapp: "(48) 99999-9999" })));
});

test("template do Jornal IR: só o link, sem nome interno, identidade própria", () => {
  assert.equal(preRegistrationUrl("tok"), "https://controle.altnix.com.br/pre-cadastro/tok");
  assert.equal(PRE_REGISTRATION_TEMPLATE_NAME, "pre_cadastro_link_ir");
  const body = preRegistrationTemplateBody("{{1}}");
  assert.equal((body.match(/\{\{\d\}\}/g) ?? []).length, 1, "uma variável");
  assert.ok(!body.startsWith("{{") && !body.endsWith("}}"), "variável fora das pontas (regra da Meta)");
  assert.match(body, /Jornal Informativo Regional/);
  assert.match(body, /Agradecemos pela colaboração!$/, "texto aprovado pela Meta (corpo)");
  assert.doesNotMatch(body, /uma única vez/, "o template aprovado não afirma uso único");
  assert.equal(PRE_REGISTRATION_TEMPLATE_FOOTER, "Mensagem automática. Este canal não recebe respostas.");
  assert.doesNotMatch(body, /Altnix/i, "sem misturar marcas");
  assert.match(body, /72 horas/);
  assert.equal(formatPreRegistrationWhatsapp("48999999999"), "(48) 99999-9999");
  assert.equal(formatPreRegistrationWhatsapp("123"), null);
});

test("envio oficial: confirmação, idempotência, sem repetição automática do incerto", () => {
  assert.equal(failureKind(new WhatsappProviderError("x", "ambiguous")), "ambiguous");
  assert.equal(failureKind(new Error("rede")), "ambiguous", "erro desconhecido nunca vira aceito");
  const actions = read("../src/app/sistema/clientes/pre-cadastro/actions.ts");
  assert.doesNotMatch(actions, /wa\.me|window\.open/);
  assert.match(actions, /isWhatsappPreRegistrationTemplateConfigured\(\)/);
  assert.match(actions, /update_client_pre_registration[\s\S]*begin_client_pre_registration_whatsapp[\s\S]*sendWhatsappPreRegistrationTemplate[\s\S]*finish_client_pre_registration_whatsapp/,
    "salva os dados, reserva, envia uma vez e registra");
  assert.match(actions, /failureKind\(error\) === "ambiguous" \? "uncertain" : "failed"/);
  assert.equal((actions.match(/sendWhatsappPreRegistrationTemplate\(/g) ?? []).length, 1, "um único envio por ação, sem laço de nova tentativa");
  const panel = read("../src/features/clientes/ClientPreRegistrationPanel.tsx");
  assert.match(panel, /requestId\.current = crypto\.randomUUID\(\)/);
  assert.match(panel, /PreRegistrationSendDialog/);
  const dialog = read("../src/features/clientes/PreRegistrationSendDialog.tsx");
  assert.match(dialog, /WhatsApp de destino/);
  assert.match(dialog, /confirmLabel=\{busy \? "Enviando\.\.\." : "Confirmar envio"\}/);
  assert.match(dialog, /cancelLabel="Cancelar"/);
  const sql = read("../../../supabase/migrations/20261215101000_client_pre_registration_whatsapp.sql");
  assert.match(sql, /whatsapp_request_id\) where whatsapp_request_id is not null/);
  assert.match(sql, /errcode = '55000'/);
  assert.doesNotMatch(sql, /cron\.|net\.http/, "sem rotina periódica");
});

test("página pública: sem índice, sem referrer, token só como hash, honeypot e serviço restrito", () => {
  const page = read("../src/app/pre-cadastro/[token]/page.tsx");
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  assert.match(page, /referrer: "no-referrer"/);
  const action = read("../src/app/pre-cadastro/actions.ts");
  assert.match(action, /clientCompletionTokenHash\(token\)/);
  assert.match(action, /raw\.website\.trim\(\)/);
  assert.doesNotMatch(action, /from\("clients"\)/, "não lê nem devolve dados existentes");
  const sql = read("../../../supabase/migrations/20261215100000_client_pre_registration.sql");
  assert.match(sql, /t\.purpose = 'pre_registration'/);
  assert.match(sql, /grant execute on function public\.submit_client_pre_registration\(text, jsonb\) to service_role/);
  assert.match(sql, /interval '72 hours'/);
  assert.match(sql, /v_row\.purpose <> 'complement'/, "link do complemento não serve ao pré-cadastro e vice-versa");
});

test("ficha: atalhos comerciais e liberação ao Informativo ocultos enquanto o pré-cadastro estiver aberto", () => {
  const page = read("../src/app/sistema/clientes/[id]/page.tsx");
  assert.match(page, /ClientPreRegistrationPanel/);
  const sql = read("../../../supabase/migrations/20261215100000_client_pre_registration.sql");
  for (const table of ["commercial_sales", "receivables", "payment_charges", "subscriptions", "client_credits"]) assert.match(sql, new RegExp(table));
  assert.match(sql, /admin_notifications/);
  assert.match(sql, /on conflict \(event_key\) do nothing/i);
});
