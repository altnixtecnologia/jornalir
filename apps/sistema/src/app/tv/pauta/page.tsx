import {cookies} from "next/headers";
import {createSupabaseServerClient} from "../../../lib/supabase/server";
import {loadAgendaWorkspaceData,normalizeAgendaDate} from "../../../features/agenda/agendaData";
import {PautaTvBoard,PautaTvOff} from "../../../features/pauta-tv/PautaTvBoard";
import {PairingTvClient} from "../../../features/pauta-tv/PairingTvClient";
import {parseTvAspect,toTvPautaSnapshot} from "../../../features/pauta-tv/tvModel";
import {readActivationState,readDeviceSnapshot,TV_COOKIE} from "../../../lib/tv-pauta/device";

export const dynamic="force-dynamic";

function first(value:string|string[]|undefined):string|undefined {
 return Array.isArray(value)?value[0]:value;
}

/** TV autorizada: só leitura da pauta. Não solicita login nem senha no aparelho. */
export default async function PautaTvPage({
 searchParams,
}:{
 searchParams?:Promise<Record<string,string|string[]|undefined>>;
}):Promise<JSX.Element>{
 const params=await searchParams;
 const date=normalizeAgendaDate(first(params?.date));
 const aspect=parseTvAspect(first(params?.formato));
 // Primeiro o vínculo do dispositivo, independentemente do Supabase Auth.
 const store=await cookies();
 const token=store.get(TV_COOKIE)?.value;
 if(token){
   // Consulta única: desligada devolve só {inactive:true}, sem dados da Pauta.
   const reading=await readDeviceSnapshot(date);
   if(reading&&"inactive" in reading)return <PautaTvOff aspect={aspect}/>;
   if(reading)return <PautaTvBoard snapshot={reading} aspect={aspect} deviceMode/>;
 }
 // Navegadores internos já autenticados mantêm a opção de visualização web.
 const db=createSupabaseServerClient();
 const {data:{user},error}=await db.auth.getUser();
 if(!error&&user){
   const activation=await readActivationState();
   // Desligada: não carrega a Pauta nem abre Realtime.
   if(!activation.active)return <PautaTvOff aspect={aspect}/>;
   try{
     const data=await loadAgendaWorkspaceData(date);
     if(data.access.pautaRead)return <PautaTvBoard snapshot={{...toTvPautaSnapshot(data),activeUntil:activation.activeUntil}} aspect={aspect}/>;
   }catch{/* Sem permissão de Pauta: não revelar registros. */}
 }
 // Primeira ativação: código temporário na TV, autorização no Sistema IR.
 // Nunca encaminhar a TV para a tela de login.
 return <PairingTvClient/>;
}
