// Comparação SOMENTE LEITURA entre uma matéria já importada (banco novo) e a
// versão atual dela no site legado (04/12/2026). Nunca decide sobrescrever
// nada: só classifica para o relatório humano de divergências. O importador
// continua sem tocar matérias existentes (sync-recent.mjs, sem
// --reconcile-existing).
import { recomputeBodyTextFromHtml } from "./sanitize.mjs";

// Margem entre a importação e o último updated_at da matéria para considerar
// "possível edição no nosso sistema" (a própria importação grava a matéria e
// os vínculos de imagem em sequência, em segundos).
const EDIT_MARGIN_MS = 10 * 60 * 1000;

export function normalizeText(value) {
  return (value ?? "")
    .normalize("NFC")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function bodyText(html) {
  return normalizeText(recomputeBodyTextFromHtml(html ?? "").bodyTextFull);
}

/**
 * @param {object} p
 * @param {object} p.db           { title, subtitle, body, published_at, updated_at }
 * @param {string|null} p.storedHash   article_external_sources.source_hash
 * @param {string|null} p.importedAt   article_external_sources.imported_at
 * @param {string} p.siteHash     sourceHash() calculado agora com a página atual
 * @param {object} p.detail       parseArticlePage() da página atual
 * @param {string|null} p.sitePublishedAtIso  toPublishedAtIso() da data atual do site
 * @param {number} p.siteImageCount   imagens que o importador vincularia (capa + galeria)
 * @param {number} p.linkedImageCount vínculos em article_media hoje
 */
export function compareExistingWithSource(p) {
  const fields = [];
  if (normalizeText(p.db.title) !== normalizeText(p.detail.title)) fields.push("título");
  if (normalizeText(p.db.subtitle) !== normalizeText(p.detail.subtitle)) fields.push("subtítulo");
  if (bodyText(p.db.body) !== bodyText(p.detail.bodyHtml)) fields.push("conteúdo");
  if (p.sitePublishedAtIso && p.db.published_at && new Date(p.db.published_at).getTime() !== new Date(p.sitePublishedAtIso).getTime()) {
    fields.push("data de publicação");
  }

  const siteChanged = Boolean(p.storedHash) && p.storedHash !== p.siteHash;
  const editedInSystem = Boolean(p.importedAt && p.db.updated_at)
    && new Date(p.db.updated_at).getTime() - new Date(p.importedAt).getTime() > EDIT_MARGIN_MS;
  const missingImages = Math.max(0, p.siteImageCount - p.linkedImageCount);

  let kind;
  if (fields.length === 0 && !siteChanged) kind = "identica";
  else if (siteChanged && editedInSystem) kind = "alterada_nos_dois";
  else if (siteChanged) kind = "alterada_no_site";
  else if (editedInSystem || fields.length > 0) kind = "editada_no_sistema";
  else kind = "identica";

  return { kind, fields, siteChanged, editedInSystem, missingImages };
}

export const DIVERGENCE_LABELS = {
  identica: "idêntica ao site",
  alterada_no_site: "alterada no site de origem depois da importação",
  editada_no_sistema: "editada no nosso sistema (preservada)",
  alterada_nos_dois: "alterada no site E editada no sistema (preservada; revisão humana)",
};
