/**
 * "testemunha" permanece no tipo SOMENTE para ler listas históricas. Decisão do proprietário (01/12/2026): contratos
 * assinados eletronicamente pelo sistema não têm testemunhas; novas listas aceitam só CONTRATANTE e CONTRATADA
 * (representantes legais assinam em nome da respectiva parte).
 */
export type CommercialSignerRole = "contratante" | "contratada" | "testemunha";
export const NEW_SIGNER_ROLES: ReadonlyArray<CommercialSignerRole> = ["contratante", "contratada"];
export const NO_WITNESS_MESSAGE =
  "Contratos assinados eletronicamente pelo sistema não têm testemunhas: assinam somente a CONTRATADA e o CONTRATANTE (por seus representantes legais). Remova a testemunha da lista.";
export interface CommercialSignerDraft {
  role: CommercialSignerRole;
  name: string;
  email: string;
  phone?: string;
}
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validação paralela à RPC: segurança final sempre revalidada no banco. */
export function normalizeCommercialSigners(
  entries:CommercialSignerDraft[],
):CommercialSignerDraft[] {
  if (!Array.isArray(entries) || entries.length<2 || entries.length>10) {
    throw new Error("Informe entre 2 e 10 signatários.");
  }
  const seen=new Set<string>();
  const output=entries.map(entry=>{
    const role=entry.role;
    const name=String(entry.name??"").trim().replace(/\s+/g," ");
    const email=String(entry.email??"").trim().toLowerCase();
    const phone=String(entry.phone??"").replace(/\D/g,"");
    if (role==="testemunha") throw new Error(NO_WITNESS_MESSAGE);
    if (!NEW_SIGNER_ROLES.includes(role) ||
        name.length<3 || name.length>180 || email.length>254 ||
        !emailPattern.test(email) || (phone && (phone.length<10 || phone.length>13))) {
      throw new Error("Confira papel, nome, e-mail e telefone de cada signatário.");
    }
    if(seen.has(email)) throw new Error("Não repita e-mails na mesma rodada.");
    seen.add(email);
    return {role,name,email,phone};
  });
  if(!output.some(row=>row.role==="contratante") ||
     !output.some(row=>row.role==="contratada")) {
    throw new Error("Informe pelo menos um representante de cada parte.");
  }
  return output;
}
