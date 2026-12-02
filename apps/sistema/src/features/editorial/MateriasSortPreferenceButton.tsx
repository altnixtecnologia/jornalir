"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "../../lib/supabase/browser";
import { notify } from "../../lib/feedback/notify";
import {
  DEFAULT_MATERIAS_SORT,
  MATERIAS_SORT_METADATA_KEY,
  MATERIAS_SORT_OPTIONS,
  serializeMateriasSortPreference,
  type MateriasPreferredDirection,
  type MateriasPreferredSort,
  type MateriasSortPreference,
} from "../../lib/editorial/materiasSortPreference";

/**
 * Ícone discreto ao lado dos filtros: define a ordenação PADRÃO da listagem para o usuário logado (salva em
 * `user_metadata`, persiste entre sessões e dispositivos). O painel abre sobre a página, sem aumentar a barra de filtros.
 * Nenhuma consulta é feita ao abrir; só ao salvar.
 */
export function MateriasSortPreferenceButton({ saved, afterSaveHref }: {
  saved: MateriasSortPreference;
  afterSaveHref: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [by, setBy] = useState<MateriasPreferredSort>(saved.by);
  const [dir, setDir] = useState<MateriasPreferredDirection>(saved.dir);
  const [saving, setSaving] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [panelLeft, setPanelLeft] = useState<number | null>(null);
  const router = useRouter();
  const panelId = useId();

  // Reabrir sempre parte do que está salvo.
  useEffect(() => {
    if (open) { setBy(saved.by); setDir(saved.dir); }
  }, [open, saved.by, saved.dir]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  // O ícone pode ficar à esquerda ou à direita da barra (varia com a largura): o painel se alinha ao ícone sem sair da tela.
  useLayoutEffect(() => {
    if (!open) { setPanelLeft(null); return; }
    const anchor = rootRef.current?.getBoundingClientRect();
    const panel = panelRef.current?.getBoundingClientRect();
    if (!anchor || !panel) return;
    const viewport = document.documentElement.clientWidth;
    const preferred = anchor.right - panel.width;
    const clamped = Math.min(Math.max(preferred, 8), Math.max(8, viewport - 8 - panel.width));
    setPanelLeft(Math.round(clamped - anchor.left));
    // No celular o painel pode ficar abaixo da dobra (ou atrás da barra inferior): rola só o necessário para mostrá-lo.
    panelRef.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const option = MATERIAS_SORT_OPTIONS.find((item) => item.value === by) ?? MATERIAS_SORT_OPTIONS[0];
  const unchanged = by === saved.by && dir === saved.dir;

  async function save(preference: MateriasSortPreference): Promise<void> {
    setSaving(true);
    try {
      const { error } = await createSupabaseBrowserClient().auth.updateUser({
        data: { [MATERIAS_SORT_METADATA_KEY]: serializeMateriasSortPreference(preference) },
      });
      if (error) throw error;
      notify.success("Ordenação padrão salva", "Vale para você em todos os acessos.");
      setOpen(false);
      router.push(afterSaveHref);
      router.refresh();
    } catch {
      notify.error("Não foi possível salvar a ordenação padrão", "Tente novamente em instantes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="materias-sort-pref" ref={rootRef}>
      <button
        type="button"
        className="materias-sort-pref-toggle"
        aria-label="Configurar ordenação padrão"
        title="Ordenação padrão"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path
            d="M12 15.2a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4zM19.4 13a7.6 7.6 0 000-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 00-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 00-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 000 2l-2 1.6 2 3.4 2.4-1c.5.4 1.1.8 1.7 1l.4 2.5h4l.4-2.5c.6-.2 1.2-.6 1.7-1l2.4 1 2-3.4-2-1.6z"
            fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"
          />
        </svg>
      </button>
      {open ? (
        <div
          ref={panelRef}
          className="materias-sort-pref-panel"
          id={panelId}
          role="dialog"
          aria-label="Ordenação padrão da listagem"
          style={panelLeft === null ? undefined : { left: panelLeft, right: "auto" }}
        >
          <p className="materias-sort-pref-title">Ordenação padrão</p>
          <label>
            <span>Ordenar por</span>
            <select value={by} onChange={(event) => setBy(event.target.value as MateriasPreferredSort)}>
              {MATERIAS_SORT_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label>
            <span>Ordem</span>
            <select value={dir} onChange={(event) => setDir(event.target.value as MateriasPreferredDirection)}>
              <option value="desc">Decrescente — {option.desc}</option>
              <option value="asc">Crescente — {option.asc}</option>
            </select>
          </label>
          <p className="materias-sort-pref-hint">Clicar nos títulos das colunas ordena só temporariamente.</p>
          <div className="materias-sort-pref-actions">
            <button type="button" className="cadastros-btn-primary" disabled={saving || unchanged} onClick={() => void save({ by, dir })}>
              {saving ? "Salvando…" : "Salvar"}
            </button>
            <button
              type="button"
              className="secondary-link"
              disabled={saving || (saved.by === DEFAULT_MATERIAS_SORT.by && saved.dir === DEFAULT_MATERIAS_SORT.dir)}
              onClick={() => void save(DEFAULT_MATERIAS_SORT)}
            >
              Restaurar padrão
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
