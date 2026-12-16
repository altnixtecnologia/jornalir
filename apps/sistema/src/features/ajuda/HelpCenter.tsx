"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { HELP_BRANCHES, HELP_TOPICS, searchHelp, type HelpTopic } from "./helpContent";

/** Central de Ajuda: busca + árvore (ramo → pergunta → passos). Conteúdo estático. */
export function HelpCenter(): JSX.Element {
  const [query, setQuery] = useState("");
  const [branchId, setBranchId] = useState<string | null>(null);
  const [topicId, setTopicId] = useState<string | null>(null);

  const results = useMemo(() => searchHelp(query), [query]);
  const searching = query.trim().length > 1;
  const topic = topicId ? HELP_TOPICS.find((item) => item.id === topicId) ?? null : null;
  const branch = branchId ? HELP_BRANCHES.find((item) => item.id === branchId) ?? null : null;
  const branchTopics = branch ? HELP_TOPICS.filter((item) => item.branch === branch.id) : [];

  function openTopic(item: HelpTopic): void {
    setBranchId(item.branch);
    setTopicId(item.id);
    setQuery("");
  }
  function goHome(): void {
    setBranchId(null);
    setTopicId(null);
    setQuery("");
  }

  return (
    <div className="help-center">
      <div className="help-search">
        <label htmlFor="help-q" className="help-search-label">Qual é a sua dúvida?</label>
        <input
          id="help-q"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Ex.: código não chegou, gerar contrato, link expirou"
          autoComplete="off"
        />
      </div>

      {searching ? (
        <section aria-live="polite">
          <p className="help-crumbs">{results.length} resultado(s) para “{query.trim()}”</p>
          {results.length === 0 ? (
            <p className="help-empty">Nada encontrado. Tente outra palavra ou navegue pelos ramos abaixo.</p>
          ) : (
            <ul className="help-list">
              {results.map((item) => (
                <li key={item.id}>
                  <button type="button" className="help-item" onClick={() => openTopic(item)}>
                    <b>{item.title}</b>
                    <small>{item.question}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          <nav className="help-crumbs" aria-label="Caminho na ajuda">
            <button type="button" onClick={goHome}>Início</button>
            {branch ? <> › <button type="button" onClick={() => setTopicId(null)}>{branch.label}</button></> : null}
            {topic ? <> › <span>{topic.title}</span></> : null}
          </nav>

          {!branch ? (
            <ul className="help-grid">
              {HELP_BRANCHES.map((item) => (
                <li key={item.id}>
                  <button type="button" className="help-item" onClick={() => setBranchId(item.id)}>
                    <span className="help-icon" aria-hidden="true">{item.icon}</span>
                    <span><b>{item.label}</b><small>{item.hint}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {branch && !topic ? (
            <ul className="help-list">
              {branchTopics.map((item) => (
                <li key={item.id}>
                  <button type="button" className="help-item" onClick={() => setTopicId(item.id)}>
                    <b>{item.question}</b>
                    <small>{item.title}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {topic ? (
            <article className="help-topic">
              <h2>{topic.title}</h2>
              <p className="help-summary">{topic.summary}</p>
              <ol className="help-steps">
                {topic.steps.map((step, index) => (
                  <li key={index}>
                    <b>{step.title}</b>
                    {step.detail ? <span>{step.detail}</span> : null}
                    {step.href ? <Link href={step.href} className="help-where">{step.hrefLabel ?? "Abrir"} →</Link> : null}
                  </li>
                ))}
              </ol>
              {topic.notes?.map((note, index) => (
                <p key={index} className={`help-note help-note--${note.tone}`}>{note.text}</p>
              ))}
              {topic.next && topic.next.length > 0 ? (
                <div className="help-next">
                  <span>Depois disso:</span>
                  {topic.next.map((id) => {
                    const target = HELP_TOPICS.find((item) => item.id === id);
                    return target ? (
                      <button key={id} type="button" onClick={() => openTopic(target)}>{target.title} →</button>
                    ) : null;
                  })}
                </div>
              ) : null}
            </article>
          ) : null}
        </>
      )}
    </div>
  );
}
