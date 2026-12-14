"use client";

// Pré-cadastro: familiares (pessoa física) ou pessoas vinculadas (empresa) — seção opcional, usada no formulário público
// e na conferência da equipe. Só nome, vínculo e data de nascimento. Nada daqui é publicado: ao concluir o cadastro os dados
// seguem para o módulo de Aniversariantes / pessoas vinculadas já existentes, com consentimento pendente.
import {
  brDateToIso, isoToBrDate, maskBirthDateInput, PRE_REGISTRATION_MAX_PEOPLE, relationshipOptions,
  type PreRegistrationKind, type PreRegistrationPerson,
} from "../../lib/clientes/preRegistration";

export interface PersonRow { id: string; name: string; relationship: string; date: string }

let seq = 0;
export function newPersonRow(partial: Partial<Omit<PersonRow, "id">> = {}): PersonRow {
  seq += 1;
  return { id: `p${seq}-${Math.random().toString(36).slice(2, 8)}`, name: "", relationship: "", date: "", ...partial };
}

export function rowsFromPeople(people: PreRegistrationPerson[] | undefined): PersonRow[] {
  return (people ?? []).map((p) => newPersonRow({ name: p.name, relationship: p.relationship, date: isoToBrDate(p.birth_date) }));
}

/** Linhas totalmente vazias são ignoradas; linhas incompletas ou com data inválida geram erro claro. */
export function rowsToPeople(rows: PersonRow[], kind: PreRegistrationKind): { people: PreRegistrationPerson[] } | { error: string } {
  const people: PreRegistrationPerson[] = [];
  for (const row of rows) {
    const name = row.name.trim();
    if (!name && !row.relationship && !row.date.trim()) continue;
    const label = name || "uma das pessoas";
    if (name.length < 2) return { error: "Informe o nome completo de cada pessoa ou remova a linha." };
    if (!row.relationship || !relationshipOptions(kind).some((o) => o.code === row.relationship)) return { error: `Escolha o vínculo de ${label}.` };
    const iso = brDateToIso(row.date);
    if (!iso) return { error: `Data de nascimento inválida para ${label}. Use DD/MM/AAAA.` };
    people.push({ name, relationship: row.relationship, birth_date: iso });
  }
  return { people };
}

export function RelatedPeopleEditor({ kind, rows, authorized, disabled, staff, onRows, onAuthorized }: {
  kind: PreRegistrationKind; rows: PersonRow[]; authorized: boolean; disabled?: boolean; staff?: boolean;
  onRows: (rows: PersonRow[]) => void; onAuthorized: (value: boolean) => void;
}): JSX.Element {
  const options = relationshipOptions(kind);
  const family = kind === "individual";
  const filled = rows.some((r) => r.name.trim() || r.relationship || r.date.trim());
  const update = (id: string, patch: Partial<PersonRow>): void => onRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  return (
    <fieldset className="related-people" disabled={disabled}>
      <legend>{family ? "Familiares (opcional)" : "Pessoas vinculadas à empresa (opcional)"}</legend>
      <p className="helper-text">
        Finalidade: usamos nome, vínculo e data de nascimento apenas para registrar {family ? "aniversários e familiares" : "as pessoas vinculadas"} no
        seu cadastro. Nada é publicado sem autorização específica de cada pessoa ou, no caso de menores de 18 anos, do responsável legal.
      </p>
      {rows.map((row, index) => (
        <div key={row.id} className="related-people__row" role="group" aria-label={`Pessoa ${index + 1}`}>
          <label className="form-field">
            <span className="field-label">Nome completo</span>
            <input value={row.name} maxLength={160} autoComplete="off" onChange={(e) => update(row.id, { name: e.target.value })} />
          </label>
          <label className="form-field">
            <span className="field-label">Vínculo</span>
            <select value={options.some((o) => o.code === row.relationship) ? row.relationship : ""} onChange={(e) => update(row.id, { relationship: e.target.value })}>
              <option value="">Selecione</option>
              {options.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
            </select>
          </label>
          <label className="form-field">
            <span className="field-label">Nascimento</span>
            <input value={row.date} inputMode="numeric" maxLength={10} placeholder="DD/MM/AAAA" autoComplete="off"
              onChange={(e) => update(row.id, { date: maskBirthDateInput(e.target.value) })} />
          </label>
          <button type="button" className="secondary-link related-people__remove" aria-label={`Remover pessoa ${index + 1}`}
            onClick={() => onRows(rows.filter((r) => r.id !== row.id))}>Remover</button>
        </div>
      ))}
      {rows.length < PRE_REGISTRATION_MAX_PEOPLE ? (
        <button type="button" className="secondary-link" onClick={() => onRows([...rows, newPersonRow()])}>
          {rows.length ? "Adicionar outra pessoa" : family ? "Adicionar familiar" : "Adicionar pessoa"}
        </button>
      ) : <p className="helper-text">Limite de {PRE_REGISTRATION_MAX_PEOPLE} pessoas atingido.</p>}
      {filled ? (
        <label className="checkbox-field related-people__auth">
          <input type="checkbox" checked={authorized} onChange={(e) => onAuthorized(e.target.checked)} />
          <span>
            {staff
              ? "Confirmo que o titular declarou ter autorização dessas pessoas (ou, para menores de 18 anos, de seus responsáveis legais) para informar estes dados."
              : "Declaro que tenho autorização dessas pessoas (ou, no caso de menores de 18 anos, de seus responsáveis legais) para informar estes dados."}
          </span>
        </label>
      ) : null}
    </fieldset>
  );
}
