import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatSocialDateTime, socialPublishSummary } from "../src/lib/social/socialPublicationState";
import type { SocialPublicationRow } from "../src/lib/social/socialTypes";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function row(partial: Partial<SocialPublicationRow & { requested_by_name: string | null }>): SocialPublicationRow & { requested_by_name?: string | null } {
  return {
    id: "r", article_id: "a", network: "facebook", mode: "manual", status: "published", message: "", scheduled_for: null, link_url: null,
    link_override: null, homologation: false, republish_of: null, requested_by: "u", attempts: 1, next_attempt_at: null,
    external_post_id: null, external_url: null, shared_at: null, error_kind: null, last_error: null,
    created_at: "2026-12-03T10:00:00Z", updated_at: "2026-12-03T10:00:00Z", ...partial,
  };
}

test("data e hora no formato DD/MM/AAAA HH:MMh, horário de Brasília", () => {
  assert.equal(formatSocialDateTime("2026-12-03T17:35:00Z"), "03/12/2026 14:35h");
  assert.equal(formatSocialDateTime("2026-12-04T02:05:00Z"), "03/12/2026 23:05h", "virada de dia em UTC continua no dia de Brasília");
  assert.equal(formatSocialDateTime("2027-01-01T03:00:00Z"), "01/01/2027 00:00h");
  assert.equal(formatSocialDateTime(null), "");
});

test("resumo: situação do pedido mais recente + última postagem BEM-SUCEDIDA e quem pediu", () => {
  const history = [
    row({ id: "3", status: "failed", last_error: "Token inválido", requested_by_name: "Maria", updated_at: "2026-12-03T20:00:00Z" }),
    row({ id: "2", status: "published", republish_of: "1", shared_at: "2026-12-03T17:35:00Z", requested_by_name: "João", external_url: "https://www.instagram.com/p/x/" }),
    row({ id: "1", status: "published", shared_at: "2026-12-02T12:00:00Z", requested_by_name: "Ana" }),
  ];
  assert.deepEqual(socialPublishSummary(history), {
    latestStatus: "failed", lastSharedAt: "03/12/2026 14:35h", lastSharedBy: "João", lastSharedUrl: "https://www.instagram.com/p/x/",
  });
  assert.deepEqual(socialPublishSummary([]), { latestStatus: null, lastSharedAt: null, lastSharedBy: null, lastSharedUrl: null });
  // Sem nome conhecido: nada é inventado.
  assert.equal(socialPublishSummary([row({ shared_at: "2026-12-03T17:35:00Z", requested_by_name: null })]).lastSharedBy, null);
});

test("interface: só dois botões na seção; tudo dentro dos modais; nenhum dado novo carregado no navegador", () => {
  const panel = read("../src/features/editorial/SocialSharePanel.tsx");
  const main = panel.slice(panel.indexOf("export function SocialSharePanel("));
  assert.match(main, /Postar no Facebook/);
  assert.match(main, /Postar no Instagram/);
  assert.match(main, /<SocialNetworkModal open=\{open === "facebook"\}[\s\S]*<FacebookShareContent \{\.\.\.props\} \/>/);
  assert.match(main, /<SocialNetworkModal open=\{open === "instagram"\}[\s\S]*<InstagramSharePanel [^>]*inModal \/>/);
  assert.match(main, /socialPublishSummary\(history\)/);
  assert.match(main, /socialPublishSummary\(instagram\.history\)/);
  assert.doesNotMatch(panel, /\.from\(|fetch\(|setInterval/, "sem consultas nem polling no componente");
  // Lógica de compartilhamento do Facebook inalterada (mesmas chamadas)
  assert.match(panel, /await requestSocialShare\(\{\n\s+articleId: article\.id, mode, message, scheduledFor: iso, requestKey, confirmRepublish,\n\s+photoMediaIds: photoKind \? picked : undefined,\n\s+\}\)/);
  assert.match(panel, /retrySocialShare\(row\.id, article\.id, confirmNotPublished\)/);
  // Histórico completo nos modais: usuário, data/hora, situação, link, republicação e motivo da falha
  for (const source of [panel, read("../src/features/editorial/InstagramSharePanel.tsx")]) {
    assert.match(source, /row\.requested_by_name \?\? "—"/);
    assert.match(source, /formatSocialDateTime\(row\.shared_at \?\? row\.updated_at\)/);
    assert.match(source, /row\.republish_of \? <span className="social-history-tag">Republicação<\/span>/);
    assert.match(source, /row\.external_url \? <a href=\{row\.external_url\}/);
    assert.match(source, /row\.last_error \? <span className="social-history-error">/);
  }
  const modal = read("../src/features/editorial/SocialNetworkModal.tsx");
  assert.match(modal, /dialog\.showModal\(\)/);
  assert.match(modal, /onCancel=\{\(event\) => \{ event\.preventDefault\(\); onClose\(\); \}\}/);
  const data = read("../src/lib/social/socialPanelData.server.ts");
  assert.equal((data.match(/\.limit\(50\)/g) ?? []).length, 2, "histórico completo (até 50) nas duas redes, na mesma consulta de antes");
});
