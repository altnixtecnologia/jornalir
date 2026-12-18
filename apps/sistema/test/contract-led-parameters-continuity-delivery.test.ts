import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ledParameterLines, validateLedParameters } from "../src/lib/contracts/ledPanelParameters";
import {
  buildNumberedServiceClauses, isRecurringService, servicesFromSaleSnapshots, type SaleServiceSnapshotInput,
} from "../src/lib/contracts/contractComposition";
import { buildCommercialContractPreview } from "../src/lib/contracts/commercialContractPreview";
import { OWNER_DEFAULT_TERMS, renewalRuleForServices, renewalRuleText } from "../src/lib/contracts/commercialContractTerms";
import { buildContinuityStatement } from "../src/lib/contracts/continuityAcceptance";
import { buildSignatureReceiptPdf } from "../src/lib/signatures/signatureReceiptPdf";
import { signatureDeliveryReadiness } from "../src/lib/signatures/finalDelivery";

const root = join(__dirname, "..", "..", "..");
const read = (path: string): string => readFileSync(join(root, path), "utf8").replace(/\r\n/g, "\n");

const LED = {
  insertionSeconds: 10, frequencyCount: 6, frequencyUnit: "hour", operatingStart: "07:00", operatingEnd: "22:00",
  operatingDays: "todos os dias", panelWidthMeters: "3,2", panelHeightMeters: 2, includedArts: 2, includedChanges: 1, maxAdvertisers: 12,
};
const snap = (channel: string, extra: Partial<SaleServiceSnapshotInput> = {}, snapshot: Record<string, unknown> = {}): SaleServiceSnapshotInput => ({
  service_title: "Serviço " + channel, service_channel: channel,
  source_snapshot: { quantity: 1, unitPrice: 500, totalAmount: 500, ...snapshot },
  starts_on: "2027-01-01", ends_on: "2027-12-31",
  service_location: "Praça Central, Santa Rosa do Sul", service_scope: "Veiculação", execution_conditions: null, ...extra,
});

test("parâmetros LED: valida o conjunto completo e normaliza decimais", () => {
  const ok = validateLedParameters(LED);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.panelWidthMeters, 3.2);
    assert.equal(ok.value.frequencyUnit, "hour");
  }
});

test("parâmetros LED: rejeita ausentes, zero, fora de faixa e horário igual", () => {
  const bad = validateLedParameters({ ...LED, insertionSeconds: 0, panelWidthMeters: "", operatingEnd: "07:00", maxAdvertisers: 0, frequencyUnit: "mes" });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    for (const key of ["insertionSeconds", "panelWidthMeters", "operatingEnd", "maxAdvertisers", "frequencyUnit"]) assert.ok(bad.errors[key], key);
  }
  assert.equal(validateLedParameters({}).ok, false);
  assert.equal(validateLedParameters(null).ok, false);
});

test("cláusula 2 recebe automaticamente os parâmetros do painel LED", () => {
  const services = servicesFromSaleSnapshots([snap("led_panel", { service_parameters: LED })]);
  const text = buildNumberedServiceClauses(services, { defaultRenewal: renewalRuleText(OWNER_DEFAULT_TERMS), compactSingle: true });
  assert.match(text, /Duração de cada inserção: 10 segundos/);
  assert.match(text, /Frequência de exibição: 6 inserções por hora/);
  assert.match(text, /Horário de funcionamento do painel: 07h00 às 22h00 \(todos os dias\)/);
  assert.match(text, /Dimensões do painel: 3,2 m \(largura\) × 2 m \(altura\); localização: Praça Central, Santa Rosa do Sul/);
  assert.match(text, /Artes incluídas: 2; trocas de arte incluídas: 1/);
  assert.match(text, /Máximo de anunciantes no ciclo de exibição: 12/);
  assert.equal(text, buildNumberedServiceClauses(servicesFromSaleSnapshots([snap("led_panel", { service_parameters: LED })]), { defaultRenewal: renewalRuleText(OWNER_DEFAULT_TERMS), compactSingle: true }), "determinístico");
});

