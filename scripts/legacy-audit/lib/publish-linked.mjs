// Publicação de matéria JÁ EXISTENTE (capturada do PDF) que corresponde com segurança a uma publicação do site antigo
// — regra definitiva do proprietário (01/12/2026): reaproveitar o registro da equipe e publicá-lo com a data e o
// horário ORIGINAIS do site antigo, sem criar uma segunda matéria.
//
// Nunca é publicação automática de "qualquer" matéria do PDF: só publica quando TODAS as condições valem —
//   - a matéria tem fonte do legado registrada como vínculo confirmado (raw_metadata.linkedToExisting = "pdf");
//   - continua rascunho (draft), sem agendamento e sem data de publicação própria;
//   - não foi editada depois do vínculo (updated_at <= imported_at da fonte) — havendo edição/mudança posterior, a
//     decisão da equipe prevalece e o registro vai para revisão;
//   - tem capa (a regra de complementação já garantiu as fotos).
// Preserva título, subtítulo, texto, edição e página, capa, legendas, créditos e ordem. Só preenche editoria e
// localidade quando estão VAZIAS (o sistema exige as duas para publicar), com a mesma regra da importação do legado:
// editoria pela categoria do site antigo e localidade "geral". notification_mode e urgente não são tocados (o padrão
// 'none' faz o gatilho de push ignorar) e nenhum destaque é criado. A gravação é condicional (idempotente).
import { CATEGORY_TO_SECTION_SLUG } from "./batches.mjs";
import { resolveSectionId, resolveGeralLocalityId } from "./importer.mjs";
import { PROVIDER } from "./identity.mjs";

export function publishBlockers(article, source, coverCount) {
  const blockers = [];
  if (!source) blockers.push("sem fonte do legado vinculada");
  else if (source.raw_metadata?.linkedToExisting !== "pdf") blockers.push("fonte não é um vínculo confirmado com matéria do PDF");
  if (article.origin !== "pdf") blockers.push(`origem ${article.origin} (só matérias do PDF)`);
  if (article.status !== "draft") blockers.push(`situação atual "${article.status}" (decisão da equipe prevalece)`);
  if (article.scheduled_at) blockers.push("agendada pela equipe");
  if (article.published_at) blockers.push("já tem data de publicação própria");
  if (source?.imported_at && article.updated_at && new Date(article.updated_at) > new Date(source.imported_at)) {
    blockers.push("editada depois do vínculo com o site antigo");
  }
  if (!source?.original_published_at) blockers.push("sem data original do site antigo");
  if (!coverCount) blockers.push("sem capa");
  return blockers;
}

/**
 * Publica UMA matéria do PDF vinculada. Retorna { published, blockers, fields }.
 * `dryRun`: só avalia. Gravação condicional: se outra pessoa mudou a matéria no meio, nada é alterado.
 */
export async function publishLinkedPdfArticle(sb, articleId, { dryRun = true, sectionCache = new Map(), localityId = null, log = () => {} } = {}) {
  const { data: article, error: aErr } = await sb.from("articles")
    .select("id, origin, status, title, scheduled_at, published_at, updated_at, section_id, locality_id, notification_mode, urgent")
    .eq("id", articleId).maybeSingle();
  if (aErr) throw aErr;
  if (!article) return { published: false, blockers: ["matéria não encontrada"] };
  const { data: source, error: sErr } = await sb.from("article_external_sources")
    .select("id, original_published_at, original_category, imported_at, raw_metadata")
    .eq("provider", PROVIDER).eq("article_id", articleId).maybeSingle();
  if (sErr) throw sErr;
  const { count: coverCount, error: cErr } = await sb.from("article_media").select("id", { count: "exact", head: true })
    .eq("article_id", articleId).eq("role", "cover");
  if (cErr) throw cErr;

  if (article.status === "published" && source?.raw_metadata?.publishedByMigration) {
    return { published: false, alreadyPublished: true, blockers: [] }; // execução anterior já publicou (idempotência)
  }
  const blockers = publishBlockers(article, source, coverCount);
  if (blockers.length) return { published: false, blockers };

  const changes = { status: "published", published_at: source.original_published_at };
  const fields = ["status", "published_at"];
  if (!article.section_id) {
    const slug = CATEGORY_TO_SECTION_SLUG[source.original_category];
    if (!slug) return { published: false, blockers: [`categoria do site antigo sem editoria mapeada: ${source.original_category}`] };
    changes.section_id = await resolveSectionId(sb, slug, sectionCache);
    fields.push(`section_id (${slug})`);
  }
  if (!article.locality_id) {
    changes.locality_id = localityId ?? await resolveGeralLocalityId(sb);
    fields.push("locality_id (geral)");
  }
  if (dryRun) return { published: false, wouldPublish: true, blockers: [], fields, publishedAt: source.original_published_at };

  // Condicional: só grava se a matéria continua exatamente no estado avaliado.
  const { data: updated, error: uErr } = await sb.from("articles").update(changes)
    .eq("id", articleId).eq("status", "draft").is("scheduled_at", null).is("published_at", null).eq("updated_at", article.updated_at)
    .select("id, status, published_at");
  if (uErr) throw uErr;
  if (!updated?.length) return { published: false, blockers: ["a matéria mudou durante a execução (nada alterado)"] };

  const { error: mErr } = await sb.from("article_external_sources")
    .update({ raw_metadata: { ...source.raw_metadata, publishedByMigration: true, publishedByMigrationAt: new Date().toISOString() } })
    .eq("id", source.id);
  if (mErr) throw mErr;
  const { error: auditErr } = await sb.from("audit_events").insert({
    user_id: null, entity_type: "articles", entity_id: articleId, action: "publish",
    metadata: { via: "migração do site antigo (matéria do PDF vinculada)", originalPublishedAt: source.original_published_at, fields },
  });
  if (auditErr) log(`    [aviso] auditoria não registrada para ${articleId}: ${auditErr.message}`);
  return { published: true, blockers: [], fields, publishedAt: source.original_published_at };
}
