import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SOCIAL_SCHEDULE_MAX_DAYS,
  canChangeScheduled,
  isScheduledForLater,
  shouldWatchSocialRow,
  validateSocialSchedule,
} from "../src/lib/social/socialSchedule";

/** 05/12/2026: agendamento por rede (Instagram), edição, antecipação e cancelamento; consumo controlado. */
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const igActions = read("../src/app/sistema/editorial/materias/instagramActions.ts");
const socialActions = read("../src/app/sistema/editorial/materias/socialActions.ts");
const igPanel = read("../src/features/editorial/InstagramSharePanel.tsx");
const fbPanel = read("../src/features/editorial/SocialSharePanel.tsx");
const migration = read("../../../supabase/migrations/20261210100000_social_scheduling_instagram_advance.sql");
const rollback = read("../../../supabase/rollback/20261210100000_social_scheduling_instagram_advance.rollback.sql");

const NOW = Date.parse("2026-12-05T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

test("horário: entre 2 min e 60 dias, nunca antes da publicação da matéria", () => {
  assert.match(validateSocialSchedule("", NOW) ?? "", /Informe a data/);
  assert.match(validateSocialSchedule(iso(NOW + 60_000), NOW) ?? "", /futuras/);
  assert.equal(validateSocialSchedule(iso(NOW + 3 * 60_000), NOW), null);
  assert.equal(validateSocialSchedule(iso(NOW + SOCIAL_SCHEDULE_MAX_DAYS * 86_400_000 - 60_000), NOW), null);
  assert.match(validateSocialSchedule(iso(NOW + (SOCIAL_SCHEDULE_MAX_DAYS + 1) * 86_400_000), NOW) ?? "", /60 dias/);
  assert.match(validateSocialSchedule(iso(NOW + 30 * 60_000), NOW, iso(NOW + 60 * 60_000)) ?? "", /antes da publicação/);
  assert.equal(validateSocialSchedule(iso(NOW + 90 * 60_000), NOW, iso(NOW + 60 * 60_000)), null);
});

test("estado: programado para depois, alterável, e o que a tela acompanha", () => {
  const later = { status: "scheduled" as const, mode: "scheduled" as const, scheduled_for: iso(NOW + 3_600_000) };
  const due = { ...later, scheduled_for: iso(NOW - 60_000) };
  const now = { status: "scheduled" as const, mode: "manual" as const, scheduled_for: null };
  const processing = { status: "processing" as const, mode: "scheduled" as const, scheduled_for: iso(NOW - 60_000) };
  assert.equal(isScheduledForLater(later, NOW), true);
  assert.equal(isScheduledForLater(due, NOW), false);
  assert.equal(isScheduledForLater(now, NOW), false);
  assert.equal(canChangeScheduled(later), true);
  assert.equal(canChangeScheduled(due), true, "o banco ainda permite enquanto não começou");
  assert.equal(canChangeScheduled(now), false);
  assert.equal(canChangeScheduled(processing), false);
  // Consumo: programado para depois NÃO é acompanhado; fila para agora e processamento sim.
  assert.equal(shouldWatchSocialRow(later, NOW), false);
  assert.equal(shouldWatchSocialRow(due, NOW), true);
  assert.equal(shouldWatchSocialRow(now, NOW), true);
  assert.equal(shouldWatchSocialRow(processing, NOW), true);
  assert.equal(shouldWatchSocialRow({ status: "published", mode: "manual", scheduled_for: null }, NOW), false);
  assert.equal(shouldWatchSocialRow(null, NOW), false);
});

test("ação do Instagram: \"agora\" chama o banco como a versão publicada; agendar envia modo e horário", () => {
  const request = igActions.slice(igActions.indexOf("export async function requestInstagramShare"), igActions.indexOf("export async function cancelInstagramShare"));
  assert.match(request, /\.\.\.\(mode === "scheduled" \? \{ p_mode: "scheduled", p_scheduled_for: scheduledFor \} : \{\}\)/);
  assert.match(request, /validateSocialSchedule\(input\.scheduledFor, Date\.now\(\)\)/);
  assert.match(request, /if \(mode === "scheduled"\) return \{ ok: true, message:/, "programado não devolve publicationId (sem acompanhamento)");
  const cancel = igActions.slice(igActions.indexOf("export async function cancelInstagramShare"));
  assert.match(cancel, /checkModuleAction\("editorial", "instagram_publicar"\)/);
  assert.match(cancel, /rpc\("cancel_social_publication"/);
});

test("antecipar: permissão da rede; Facebook dispara a rodada, Instagram devolve o id para acompanhar", () => {
  const advance = socialActions.slice(socialActions.indexOf("export async function advanceSocialShare"), socialActions.indexOf("export async function retrySocialShare"));
  assert.match(advance, /network === "instagram" \? "instagram_publicar" : "facebook_publicar"/);
  assert.match(advance, /rpc\("advance_social_publication", \{ p_id: id \}\)/);
  assert.match(advance, /if \(network === "facebook"\) \{\s*kickSocialPublicationsAfterResponse\(\);/);
  assert.match(advance, /publicationId: id/);
});

test("painel do Instagram: quando publicar, edição do programado, antecipar, cancelar; sem acompanhar o futuro", () => {
  assert.match(igPanel, /shouldWatchSocialRow\(active, Date\.now\(\)\)/);
  assert.match(igPanel, /Em data e horário/);
  assert.match(igPanel, /Salvar alterações/);
  assert.match(igPanel, /advanceSocialShare\(row\.id, article\.id, "instagram"\)/);
  assert.match(igPanel, /cancelInstagramShare\(row\.id, article\.id\)/);
  assert.match(igPanel, /scheduledActive\?\.preview\?\.selectedMediaIds/, "edição reabre com as fotos escolhidas antes");
  assert.doesNotMatch(igPanel, /setInterval/);
});

test("painel do Facebook: só acrescenta \"Compartilhar agora\" ao programado (homologação intacta)", () => {
  assert.match(fbPanel, /advanceSocialShare\(row\.id, article\.id, "facebook"\)/);
  assert.match(fbPanel, /active\.mode === "scheduled" && article\.status === "published"/);
});

test("migration: Facebook intocado, uma assinatura do pedido, vigia e acionador só para vencidos", () => {
  assert.doesNotMatch(migration, /create or replace function public\.request_social_publication\(/);
  assert.doesNotMatch(migration, /create or replace function public\.(claim|finish|retry)_social_publication/);
  assert.doesNotMatch(migration, /invoke_social_publications_cron|facebook_enabled\s*=|cron\.alter_job/);
  assert.match(migration, /drop function if exists public\.request_instagram_publication\(uuid, text, uuid, jsonb, boolean\);/);
  assert.equal((migration.match(/\(sp\.scheduled_for is null or sp\.scheduled_for <= now\(\)\)/g) ?? []).length, 2, "reserva e acionador");
  assert.match(migration, /or \(scheduled_for is not null and scheduled_for <= now\(\)\)/);
  assert.match(migration, /p_scheduled_for > now\(\) \+ interval '60 days'/);
  assert.match(migration, /not \(v_active\.progress \? 'steps'\)/);
  assert.match(rollback, /raise exception 'Há pedido do Instagram programado ativo/);
  assert.match(rollback, /drop function if exists public\.advance_social_publication\(uuid\);/);
});
