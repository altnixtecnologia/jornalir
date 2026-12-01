import test from "node:test";
import assert from "node:assert/strict";
import { isSameText, matchLegacyAgainstExisting, prepareExisting, referenceDateIso } from "./existing-match.mjs";

const body = (extra = "") =>
  `<p>A Prefeitura de Passo de Torres inaugurou nesta segunda-feira o Centro Municipal de Atendimento Educacional
  Especializado, com investimento de quatrocentos mil reais, atendendo cinquenta alunos com acompanhamento
  pedagógico, psicológico e fonoaudiológico. A secretária Mariana Becker destacou a parceria com o governo
  estadual e a contratação de novos profissionais especializados. ${extra}</p>`;

const pdfRow = (overrides = {}) => ({
  id: "pdf-1", origin: "pdf", status: "draft", slug: "s", created_at: "2026-11-12T10:00:00Z", published_at: null,
  edition_date: "2026-11-12", edition_number: 777,
  title: "EDUCAÇÃO DE PASSO DE TORRES INAUGURA CENTRO DE ATENDIMENTO E DESENVOLVIMENTO",
  body: body(), ...overrides,
});

test("data de referência: edição impressa > publicação > cadastro (a equipe pode publicar dias depois)", () => {
  assert.equal(referenceDateIso({ published_at: "2026-11-16T20:06:00Z", edition_date: "2026-11-05", created_at: "2026-11-16" }), "2026-11-05");
  assert.equal(referenceDateIso({ published_at: "2026-11-03T10:00:00Z", edition_date: null, created_at: "2026-11-08" }), "2026-11-03");
  assert.equal(referenceDateIso({ published_at: null, edition_date: "2026-11-05", created_at: "2026-11-08T00:00:00Z" }), "2026-11-05");
  assert.equal(referenceDateIso({ created_at: "2026-11-08T00:00:00Z" }), "2026-11-08");
});

test("PDF: mesmo título (ajustado) e mesmo conteúdo dentro da janela → confirmada (complementa, não duplica)", () => {
  const existing = prepareExisting([pdfRow()]);
  const m = matchLegacyAgainstExisting({ title: "Educação de Passo de Torres inaugura Centro de Atendimento", dateIso: "2026-11-09", bodyText: body("Texto do site antigo.") }, existing);
  assert.equal(m?.verdict, "confirmed");
  assert.equal(m.existing.id, "pdf-1");
});

test("mesmo assunto com conteúdo diferente (outra notícia) nunca é confirmada", () => {
  const existing = prepareExisting([pdfRow()]);
  const other = "<p>Campeonato municipal de futebol de Mampituba teve rodada decisiva com goleada do time da Vila, artilheiro Carlos Andrade marcou três gols e a final será disputada no domingo no estádio municipal.</p>";
  const m = matchLegacyAgainstExisting({ title: "Educação de Passo de Torres inaugura Centro de Atendimento", dateIso: "2026-11-09", bodyText: other }, existing);
  assert.notEqual(m?.verdict, "confirmed");
  assert.equal(m?.verdict, "doubtful", "título igual sem conteúdo = duvidosa (revisão humana)");
});

test("fora da janela de datas não corresponde (matéria antiga com título parecido)", () => {
  const existing = prepareExisting([pdfRow()]);
  assert.equal(matchLegacyAgainstExisting({ title: "Educação de Passo de Torres inaugura Centro de Atendimento", dateIso: "2026-09-01", bodyText: body() }, existing), null);
});

test("manual usa janela curta (4 dias); PDF usa a da edição (10 dias)", () => {
  const manual = prepareExisting([pdfRow({ id: "m-1", origin: "manual", published_at: "2026-11-01T12:00:00Z", edition_date: null, edition_number: null })]);
  assert.equal(matchLegacyAgainstExisting({ title: pdfRow().title, dateIso: "2026-11-08", bodyText: body() }, manual), null);
  const pdf = prepareExisting([pdfRow()]);
  assert.equal(matchLegacyAgainstExisting({ title: pdfRow().title, dateIso: "2026-11-03", bodyText: body() }, pdf)?.verdict, "confirmed");
});

test("texto curto do legado não 'cabe' num texto longo de outro assunto", () => {
  const existing = prepareExisting([pdfRow()]);
  const m = matchLegacyAgainstExisting({ title: "Nota curta", dateIso: "2026-11-10", bodyText: "Prefeitura inaugurou centro." }, existing);
  assert.equal(m, null);
});

test("texto idêntico com título reescrito na captura do PDF → confirmada", () => {
  const existing = prepareExisting([pdfRow({ title: "PREFEITO EM EXERCÍCIO DESTACA OBRAS E AÇÕES" })]);
  const m = matchLegacyAgainstExisting({ title: "Ismael Sant'Ana destaca obras durante 14 dias", dateIso: "2026-11-12", bodyText: body() }, existing);
  assert.equal(m?.verdict, "confirmed");
  assert.equal(m.signals.identicalText, true);
});

test("repetição na origem: mesmo título e mesmo texto; coluna recorrente (mesmo título, outro texto) não é repetição", () => {
  assert.equal(isSameText("Polo da UCS em Torres tem nova coordenadora", body(), "POLO DA UCS EM TORRES TEM NOVA COORDENADORA", body()), true);
  const otherWeek = "<p>Nesta semana a coluna trata da coleta seletiva, reciclagem de plásticos, compostagem doméstica, economia de água nas residências, preservação das nascentes do rio Mampituba e plantio de mudas nativas nas escolas.</p>";
  assert.equal(isSameText("O papo é meio ambiente", body(), "O PAPO É MEIO AMBIENTE", otherWeek), false);
});

test("matéria do PDF publicada pela equipe dias depois ainda corresponde pela data da edição", () => {
  const existing = prepareExisting([pdfRow({ status: "published", published_at: "2026-11-16T20:06:00Z", edition_date: "2026-11-05" })]);
  assert.equal(matchLegacyAgainstExisting({ title: pdfRow().title, dateIso: "2026-11-04", bodyText: body() }, existing)?.verdict, "confirmed");
});
