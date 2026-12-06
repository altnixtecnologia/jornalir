"use client";

import { ADMIN_BEFORE_BACK_EVENT } from "../../lib/adminBackNavigation";
import {
  ARTICLE_LIST_FOCUS_STORAGE_KEY, ARTICLE_LIST_PATH, ARTICLE_LIST_RETURN_STORAGE_PREFIX, articleListHref,
} from "../../lib/editorial/articleListReturn";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type {
  Article,
  ArticleMedia,
  EditorialPlacementType,
  EditorialSection,
  EditorialTextStyle,
  Locality,
  LocalityScope,
  MediaAsset,
  NewspaperEdition,
  NotificationMode,
} from "@ir/types";
import {
  archiveArticle,
  createArticle,
  removeUnpublishedArticle,
  unpublishArticle,
  updateArticle,
} from "../../app/sistema/editorial/materias/actions";
import { notify } from "../../lib/feedback/notify";
import { confirmDialog } from "../../lib/feedback/confirmStore";
import { createLocality } from "../../app/sistema/editorial/localidades/actions";
import type { ArticleFormIntent, ArticleFormPayload } from "./articleFormTypes";
import {
  addGalleryMedia,
  reorderArticleMedia,
  removeCoverMedia,
  removeGalleryMedia,
  replaceMediaAssetAt,
  setCoverMedia,
  setMediaCaption,
  setMediaCredit,
} from "./articleMediaState";
import { ArticleBodyEditor } from "./ArticleBodyEditor";
import { ArticleMediaPicker } from "./ArticleMediaPicker";
import { DestinoEditorial } from "./DestinoEditorial";
import { TextStyleControl } from "./TextStyleControl";
import {
  articleOriginLabels,
  articleStatusLabels,
  editionPageLabel,
  formatDateTime,
  localityScopeLabels,
  notificationLabels,
  placementLabels,
} from "./editorialLabels";
import { DEFAULT_TEXT_STYLE, textStyleToCss } from "./textStyle";
import { UFS } from "./geoStates";
import { fromDatetimeLocalValue, toDatetimeLocalValue } from "../../lib/datetimeLocal";
import { SocialSharePanel, type SocialSharePanelProps } from "./SocialSharePanel";
import { useAuth } from "../../lib/auth/AuthProvider";
import {
  SESSION_ENDING_EVENT,
  browserSessionStore,
  clearSessionDraft,
  readSessionDraft,
  saveSessionDraft,
  type StoredDraft,
} from "../../lib/session/sessionDrafts";

const UNSAVED_CHANGES_MESSAGE =
  "Existem alterações não salvas nesta matéria. Deseja realmente sair sem salvar?";

type ArticleEditorTab = "conteudo" | "imagens" | "publicacao";

/** Somente campos editoriais da matéria (nada financeiro, de cliente ou credencial). */
interface ArticleDraftData {
  title: string; titleStyle: EditorialTextStyle; subtitle: string; subtitleStyle: EditorialTextStyle; body: string;
  sourceUrl: string; sectionId: string; localityId: string; notificationMode: NotificationMode;
  placementType: EditorialPlacementType; pinned: boolean; placementEndsAt: string; scheduledAt: string;
  media: ArticleMedia[]; editionPageNumber: string;
}

interface ArticleFormProps {
  mode: "create" | "edit";
  article?: Article;
  sections: EditorialSection[];
  localities: Locality[];
  mediaAssets: MediaAsset[];
  editions?: NewspaperEdition[];
  initialTab?: ArticleEditorTab;
  initialTitle?: string;
  initialBody?: string;
  pautaId?: string;
  /** Listagem de origem (página, filtros e ordenação), já validada no servidor. Ausente = listagem padrão. */
  listReturnHref?: string;
  /** Seção "Redes sociais" (somente matérias já salvas). */
  social?: Omit<SocialSharePanelProps, "article">;
}

const PLACEMENT_OPTIONS: EditorialPlacementType[] = [
  "none",
  "mainCover",
  "highlightStrip",
  "latestNews",
  "localSpotlight",
];

const NOTIFICATION_OPTIONS: NotificationMode[] = ["none", "normal", "urgent"];