test("LED sem parâmetros: cláusula marca PENDENTE e a conferência bloqueia", () => {
  const entry = snap("led_panel");
  const text = buildNumberedServiceClauses(servicesFromSaleSnapshots([entry]), { compactSingle: true });
  assert.match(text, /Parâmetros de veiculação do painel: PENDENTE/);
  const preview = buildCommercialContractPreview({
    reference: "V-1", clientName: "Cliente", amount: 500, mode: "combined",
    services: [{ ...entry, item_ordinal: 0 }],
  });
  assert.ok(preview.missing.some((m) => /Duração de cada inserção/.test(m)));
  const withParams = buildCommercialContractPreview({
    reference: "V-1", clientName: "Cliente", amount: 500, mode: "combined",
    services: [{ ...entry, item_ordinal: 0, service_parameters: LED }],
  });
  assert.equal(withParams.missing.length, 0);
  assert.match(withParams.documents[0].text, /Máximo de anunciantes no ciclo de exibição: 12/);
  assert.equal(ledParameterLines(validateLedParameters(LED).ok ? (validateLedParameters(LED) as { ok: true; value: never }).value : (null as never)).length, 6);
});

test("renovação automática só vale para serviços recorrentes", () => {
  assert.equal(isRecurringService("led_panel"), true);
  assert.equal(isRecurringService("social_media"), true);
  assert.equal(isRecurringService("led_panel", "single"), false, "periodicidade única prevalece");
  assert.equal(isRecurringService("newspaper"), false);
  assert.equal(isRecurringService("website"), false);
  assert.equal(isRecurringService("equipment_rental", "monthly"), false);
  assert.equal(isRecurringService("other", "monthly"), true);

  const defaultRenewal = renewalRuleText(OWNER_DEFAULT_TERMS);
  const text = buildNumberedServiceClauses(servicesFromSaleSnapshots([
    snap("led_panel", { service_parameters: LED }), snap("newspaper"), snap("equipment_rental"),
  ]), { defaultRenewal });
  const lines = text.split("\n").filter((l) => l.startsWith("Renovação:"));
  assert.equal(lines.length, 3);
  assert.match(lines[0], /renova-se automaticamente, por prazo indeterminado/);
  assert.match(lines[1], /Sem renovação automática/);
  assert.match(lines[2], /Sem renovação automática/);
});

test("regra_renovacao do documento: todos, nenhum ou misto", () => {
  const terms = { autoRenewal: true, cancellationNoticeDays: 0 };
  assert.match(renewalRuleForServices(terms, [true, true]), /^Ao término do período inicial/);
  assert.match(renewalRuleForServices(terms, [false, false]), /^Não há renovação automática/);
  const mixed = renewalRuleForServices(terms, [true, false]);
  assert.match(mixed, /somente aos serviços recorrentes/);
  assert.match(mixed, /Os demais serviços não se renovam automaticamente/);
  assert.match(renewalRuleForServices({ autoRenewal: false, cancellationNoticeDays: 30 }, [true]), /^Não há renovação automática/);
});

test("aceite de continuidade: texto determinístico, só com serviço recorrente e renovação ativa", () => {
  const led = { service_channel: "led_panel", source_snapshot: {} };
  const rental = { service_channel: "equipment_rental", source_snapshot: {} };
  const statement = buildContinuityStatement(OWNER_DEFAULT_TERMS, [led]);
  assert.ok(statement);
  assert.match(statement.text, /aceito expressamente as condições de continuidade dos serviços deste contrato/);
  assert.match(statement.text, /aviso prévio de 0 \(zero\) dia/);
  assert.match(statement.sha256, /^[0-9a-f]{64}$/);
  assert.equal(statement.sha256, buildContinuityStatement(OWNER_DEFAULT_TERMS, [led])!.sha256);
  assert.match(buildContinuityStatement(OWNER_DEFAULT_TERMS, [led, rental])!.text, /serviços recorrentes identificados como tal na cláusula 2/);
  assert.equal(buildContinuityStatement(OWNER_DEFAULT_TERMS, [rental]), null);
  assert.equal(buildContinuityStatement({ autoRenewal: false, cancellationNoticeDays: 30 }, [led]), null);
  assert.equal(buildContinuityStatement(null, [led]), null);
});

