import "server-only";
import {createHash} from "node:crypto";
import {createSupabaseAdminClient} from "../supabase/admin";
import {buildContinuityStatement,type ContinuityStatement} from "../contracts/continuityAcceptance";
import {validateContractTerms} from "../contracts/commercialContractTerms";

export interface CommercialInvitation {
 id:string; request_id:string; participant_id:string;
 status:"pending"|"signed"|"revoked"; expires_at:string;
 verified_at:string|null; verified_user_id:string|null; signed_at:string|null;
 commercial_signature_participants:{
  signer_name:string;signer_email:string;signer_role:string;signing_order:number;
 };
 commercial_signature_requests:{
  status:"pending"|"completed"|"cancelled";preparation_id:string;
  commercial_signature_preparations:{
   document_id:string;commercial_contract_documents:{
    title:string;file_reference:string;sha256:string;package_id:string;service_id?:string|null;
   };
  };
 };
}
export function commercialTokenHash(token:string):string {
 return createHash("sha256").update(token,"utf8").digest("hex");
}
export async function findCommercialInvitation(token:string):Promise<CommercialInvitation|null> {
 if(!/^[a-f0-9]{64}$/i.test(token)) return null;
 const admin=createSupabaseAdminClient();
 const {data,error}=await admin.from("commercial_signature_invitations")
  .select("id,request_id,participant_id,status,expires_at,verified_at,verified_user_id,signed_at,commercial_signature_participants(signer_name,signer_email,signer_role,signing_order),commercial_signature_requests(status,preparation_id,commercial_signature_preparations(document_id,commercial_contract_documents(title,file_reference,sha256,package_id,service_id)))")
  .eq("token_sha256",commercialTokenHash(token)).maybeSingle();
 if(error||!data) return null;
 return data as unknown as CommercialInvitation;
}
export function commercialInvitationPending(invite:CommercialInvitation):boolean {
 return invite.status==="pending"&&invite.commercial_signature_requests.status==="pending"
   &&Date.parse(invite.expires_at)>Date.now();
}

/** Texto de aceite de continuidade aplicável ao documento do convite (null quando não há serviço recorrente com renovação). */
export async function continuityStatementForInvitation(invite:CommercialInvitation):Promise<ContinuityStatement|null> {
 const doc=invite.commercial_signature_requests.commercial_signature_preparations.commercial_contract_documents;
 const admin=createSupabaseAdminClient();
 const [terms,services]=await Promise.all([
  admin.from("commercial_contract_package_terms").select("terms").eq("package_id",doc.package_id).maybeSingle(),
  (()=>{
   let query=admin.from("commercial_contract_services").select("id,service_channel,source_snapshot,service_recurrence,auto_renewal_enabled").eq("package_id",doc.package_id);
   if(doc.service_id) query=query.eq("id",doc.service_id);
   return query;
  })(),
 ]);
 if(terms.error||services.error||!terms.data) return null;
 const checked=validateContractTerms((terms.data as {terms:unknown}).terms,undefined,{policy:false});
 if(!checked.ok) return null;
 return buildContinuityStatement(checked.value,(services.data??[]) as Array<{service_channel:string;source_snapshot:Record<string,unknown>|null;service_recurrence?:string|null;auto_renewal_enabled?:boolean|null}>);
}
