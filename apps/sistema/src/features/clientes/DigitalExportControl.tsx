"use client";

import { useState, useTransition } from "react";
import { setClientDigitalExportAction } from "../../app/sistema/clientes/digital-export-actions";
import { notify } from "../../lib/feedback/notify";

type System = "altnix_informativo" | "altnix_platform";
const NAMES: Record<System, string> = { altnix_informativo: "Altnix Informativo", altnix_platform: "Altnix Platform" };

/** A seleção de cada sistema é a própria autorização cadastral daquele sistema, independente da outra.
 * Informativo: client_digital_export_permissions; Platform: client_platform_export_permissions (RPCs auditados).
 * Marcar ou desmarcar nunca cria contrato, cobrança, licença, usuário nem apaga histórico. */
export function DigitalExportControl({
  clientId, initiallyEnabled, initiallyPlatformEnabled = false, clientActive,
}: { clientId: string; initiallyEnabled: boolean; initiallyPlatformEnabled?: boolean; clientActive: boolean }): JSX.Element {
  const [state, setState] = useState<Record<System, boolean>>({ altnix_informativo: initiallyEnabled, altnix_platform: initiallyPlatformEnabled });
  const [pending, start] = useTransition();
  function change(system: System, next: boolean): void {
    if (pending || (next && !clientActive) || next === state[system]) return;
    start(async () => {
      const result = await setClientDigitalExportAction(clientId, next, system);
      if ("error" in result) {
        notify.error("Não foi possível salvar o serviço", result.error);
      } else {
        setState((old) => ({ ...old, [system]: next }));
        notify.success(NAMES[system] + (next ? " vinculado" : " desvinculado"),
          next ? "Cadastro disponível para consulta neste sistema quando a integração estiver habilitada."
          : "Novas consultas cadastrais por este sistema deixam de ser autorizadas. Histórico, mídias, contratos e equipamentos são preservados.");
      }
    });
  }
  return <section className="form-section">
    <h2>Serviços digitais vinculados</h2>
    <p className="helper-text">
      Selecione os serviços utilizados pelo cliente. O cadastro principal permanece no Jornal IR.
      A seleção permite compartilhar somente os dados cadastrais necessários, sem criar contratos,
      cobranças, mídias ou equipamentos e sem alterar operações existentes.
    </p>
    {(Object.keys(NAMES) as System[]).map((system) => (
      <label key={system} style={{ display: "block" }}>
        <input type="checkbox" checked={state[system]}
          disabled={pending || (!state[system] && !clientActive)}
          onChange={(event) => change(system, event.target.checked)} />
        {" "}{NAMES[system]}
      </label>
    ))}
    {pending ? <p className="helper-text" role="status">Salvando...</p> : null}
    {!clientActive && !state.altnix_informativo && !state.altnix_platform ? <p className="helper-text">Ative o cadastro antes de vincular o serviço.</p> : null}
  </section>;
}