test("comprovante registra o aceite de continuidade somente quando aplicável", () => {
  const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
  const base = {
    signerName: "Fulano", signerEmail: "f@example.com", documentName: "Doc", contractNumber: "1", signedAt: "2027-01-01T12:00:00Z",
    originalSha256: "a".repeat(64), invitationId: "inv", jpegBytes: jpeg, jpegWidth: 1, jpegHeight: 1,
  };
  const without = buildSignatureReceiptPdf(base).toString("latin1");
  const withContinuity = buildSignatureReceiptPdf({ ...base, continuity: { statementSha256: "b".repeat(64), cancellationNoticeDays: 0 } }).toString("latin1");
  assert.ok(!without.includes("continuidade"));
  assert.ok(withContinuity.includes("Aceite expresso das condicoes de continuidade: SIM"));
  assert.ok(withContinuity.includes("b".repeat(64)));
});

test("ação de assinatura exige e grava o aceite; texto vem do servidor", () => {
  const actions = read("apps/sistema/src/app/assinar-contrato-comercial/actions.ts");
  assert.match(actions, /continuityStatementForInvitation\(invite\)/);
  assert.match(actions, /input\.continuityAccepted!==true/);
  assert.match(actions, /continuityAcceptance:continuity\?\{accepted:true/);
  assert.match(actions, /consentVersion:"commercial-v1"/, "versão de consentimento preservada (check do banco)");
});

test("migration dos parâmetros LED: coluna, constraint e gatilho independente da aplicação", () => {
  const sql = read("supabase/migrations/20261217100000_led_panel_service_parameters.sql");
  assert.match(sql, /add column if not exists service_parameters jsonb not null default '\{\}'/);
  assert.match(sql, /jsonb_typeof\(service_parameters\) = 'object'/);
  assert.match(sql, /commercial_led_parameters_review_guard/);
  assert.match(sql, /service_channel = 'led_panel'/);
  assert.ok(!/drop table|delete from|truncate/i.test(sql));
});

test("entrega automática: agendamento preparado e INATIVO, sem segredo, sem duplicidade", () => {
  const sql = read("supabase/migrations/20261217110000_signature_delivery_schedule_prepared.sql");
  assert.match(sql, /perform cron\.alter_job\(v_job, active := false\)/);
  assert.match(sql, /vault\.decrypted_secrets/);
  assert.ok(!/Bearer [A-Za-z0-9]{20,}/.test(sql), "nenhum segredo na migration");
  assert.match(sql, /status = 'failed'[\s\S]*attempts </);
  assert.ok(!/status\s*=\s*'uncertain'[\s\S]{0,80}'pending'/.test(sql), "uncertain nunca volta à fila");
  const outbox = read("supabase/migrations/20261122240000_signature_final_delivery_outbox.sql");
  assert.match(outbox, /create unique index contract_signature_delivery_per_invitation/);
  assert.match(outbox, /skip locked/i);
  const route = read("apps/sistema/src/app/api/cron/contract-signatures/route.ts");
  assert.match(route, /signatureDeliveryEnabled\(\)/);
  assert.match(route, /requeue_failed_contract_signature_deliveries/);
  const vercel = read("apps/sistema/vercel.json");
  assert.ok(!/contract-signatures/.test(vercel), "nenhum cron Vercel criado");
});

test("checklist de entrega informa apenas nomes e presença", () => {
  const empty = signatureDeliveryReadiness({});
  assert.equal(empty.ready, false);
  assert.equal(empty.enabledFlag, false);
  const full = signatureDeliveryReadiness({
    CRON_SECRET: "x", BREVO_API_KEY: "x", SIGNATURE_EMAIL_FROM: "x", SIGNATURE_VERIFICATION_SECRET: "x", SIGNATURE_VERIFICATION_BASE_URL: "https://e.com",
  });
  assert.equal(full.ready, true);
  assert.equal(full.enabledFlag, false, "pronto não significa ativado");
  assert.ok(!JSON.stringify(full).includes("https://e.com"));
});

test("natureza explícita por serviço prevalece sobre a inferência; renovação pode ser desativada por serviço", () => {
  const defaultRenewal = renewalRuleText(OWNER_DEFAULT_TERMS);
  const lines = (entry: SaleServiceSnapshotInput) =>
    buildNumberedServiceClauses(servicesFromSaleSnapshots([entry]), { defaultRenewal, compactSingle: true });
  // LED marcado como veiculação única: não renova, mesmo sendo canal "contínuo"
  const ledSingle = lines(snap("led_panel", { service_parameters: LED, service_recurrence: "single" }));
  assert.match(ledSingle, /Natureza do serviço: veiculação única/);
  assert.match(ledSingle, /Renovação: Sem renovação automática/);
  // jornal marcado como recorrente: renova
  const paperRecurring = lines(snap("newspaper", { service_recurrence: "recurring" }));
  assert.match(paperRecurring, /Natureza do serviço: recorrente/);
  assert.match(paperRecurring, /Renovação: Ao término do período inicial/);
  // locação explicitamente recorrente
  assert.match(lines(snap("equipment_rental", { service_recurrence: "recurring" })), /Renovação: Ao término do período inicial/);
  // recorrente com renovação desativada
  const off = lines(snap("led_panel", { service_parameters: LED, service_recurrence: "recurring", auto_renewal_enabled: false }));
  assert.match(off, /renovação automática desativada para este serviço/);
  assert.match(off, /Renovação: Sem renovação automática/);
  // sem classificação (dados antigos): inferência preservada, sem linha de natureza
  assert.doesNotMatch(lines(snap("led_panel", { service_parameters: LED })), /Natureza do serviço/);
});

test("aceite de continuidade e regra do documento seguem a classificação explícita", () => {
  const led = (extra: object) => ({ service_channel: "led_panel", source_snapshot: {}, ...extra });
  assert.equal(buildContinuityStatement(OWNER_DEFAULT_TERMS, [led({ service_recurrence: "single" })]), null);
  assert.equal(buildContinuityStatement(OWNER_DEFAULT_TERMS, [led({ service_recurrence: "recurring", auto_renewal_enabled: false })]), null);
  assert.ok(buildContinuityStatement(OWNER_DEFAULT_TERMS, [{ service_channel: "newspaper", source_snapshot: {}, service_recurrence: "recurring" }]));
});

test("conferência exige a natureza do serviço quando o banco devolve nulo; fixtures antigas continuam válidas", () => {
  const base = { ...snap("newspaper"), item_ordinal: 0 };
  const run = (extra: object) => buildCommercialContractPreview({ reference: "V", clientName: "C", amount: 500, mode: "combined", services: [{ ...base, ...extra }] as never }).missing;
  assert.ok(run({ service_recurrence: null }).some((m) => /recorrente ou de veiculação única/.test(m)));
  assert.equal(run({ service_recurrence: "single" }).length, 0);
  assert.equal(run({}).length, 0);
});

test("migration: natureza explícita obrigatória na revisão e reversível", () => {
  const sql = read("supabase/migrations/20261217100000_led_panel_service_parameters.sql");
  assert.match(sql, /add column if not exists service_recurrence text/);
  assert.match(sql, /auto_renewal_enabled boolean not null default true/);
  assert.match(sql, /s\.service_recurrence is null/);
  const rb = read("supabase/rollback/20261217100000_led_panel_service_parameters.rollback.sql");
  assert.match(rb, /drop column if exists service_recurrence/);
  assert.match(rb, /drop column if exists auto_renewal_enabled/);
});
