"use server";

import {createSupabaseServerClient} from "../../lib/supabase/server";
import {readActivationState,type TvActivationState} from "../../lib/tv-pauta/device";

export type TvActivationResult={ok:true;state:TvActivationState}|{ok:false;message:string};

/** Estado atual para o modal (leitura). */
export async function getTvPautaActivationAction():Promise<TvActivationResult>{
  return {ok:true,state:await readActivationState()};
}

/** Liga/desliga a Pauta TV. A autorização real (owner/admin) é aplicada pela função SQL. */
export async function setTvPautaActivationAction(active:boolean):Promise<TvActivationResult>{
  if(typeof active!=="boolean")return {ok:false,message:"Pedido inválido."};
  const db=createSupabaseServerClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user)return {ok:false,message:"Sessão inválida."};
  const {error}=await db.rpc("tv_pauta_set_activation",{p_active:active});
  if(error){
    if(error.code==="42501")return {ok:false,message:"Somente administração pode ligar ou desligar a Pauta TV."};
    if(error.message.includes("module_disabled"))return {ok:false,message:"O módulo Pauta TV está desabilitado."};
    return {ok:false,message:"Não foi possível alterar a Pauta TV. Tente novamente."};
  }
  return {ok:true,state:await readActivationState()};
}