export function ArticleForm({
  mode,
  article,
  sections,
  localities,
  mediaAssets,
  editions = [],
  initialTab = "conteudo",
  initialTitle = "",
  initialBody = "",
  pautaId,
  listReturnHref,
  social,
}: ArticleFormProps): JSX.Element {
  const router = useRouter();
  // Destino do Voltar: a listagem de onde a matéria foi aberta. O contexto vem no link (?lista=) e fica guardado nesta
  // aba do navegador para sobreviver aos redirecionamentos depois de salvar/publicar (que voltam à própria matéria).
  const [listHref, setListHref] = useState(listReturnHref ?? ARTICLE_LIST_PATH);
  useEffect(() => {
    const key = ARTICLE_LIST_RETURN_STORAGE_PREFIX + (article?.id ?? "nova");
    try {
      if (listReturnHref) {
        window.sessionStorage.setItem(key, listReturnHref);
        return;
      }
      const own = window.sessionStorage.getItem(key);
      // Matéria recém-criada: herda o contexto da "nova matéria" uma única vez.
      const justCreated = article ? Date.now() - Date.parse(article.createdAt) < 30 * 60 * 1000 : false;
      const fromNew = !own && justCreated ? window.sessionStorage.getItem(ARTICLE_LIST_RETURN_STORAGE_PREFIX + "nova") : null;
      if (fromNew) window.sessionStorage.removeItem(ARTICLE_LIST_RETURN_STORAGE_PREFIX + "nova");
      const stored = own ?? fromNew;
      if (stored) {
        const safe = articleListHref(stored.startsWith(ARTICLE_LIST_PATH) ? stored.slice(ARTICLE_LIST_PATH.length) : "");
        setListHref(safe);
        if (article) window.sessionStorage.setItem(key, safe);
      }
    } catch {
      // Armazenamento indisponível (modo restrito): usa a listagem padrão.
    }
  }, [article, listReturnHref]);
  const [activeTab, setActiveTab] = useState<ArticleEditorTab>(initialTab);
  const [title, setTitle] = useState(article?.title ?? initialTitle);
  const [titleStyle, setTitleStyle] = useState<EditorialTextStyle>(article?.titleStyle ?? DEFAULT_TEXT_STYLE);
  const [subtitle, setSubtitle] = useState(article?.subtitle ?? "");
  const [subtitleStyle, setSubtitleStyle] = useState<EditorialTextStyle>(
    article?.subtitleStyle ?? DEFAULT_TEXT_STYLE,
  );
  const [body, setBody] = useState(article?.body ?? initialBody);
  const [sourceUrl, setSourceUrl] = useState(article?.sourceUrl ?? "");
  const [sectionId, setSectionId] = useState(article?.sectionId ?? "");
  const [localityId, setLocalityId] = useState(article?.localityId ?? "");
  const [notificationMode, setNotificationMode] = useState<NotificationMode>(
    article?.notificationMode ?? "none",
  );
  const [placementType, setPlacementType] = useState<EditorialPlacementType>(
    article?.placement.type ?? "none",
  );
  const initialPinActive = Boolean(
    article?.placement.pinned &&
      (!article.placement.endsAt || article.placement.endsAt >= new Date().toISOString()),
  );
  const [pinned, setPinned] = useState(initialPinActive);
  const [placementEndsAt, setPlacementEndsAt] = useState(
    initialPinActive ? toDatetimeLocalValue(article?.placement.endsAt) : "",
  );
  const [scheduledAt, setScheduledAt] = useState(toDatetimeLocalValue(article?.scheduledAt));
  const [editionPageNumber, setEditionPageNumber] = useState(article?.editionPageNumber?.toString() ?? "");
  const [media, setMedia] = useState<ArticleMedia[]>(article?.media ?? []);
  const [availableMediaAssets, setAvailableMediaAssets] = useState<MediaAsset[]>(mediaAssets);
  const [pending, startTransition] = useTransition();

  // Abrangência (Fase 49) — lista local para poder adicionar uma nova sem
  // sair da matéria nem recarregar a página (a redação não precisa abrir
  // o módulo Localidades para uma cidade nova).
  const [localityOptions, setLocalityOptions] = useState<Locality[]>(localities);
  const [showNewLocality, setShowNewLocality] = useState(false);
  const [newLocalityName, setNewLocalityName] = useState("");
  const [newLocalityScope, setNewLocalityScope] = useState<LocalityScope>("city");
  const [newLocalityUf, setNewLocalityUf] = useState("");
  const [newLocalityError, setNewLocalityError] = useState<string | null>(null);
  const [creatingLocality, startCreatingLocality] = useTransition();

  function handleCreateLocality(): void {
    setNewLocalityError(null);
    startCreatingLocality(async () => {
      const result = await createLocality({ name: newLocalityName, scope: newLocalityScope, stateCode: newLocalityScope === "city" || newLocalityScope === "state" ? newLocalityUf : null });
      if ("error" in result) {
        setNewLocalityError(result.error);
        return;
      }
      setLocalityOptions((current) => [...current, result.locality]);
      setLocalityId(result.locality.id);
      setNewLocalityName("");
      setNewLocalityUf("");
      setShowNewLocality(false);
    });
  }

  const edition = article?.editionId ? editions.find((item) => item.id === article.editionId) : undefined;
  const selectedSection = sections.find((section) => section.id === sectionId);
  const selectedLocality = localityOptions.find((locality) => locality.id === localityId);
  const availableSections = sections.filter((section) => section.active || section.id === article?.sectionId);
  const availableLocalities = localityOptions
    // Manter Geral para matérias legadas, mas não oferecê-lo como novo
    // escopo amplo (agora são SC, RS e Brasil).
    .filter((locality) => (locality.active && locality.scope !== "general") || locality.id === article?.localityId)
    .sort((a, b) => {
      const priority = ["santa-catarina", "rio-grande-do-sul", "brasil"];
      const aIndex = priority.indexOf(a.slug);
      const bIndex = priority.indexOf(b.slug);
      if (aIndex >= 0 || bIndex >= 0) return (aIndex >= 0 ? aIndex : 99) - (bIndex >= 0 ? bIndex : 99);
      return a.name.localeCompare(b.name, "pt-BR");
    });

  const publicationLine = (() => {
    if (scheduledAt) return `Programada para ${formatDateTime(fromDatetimeLocalValue(scheduledAt))}`;
    if (article?.status === "published") return `Publicada em ${formatDateTime(article.publishedAt)}`;
    if (article?.status === "archived") return "Arquivada — fora de circulação";
    return "Ainda em rascunho — não publicada";
  })();

  function buildPayload(): ArticleFormPayload {
    return {
      title,
      titleStyle,
      subtitle,
      subtitleStyle,
      body,
      sourceUrl,
      sectionId,
      localityId,
      notificationMode,
      placementType,
      pinned: placementType !== "none" && pinned,
      urgent: false,
      placementStartsAt: "",
      placementEndsAt:
        placementType !== "none" && pinned ? fromDatetimeLocalValue(placementEndsAt) : "",
      scheduledAt: fromDatetimeLocalValue(scheduledAt),
      media,
      editionPageNumber,
    };
  }

  const [initialSnapshot] = useState(() =>
    JSON.stringify({
      title,
      titleStyle,
      subtitle,
      subtitleStyle,
      body,
      sourceUrl,
      sectionId,
      localityId,
      notificationMode,
      placementType,
      pinned,
      placementEndsAt,
      scheduledAt,
      media,
      editionPageNumber,
    }),
  );
  const isDirty =
    initialSnapshot !==
    JSON.stringify({
      title,
      titleStyle,
      subtitle,
      subtitleStyle,
      body,
      sourceUrl,
      sectionId,
      localityId,
      notificationMode,
      placementType,
      pinned,
      placementEndsAt,
      scheduledAt,
      media,
      editionPageNumber,
    });
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  const justSavedRef = useRef(false);
  /** Saída sem salvar confirmada pelo usuário: a proteção não interfere nesta navegação. */
  const discardingRef = useRef(false);

  // Rascunho de recuperação (06/12/2026): se a sessão terminar (inatividade de 15 min ou "Sair") com alterações não
  // salvas, os campos editoriais vão para o sessionStorage desta aba ANTES do signOut, e a proteção de saída é solta
  // para o encerramento não ficar preso no aviso "sair do site?". Ao voltar, o usuário escolhe recuperar ou descartar.
  const { profile } = useAuth();
  const userId = profile?.id ?? null;
  const draftScope = article ? "materia:" + article.id : "nova" + (pautaId ? ":pauta:" + pautaId : "");
  const draftBase = article?.updatedAt ?? null;
  const draftDataRef = useRef<() => ArticleDraftData>(() => ({} as ArticleDraftData));
  draftDataRef.current = () => ({
    title, titleStyle, subtitle, subtitleStyle, body, sourceUrl, sectionId, localityId, notificationMode,
    placementType, pinned, placementEndsAt, scheduledAt, media, editionPageNumber,
  });
  const draftContextRef = useRef({ userId, draftScope, draftBase });
  draftContextRef.current = { userId, draftScope, draftBase };
  const [pendingDraft, setPendingDraft] = useState<StoredDraft<ArticleDraftData> | null>(null);

  useEffect(() => {
    function onSessionEnding(): void {
      const ctx = draftContextRef.current;
      if (ctx.userId && isDirtyRef.current && !justSavedRef.current) {
        saveSessionDraft(browserSessionStore(), ctx.userId, ctx.draftScope, draftDataRef.current(), ctx.draftBase, Date.now());
      }
      // Sessão encerrada: a navegação ao login não pode ficar presa no aviso de saída.
      discardingRef.current = true;
    }
    window.addEventListener(SESSION_ENDING_EVENT, onSessionEnding);
    return () => window.removeEventListener(SESSION_ENDING_EVENT, onSessionEnding);
  }, []);

  useEffect(() => {
    // Sem usuário (carregando, saindo ou outra conta entrando): nenhum rascunho fica disponível.
    if (!userId) { setPendingDraft(null); return; }
    setPendingDraft(readSessionDraft<ArticleDraftData>(browserSessionStore(), userId, draftScope, Date.now()));
  }, [userId, draftScope]);

  function recoverDraft(): void {
    // Dono conferido de novo no momento da ação: nunca aplica rascunho de outra conta.
    if (!pendingDraft || !userId || pendingDraft.u !== userId || pendingDraft.scope !== draftScope) return;
    const d = pendingDraft.data;
    setTitle(d.title); setTitleStyle(d.titleStyle); setSubtitle(d.subtitle); setSubtitleStyle(d.subtitleStyle);
    setBody(d.body); setSourceUrl(d.sourceUrl); setSectionId(d.sectionId); setLocalityId(d.localityId);
    setNotificationMode(d.notificationMode); setPlacementType(d.placementType); setPinned(d.pinned);
    setPlacementEndsAt(d.placementEndsAt); setScheduledAt(d.scheduledAt); setMedia(d.media);
    setEditionPageNumber(d.editionPageNumber);
    clearSessionDraft(browserSessionStore(), userId, draftScope);
    setPendingDraft(null);
    notify.success("Rascunho recuperado", "Confira e salve para gravar as alterações.");
  }

  function discardDraft(): void {
    if (userId) clearSessionDraft(browserSessionStore(), userId, draftScope);
    setPendingDraft(null);
  }

  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent): void {
      if (!isDirtyRef.current || justSavedRef.current || discardingRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  const handleBackRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    // O Voltar global do painel delega aqui: mantém a confirmação de "sair sem salvar" e o destino da listagem.
    function onBeforeBack(event: Event): void {
      event.preventDefault();
      void handleBackRef.current();
    }
    window.addEventListener(ADMIN_BEFORE_BACK_EVENT, onBeforeBack);
    return () => window.removeEventListener(ADMIN_BEFORE_BACK_EVENT, onBeforeBack);
  }, []);

  // Saída do editor (Voltar): uma única confirmação por vez; a proteção só é liberada para a saída autorizada e volta a
  // valer se a navegação não acontecer (o editor nunca fica preso nem desprotegido).
  const exitInProgressRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  useEffect(() => () => { if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current); }, []);

  function goToList(): void {
    try {
      if (article) window.sessionStorage.setItem(ARTICLE_LIST_FOCUS_STORAGE_KEY, article.id);
    } catch {
      // sem armazenamento: só não restaura a posição da rolagem
    }
    // A listagem pode ter sido visitada (e cacheada pelo Router Cache do
    // App Router) antes de uma ação de servidor mudar destaque/status/etc.
    // nesta matéria. `revalidatePath` nas actions já marca a listagem como
    // stale no servidor, mas o `router.refresh()` é o que garante que ESTA
    // navegação de volta de fato descarte qualquer árvore RSC já em cache
    // no cliente, em vez de reaproveitar o snapshot visitado antes da
    // edição — mesmo padrão já usado no login (app/login/page.tsx).
    router.push(listHref);
    router.refresh();
  }

  async function handleBack(): Promise<void> {
    if (exitInProgressRef.current) return; // confirmação já aberta ou saída em andamento: não duplica
    exitInProgressRef.current = true;
    let leaving = false;
    try {
      if (
        isDirtyRef.current &&
        !(await confirmDialog({
          title: "Sair sem salvar?",
          description: UNSAVED_CHANGES_MESSAGE,
          confirmLabel: "Sair sem salvar",
          cancelLabel: "Continuar editando",
        }))
      ) {
        return; // continuar editando: alterações e proteção preservadas
      }
      leaving = true;
      // Saída autorizada: libera a proteção só para esta navegação (sem salvar nada). Se a rota não mudar em alguns
      // segundos (falha de rede, por exemplo), a proteção e o Voltar voltam a funcionar normalmente.
      discardingRef.current = true;
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        discardingRef.current = false;
        exitInProgressRef.current = false;
      }, 8000);
      goToList();
    } finally {
      if (!leaving) exitInProgressRef.current = false;
    }
  }

  handleBackRef.current = handleBack;

  function handleAction(intent: ArticleFormIntent, returnTab?: ArticleEditorTab): void {
    const payload = buildPayload();
    startTransition(async () => {
      const result =
        mode === "edit" && article
          ? await updateArticle(article.id, payload, intent, returnTab)
          : await createArticle(payload, intent, returnTab, pautaId);
      if (result?.error) {
        notify.error("Não foi possível salvar a matéria", result.error);
      } else {
        justSavedRef.current = true;
        // Salvo no servidor: o rascunho de recuperação desta matéria deixa de ser necessário.
        if (userId) clearSessionDraft(browserSessionStore(), userId, draftScope);
      }
    });
  }

  function handlePublishAction(): void {
    handleAction(scheduledAt ? "schedule" : "publish", "publicacao");
  }

  async function handleArchive(): Promise<void> {
    if (!article) return;
    const confirmed = await confirmDialog({
      title: "Arquivar esta matéria?",
      description: "Ela deixará de aparecer como conteúdo ativo.",
      confirmLabel: "Arquivar",
    });
    if (!confirmed) return;
    startTransition(async () => {
      const result = await archiveArticle(article.id);
      if (result?.error) notify.error("Não foi possível arquivar a matéria", result.error);
      else justSavedRef.current = true;
    });
  }

  // Remover de dentro da matéria (pedido do usuário, 07/11/2026): mesmo
  // comportamento do botão da listagem (só não publicadas, arquiva com
  // auditoria) e volta direto à listagem — agiliza limpar rascunhos ruins
  // vindos da conversão do PDF sem precisar procurá-los na lista.
  const canRemove =
    mode === "edit" &&
    (article?.status === "draft" || article?.status === "adjusting" || article?.status === "scheduled");

  async function handleRemove(): Promise<void> {
    if (!article) return;
    const confirmed = await confirmDialog({
      title: `Remover "${article.title}"?`,
      description: "A matéria sai da listagem (fica arquivada, com registro no histórico).",
      confirmLabel: "Remover",
    });
    if (!confirmed) return;
    startTransition(async () => {
      const result = await removeUnpublishedArticle(article.id);
      if ("error" in result) {
        notify.error("Não foi possível remover a matéria", result.error);
        return;
      }
      justSavedRef.current = true;
      notify.success("Matéria removida", "Ela continua consultável no filtro Status → Arquivado.");
      // Volta à listagem de origem; se a página deixou de existir, a listagem mostra a página válida mais próxima.
      goToList();
    });
  }

  function renderRemoveButton(extraClass = ""): JSX.Element | null {
    if (!canRemove) return null;
    return (
      <button type="button" className={`materia-remove-button materia-remove-button--form ${extraClass}`.trim()} onClick={handleRemove} disabled={pending}>
        Remover
      </button>
    );
  }

  async function handleUnpublish(): Promise<void> {
    if (!article) return;
    const confirmed = await confirmDialog({
      title: "Despublicar esta matéria?",
      description: "Ela sai do portal e volta para Rascunho (conteúdo e imagens são mantidos).",
      confirmLabel: "Despublicar",
    });
    if (!confirmed) return;
    startTransition(async () => {
      const result = await unpublishArticle(article.id);
      if (result?.error) notify.error("Não foi possível despublicar a matéria", result.error);
      else justSavedRef.current = true;
    });
  }

  const tabs: { id: ArticleEditorTab; label: string; step: string }[] = [
    { id: "conteudo", label: "Matéria", step: "1" },
    { id: "imagens", label: "Imagens", step: "2" },
    { id: "publicacao", label: "Publicação e destaque", step: "3" },
  ];

  return (
    <div className="article-form">
      {pendingDraft && pendingDraft.u === userId && pendingDraft.scope === draftScope ? (
        <div className="article-draft-recovery" role="region" aria-label="Rascunho não salvo">
          <p>
            <strong>Há alterações não salvas desta matéria</strong>, guardadas às{" "}
            {new Date(pendingDraft.savedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} quando a
            sessão foi encerrada.
            {pendingDraft.base !== draftBase ? " A matéria foi salva depois disso: confira antes de salvar de novo." : ""}
          </p>
          <div className="form-actions">
            <button type="button" className="form-action-primary" onClick={recoverDraft}>Recuperar</button>
            <button type="button" onClick={discardDraft}>Descartar</button>
          </div>
        </div>
      ) : null}
      <nav className="article-tabs" aria-label="Etapas da matéria">
        {tabs.map((tab) => {
          const disabled = mode === "create" && tab.id !== "conteudo";
          return (
            <button
              key={tab.id}
              type="button"
              className={`article-tab${activeTab === tab.id ? " is-active" : ""}`}
              onClick={() => !disabled && setActiveTab(tab.id)}
              disabled={disabled}
              aria-current={activeTab === tab.id ? "step" : undefined}
            >
              <span>{tab.step}</span>
              {tab.label}
            </button>
          );
        })}
      </nav>

      {activeTab === "conteudo" ? (
        <div className="article-step-layout">
          <div className="article-step-main">
            <section className="form-section form-section--first" aria-labelledby="identificacao-title">
              <div className="article-step-topline">
                <h2 id="identificacao-title">Matéria</h2>
                {renderRemoveButton("article-remove-top")}
                <button type="button" className="form-action-primary article-next-top"
                  disabled={pending}
                  onClick={() => mode === "create" ? handleAction("draft", "imagens") : setActiveTab("imagens")}>
                  {pending ? "Salvando…" : mode === "create" ? "Salvar e ir para imagens →" : "Continuar para imagens →"}
                </button>
              </div>
              <p className="helper-text article-step-intro">
                Escreva primeiro o conteúdo e classifique o assunto. Depois salve para seguir às imagens.
              </p>

              <div className="form-field">
                <div className="field-label-row">
                  <label htmlFor="field-title" className="field-label">Título</label>
                  <TextStyleControl label="Título" value={titleStyle} onChange={setTitleStyle} />
                </div>
                <input
                  id="field-title"
                  className="field-title-input"
                  style={textStyleToCss(titleStyle, "title")}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Título da matéria"
                />
              </div>

              <div className="form-field">
                <div className="field-label-row">
                  <label htmlFor="field-subtitle" className="field-label">
                    Subtítulo <span className="field-optional">(opcional)</span>
                  </label>
                  <TextStyleControl label="Subtítulo" value={subtitleStyle} onChange={setSubtitleStyle} />
                </div>
                <input
                  id="field-subtitle"
                  className="field-subtitle-input"
                  style={textStyleToCss(subtitleStyle, "subtitle")}
                  value={subtitle}
                  onChange={(event) => setSubtitle(event.target.value)}
                  placeholder="Subtítulo da matéria"
                />
              </div>

              <div className="form-field">
                <span className="field-label">Texto</span>
                <ArticleBodyEditor value={body} onChange={setBody} />
              </div>
            </section>
          </div>

          <aside className="article-step-aside">
            <section className="form-section form-section--compact" aria-labelledby="classificacao-title">
              <h2 id="classificacao-title">Assunto e localidade</h2>
              <div className="form-field">
                <label htmlFor="field-section" className="field-label">Assunto / editoria</label>
                <select id="field-section" value={sectionId} onChange={(event) => setSectionId(event.target.value)}>
                  <option value="">Selecione o assunto</option>
                  {availableSections.map((section) => (
                    <option key={section.id} value={section.id}>{section.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="field-locality" className="field-label">Abrangência</label>
                <select id="field-locality" value={localityId} onChange={(event) => setLocalityId(event.target.value)}>
                  <option value="">Selecione a abrangência</option>
                  {availableLocalities.map((locality) => (
                    <option key={locality.id} value={locality.id}>{locality.name}{locality.stateCode && locality.scope === "city" ? " · " + locality.stateCode : ""}{locality.scope === "general" ? " (histórico)" : ""}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setShowNewLocality((value) => !value)}
                >
                  {showNewLocality ? "Cancelar" : "+ Nova abrangência"}
                </button>
                {showNewLocality ? (
                  <div className="inline-form inline-form--compact">
                    <div className="form-grid">
                      <label className="form-field">
                        <span className="field-label">Nome</span>
                        <input
                          value={newLocalityName}
                          onChange={(event) => setNewLocalityName(event.target.value)}
                          placeholder="Ex.: Balneário Gaivota"
                        />
                      </label>
                      <label className="form-field">
                        <span className="field-label">Tipo</span>
                        <select
                          value={newLocalityScope}
                          onChange={(event) => setNewLocalityScope(event.target.value as LocalityScope)}
                        >
                          {(["country", "state", "region", "city"] as LocalityScope[]).map((scope) => (
                            <option key={scope} value={scope}>{localityScopeLabels[scope]}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {(newLocalityScope === "city" || newLocalityScope === "state") ? (
                      <label className="form-field" style={{ marginTop: 8 }}>
                        <span className="field-label">UF</span>
                        <select required value={newLocalityUf} onChange={(event) => setNewLocalityUf(event.target.value)}>
                          <option value="">Selecione o estado</option>
                          {UFS.map((uf) => <option key={uf.code} value={uf.code}>{uf.code} · {uf.name}</option>)}
                        </select>
                      </label>
                    ) : null}
                    {newLocalityError ? (
                      <p className="form-error" role="alert">{newLocalityError}</p>
                    ) : null}
                    <div className="form-actions">
                      <button
                        type="button"
                        className="form-action-primary"
                        onClick={handleCreateLocality}
                        disabled={creatingLocality || !newLocalityName.trim() || ((newLocalityScope === "city" || newLocalityScope === "state") && !newLocalityUf)}
                      >
                        {creatingLocality ? "Cadastrando…" : "Cadastrar e selecionar"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>

            {article ? (
              <section className="form-section form-section--compact" aria-labelledby="origem-title">
                <h2 id="origem-title">Origem</h2>
                <p className="helper-text">
                  <span className={`origin-pill origin-pill--${article.origin}`}>
                    {articleOriginLabels[article.origin]}
                  </span>
                </p>
                {edition ? (
                  <>
                    <p className="field-static-value">{editionPageLabel(edition.title, article.editionPageNumber)}</p>
                    <div className="form-field">
                      <label htmlFor="field-edition-page" className="field-label">Página na edição</label>
                      <input
                        id="field-edition-page"
                        type="number"
                        min={1}
                        value={editionPageNumber}
                        onChange={(event) => setEditionPageNumber(event.target.value)}
                      />
                    </div>
                    {edition.pdfUrl ? (
                      <a href={edition.pdfUrl} target="_blank" rel="noreferrer" className="section-more">
                        Abrir edição digital
                      </a>
                    ) : null}
                  </>
                ) : (
                  <p className="helper-text">Cadastro direto pelo painel.</p>
                )}
              </section>
            ) : null}
          </aside>
        </div>
      ) : null}

      {activeTab === "imagens" ? (
        <section className="article-step-single" aria-labelledby="imagens-title">
          <div className="article-step-heading">
            <div>
              <p className="eyebrow">ETAPA 2</p>
              <h2 id="imagens-title">Imagens</h2>
            </div>
            <button type="button" className="form-action-primary article-next-top"
              disabled={pending}
              onClick={() => setActiveTab("publicacao")}>
              Continuar para publicação e destaque →
            </button>
          </div>
          <ArticleMediaPicker
            mediaAssets={availableMediaAssets}
            media={media}
            onSetCover={(id) => setMedia((prev) => setCoverMedia(prev, id))}
            onRemoveCover={() => setMedia((prev) => removeCoverMedia(prev))}
            onAddToGallery={(id) => setMedia((prev) => addGalleryMedia(prev, id))}
            onRemoveFromGallery={(id) => setMedia((prev) => removeGalleryMedia(prev, id))}
            onReorderMedia={(draggedId, targetId, placement) =>
              setMedia((prev) => reorderArticleMedia(prev, draggedId, targetId, placement))
            }
            onSetCaption={(id, caption) => setMedia((prev) => setMediaCaption(prev, id, caption))}
            onSetCredit={(id, credit) => setMedia((prev) => setMediaCredit(prev, id, credit))}
            onFilesUploaded={(uploaded) => {
              setAvailableMediaAssets((prev) => [...uploaded, ...prev]);
              setMedia((prev) => {
                let next = prev;
                for (const asset of uploaded) {
                  next = next.some((item) => item.role === "cover")
                    ? addGalleryMedia(next, asset.id)
                    : setCoverMedia(next, asset.id);
                }
                return next;
              });
            }}
            onReplaceMediaAsset={(target, newAsset) => {
              setAvailableMediaAssets((prev) => [newAsset, ...prev]);
              setMedia((prev) => replaceMediaAssetAt(prev, target, newAsset.id));
            }}
          />
        </section>
      ) : null}

      {activeTab === "publicacao" ? (
        <div className="article-step-layout">
          <div className="article-step-main">
            <section className="form-section form-section--first" aria-labelledby="publicacao-title">
              <h2 id="publicacao-title">Publicação</h2>

              <div className="publication-status-row">
                <span className="field-label">Status atual</span>
                <div className="publication-status-pills">
                  {article ? (
                    <span className={`status-pill status-pill--${article.status}`}>
                      {articleStatusLabels[article.status]}
                    </span>
                  ) : (
                    <span className="status-pill status-pill--draft">Rascunho</span>
                  )}
                  {article && article.status !== "draft" && isDirty ? (
                    <span className="status-pill status-pill--modified">Modificada</span>
                  ) : null}
                </div>
              </div>

              <div className="publication-main-row">
                <div className="form-field publication-schedule-field">
                  <label htmlFor="field-scheduled-at" className="field-label">Data e hora</label>
                  <div className="compact-datetime">
                    <input
                      id="field-scheduled-at"
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(event) => setScheduledAt(event.target.value)}
                    />
                    {scheduledAt ? (
                      <button
                        type="button"
                        className="compact-clear-button"
                        onClick={() => setScheduledAt("")}
                        aria-label="Limpar data e hora da publicação"
                        title="Limpar"
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="form-field publication-placement-field">
                  <label htmlFor="field-placement" className="field-label">Destaque</label>
                  <select
                    id="field-placement"
                    value={placementType}
                    onChange={(event) => {
                      const next = event.target.value as EditorialPlacementType;
                      setPlacementType(next);
                      if (next === "none") {
                        setPinned(false);
                        setPlacementEndsAt("");
                      }
                    }}
                  >
                    {PLACEMENT_OPTIONS.map((option) => (
                      <option key={option} value={option}>{placementLabels[option]}</option>
                    ))}
                  </select>
                </div>
              </div>

              {placementType !== "none" ? (
                <div className="pinning-row">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={pinned}
                    className={`switch-control${pinned ? " is-on" : ""}`}
                    onClick={() => {
                      setPinned((current) => {
                        const next = !current;
                        if (!next) setPlacementEndsAt("");
                        return next;
                      });
                    }}
                  >
                    <span className="switch-track" aria-hidden="true">
                      <span className="switch-thumb" />
                    </span>
                    <span>Fixar matéria</span>
                  </button>

                  {pinned ? (
                    <div className="pin-until-field">
                      <span className="field-label">Fixar até</span>
                      <div className="compact-datetime">
                        <input
                          type="datetime-local"
                          value={placementEndsAt}
                          onChange={(event) => setPlacementEndsAt(event.target.value)}
                          aria-label="Fixar matéria até"
                        />
                        {placementEndsAt ? (
                          <button
                            type="button"
                            className="compact-clear-button"
                            onClick={() => setPlacementEndsAt("")}
                            aria-label="Limpar data de saída da fixação"
                            title="Deixar sem prazo"
                          >
                            ×
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="form-field">
                <label htmlFor="field-original-source" className="field-label">Fonte original (link) <span className="field-optional">(opcional)</span></label>
                <input id="field-original-source" type="url" inputMode="url" maxLength={2048}
                  value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)}
                  placeholder="https://exemplo.com.br/materia-original" autoComplete="off" />
                <p className="helper-text">Cole apenas o endereço da publicação consultada. Não buscamos dados do site. Quando preenchido, o link aparece discretamente no final da matéria.</p>
              </div>

              <div className="form-field publication-notification-field">
                <label htmlFor="field-notification" className="field-label">Notificação</label>
                <select
                  id="field-notification"
                  value={notificationMode}
                  onChange={(event) => setNotificationMode(event.target.value as NotificationMode)}
                >
                  {NOTIFICATION_OPTIONS.map((option) => (
                    <option key={option} value={option}>{notificationLabels[option]}</option>
                  ))}
                </select>
                <p className="helper-text" style={{ marginTop: 8 }}>
                  Na primeira publicação, o sistema envia automaticamente o aviso
                  selecionado (Normal ou Urgente). Sem notificação não envia nada.
                  Matérias agendadas avisam somente quando entrarem no ar.
                  Salvar edições de matérias já publicadas não repete o aviso.
                </p>
                {article?.status === "published" ? (
                  <p className="helper-text">
                    Esta matéria já está publicada. Salvar alterações não reenvia o aviso anterior.
                  </p>
                ) : (
                  <p className="helper-text">O aviso selecionado será disparado ao publicar, sem nenhuma etapa adicional.</p>
                )}
              </div>
            </section>

            {article && social ? (
              <SocialSharePanel
                article={{
                  id: article.id, title: article.title, subtitle: article.subtitle, status: article.status,
                  scheduledAt: article.scheduledAt, publishedAt: article.publishedAt,
                }}
                {...social}
              />
            ) : null}
          </div>

          <aside className="article-step-aside">
            <DestinoEditorial
              sectionName={selectedSection?.name}
              localityName={selectedLocality?.name}
              placementType={placementType}
              pinned={pinned}
              placementEndsAt={fromDatetimeLocalValue(placementEndsAt)}
              notificationMode={notificationMode}
              publicationLine={publicationLine}
              editionLine={edition ? editionPageLabel(edition.title, article?.editionPageNumber) : null}
              digitalEditionUrl={edition?.pdfUrl}
              onEditClassification={() => {
                setActiveTab("conteudo");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              onEditPublication={() => {
                document.getElementById("field-placement")?.focus({ preventScroll: false });
              }}
            />
            {article ? (
              <div className="article-reference-box">
                <span className="field-label">Referência interna</span>
                <p className="field-static-value">{article.reference}</p>
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}

      <div className="form-actions article-step-actions">
        {renderRemoveButton()}
        {activeTab === "conteudo" ? (
          <button
            type="button"
            className="form-action-primary"
            onClick={() =>
              mode === "create"
                ? handleAction("draft", "imagens")
                : setActiveTab("imagens")
            }
            disabled={pending}
          >
            {pending
              ? "Salvando…"
              : mode === "create"
                ? "Salvar rascunho e continuar"
                : "Continuar para imagens"}
          </button>
        ) : null}

        {activeTab === "imagens" ? (
          <>
            <button type="button" onClick={() => setActiveTab("conteudo")} disabled={pending}>← Matéria</button>
            <button
              type="button"
              className="form-action-primary"
              onClick={() => setActiveTab("publicacao")}
              disabled={pending}
            >
              Continuar para publicação
            </button>
          </>
        ) : null}

        {activeTab === "publicacao" ? (
          <>
            <button type="button" onClick={() => setActiveTab("imagens")} disabled={pending}>← Imagens</button>
            {(!article || article.status === "draft" || article.status === "adjusting") ? (
              <button type="button" onClick={() => handleAction("draft", "publicacao")} disabled={pending}>
                {pending ? "Salvando…" : "Salvar rascunho"}
              </button>
            ) : null}
            <button
              type="button"
              className="form-action-primary"
              onClick={handlePublishAction}
              disabled={pending}
            >
              {pending ? "Salvando…" : scheduledAt ? "Programar publicação" : "Publicar agora"}
            </button>
            {mode === "edit" && article?.status === "published" ? (
              <button type="button" className="form-action-warning" onClick={handleUnpublish} disabled={pending}>
                Despublicar
              </button>
            ) : null}
            {/* Não publicadas já têm "Remover" (mesma ação: arquivar). */}
            {mode === "edit" && article?.status !== "archived" && !canRemove ? (
              <button type="button" className="form-action-danger" onClick={handleArchive} disabled={pending}>
                Arquivar
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
