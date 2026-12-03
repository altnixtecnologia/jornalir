import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { ModuleHeader } from "../../../../components/admin/ModuleHeader";
import { daysBetween } from "../../../../lib/credentials/credentialAlerts";
import { credentialAlertsToday } from "../../../../lib/credentials/credentialAlertsRuntime.server";
import { updateCredentialAction } from "./actions";

export const dynamic = "force-dynamic";

type Credential = {
  id: string; provider: string; account_label: string; account_ref: string;
  token_expires_on: string | null; data_access_expires_on: string | null; data_access_precision: "exact" | "approximate";
  last_renewed_on: string | null; alert_days_before: number; invalidated_at: string | null; invalidated_reason: string | null;
  notes: string | null; updated_at: string;
};
type Alert = { credential_id: string; kind: string; period_key: string; status: string; attempts: number; finished_at: string | null; created_at: string };

const PROVIDER: Record<string, string> = { facebook: "Facebook", instagram: "Instagram" };
const STATUS: Record<string, string> = { sending: "enviando", sent: "enviado", failed: "falhou", uncertain: "incerto" };
const errors: Record<string, string> = {
  dados: "Confira as datas e a antecedência (1 a 60 dias). Sem marcar “sem expiração”, informe a data do token.",
  permissao: "Somente a administração pode alterar a validade das credenciais.",
  salvar: "Não foi possível salvar. Atualize a página e tente novamente.",
};
const dateBr = (iso: string | null): string => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "—");
const addDays = (iso: string, days: number): string => {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + days * 86_400_000);
  return d.toISOString().slice(0, 10);
};

/**
 * Validade das credenciais das integrações (somente owner/admin). Nenhum token é exibido nem digitado aqui: só datas.
 * Renovar a autorização = registrar a nova validade com "Registrar renovação" (o próximo aviso fica preparado sozinho).
 */
export default async function CredenciaisPage({
  searchParams,
}: { searchParams?: Promise<Record<string, string | string[] | undefined>> }): Promise<JSX.Element> {
  const db = createSupabaseServerClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) throw Error("Sessão inválida.");
  const { data: profile } = await db.from("profiles").select("active,role").eq("id", user.id).maybeSingle();
  if (!profile?.active || !["owner", "admin"].includes(profile.role)) throw Error("Sem permissão para gerenciar credenciais.");

  const [{ data: credentials, error }, { data: alerts }] = await Promise.all([
    db.from("integration_credentials").select("*").order("provider"),
    db.from("integration_credential_alerts").select("credential_id,kind,period_key,status,attempts,finished_at,created_at")
      .order("created_at", { ascending: false }).limit(50),
  ]);
  const rows = (credentials ?? []) as Credential[];
  const history = (alerts ?? []) as Alert[];
  const today = credentialAlertsToday();
  const params = await searchParams;
  const problem = typeof params?.erro === "string" ? errors[params.erro] : null;
  const success = params?.resultado === "renovada" ? "Renovação registrada. O próximo aviso foi preparado para a nova data."
    : params?.resultado === "salva" ? "Validade atualizada." : null;

  return (
    <>
      <ModuleHeader eyebrow="CONFIGURAÇÕES / CREDENCIAIS" title="Validade das credenciais"
        description="Datas de vencimento das autorizações das integrações e aviso automático pelo Telegram, 7 dias antes (padrão)." />
      <section className="form-section form-section--first" style={{ display: "grid", gap: 16 }}>
        {problem ? <p role="alert" style={{ color: "#a42b2b" }}>{problem}</p> : null}
        {success ? <p role="status" style={{ color: "#11603d" }}>{success}</p> : null}
        {error ? <p role="alert">A estrutura de credenciais ainda não foi instalada no banco (migration pendente).</p> : null}
        {!error && !rows.length ? <p className="helper-text">Nenhuma credencial cadastrada.</p> : null}
        {rows.map((row) => {
          const effective = [row.token_expires_on, row.data_access_expires_on].filter((d): d is string => Boolean(d)).sort()[0] ?? null;
          const remaining = effective ? daysBetween(today, effective) : null;
          const alertOn = effective ? addDays(effective, -row.alert_days_before) : null;
          const last = history.find((item) => item.credential_id === row.id);
          return (
            <form key={row.id} action={updateCredentialAction} className="form-section form-section--compact" style={{ display: "grid", gap: 12 }}>
              <input type="hidden" name="id" value={row.id} />
              <h2 style={{ margin: 0 }}>{PROVIDER[row.provider] ?? row.provider} — {row.account_label}</h2>
              <p className="helper-text" style={{ margin: 0 }}>
                Vencimento efetivo: <strong>{effective ? dateBr(effective) : "sem vencimento definido"}</strong>
                {effective && row.data_access_precision === "approximate" && effective === row.data_access_expires_on ? " (aproximado)" : ""}
                {remaining !== null ? ` · ${remaining >= 0 ? `faltam ${remaining} dia(s)` : `vencido há ${-remaining} dia(s)`}` : ""}
                {alertOn ? ` · aviso pelo Telegram a partir de ${dateBr(alertOn)}` : ""}
              </p>
              {row.invalidated_at ? (
                <p role="alert" style={{ color: "#a42b2b", margin: 0 }}>
                  Autorização recusada pela Meta em {new Date(row.invalidated_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.
                  Gere uma nova autorização e use “Registrar renovação”.
                </p>
              ) : null}
              <div className="form-grid">
                <label className="form-field">
                  <span className="field-label">Expiração do token</span>
                  <input type="date" name="token_expires_on" defaultValue={row.token_expires_on ?? ""} />
                  <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="checkbox" name="token_never_expires" defaultChecked={row.token_expires_on === null} style={{ width: "auto" }} />
                    <span className="helper-text">Sem expiração definida</span>
                  </span>
                </label>
                <label className="form-field">
                  <span className="field-label">Expiração do acesso aos dados</span>
                  <input type="date" name="data_access_expires_on" defaultValue={row.data_access_expires_on ?? ""} />
                  <select name="data_access_precision" defaultValue={row.data_access_precision}>
                    <option value="approximate">Data aproximada</option>
                    <option value="exact">Data exata (conferida no depurador da Meta)</option>
                  </select>
                </label>
                <label className="form-field">
                  <span className="field-label">Última renovação</span>
                  <input type="date" name="last_renewed_on" defaultValue={row.last_renewed_on ?? ""} max={today} />
                </label>
                <label className="form-field">
                  <span className="field-label">Avisar com antecedência (dias)</span>
                  <input type="number" name="alert_days_before" min={1} max={60} defaultValue={row.alert_days_before} />
                </label>
              </div>
              <label className="form-field">
                <span className="field-label">Observações</span>
                <input type="text" name="notes" maxLength={500} defaultValue={row.notes ?? ""} />
              </label>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="submit" name="intent" value="save" className="secondary-link">Salvar validade</button>
                <button type="submit" name="intent" value="renew" className="cadastros-btn-primary">Registrar renovação</button>
              </div>
              <p className="helper-text" style={{ margin: 0 }}>
                “Registrar renovação” grava a data de hoje (ou a informada), limpa a recusa e prepara o próximo aviso para a nova
                data. Último aviso: {last ? `${last.kind === "expiring" ? "vencimento" : "recusa"} · ${STATUS[last.status] ?? last.status} · ${new Date(last.finished_at ?? last.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}` : "nenhum"}.
              </p>
            </form>
          );
        })}
      </section>
    </>
  );
}
