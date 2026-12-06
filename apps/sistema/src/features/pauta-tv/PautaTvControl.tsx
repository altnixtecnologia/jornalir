"use client";
import {useEffect,useState,useTransition} from "react";
import {tvAspectParam,tvPautaAspects,type TvPautaAspect} from "./tvModel";
import {getTvPautaActivationAction,setTvPautaActivationAction} from "./actions";

type State={moduleEnabled:boolean;active:boolean;activeUntil:string|null;canManage:boolean};

function untilLabel(value:string|null):string {
  return value?new Date(value).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"";
}

/** Botão "Pauta TV" + modal compacto (liga/desliga, formato e abertura). */
export function PautaTvControl({focusDate}:{focusDate:string}):JSX.Element {
  const [open,setOpen]=useState(false);
  const [state,setState]=useState<State|null>(null);
  const [aspect,setAspect]=useState<TvPautaAspect>("9:16");
  const [message,setMessage]=useState("");
  const [pending,startTransition]=useTransition();

  useEffect(()=>{
    if(!open)return;
    let alive=true;
    setMessage("");
    // Uma leitura ao abrir o modal; sem polling.
    void getTvPautaActivationAction().then(result=>{
      if(!alive)return;
      if(result.ok)setState(result.state);else setMessage(result.message);
    });
    return ()=>{alive=false;};
  },[open]);

  useEffect(()=>{
    if(!open)return;
    const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false);};
    window.addEventListener("keydown",onKey);
    return ()=>window.removeEventListener("keydown",onKey);
  },[open]);

  const toggle=()=>{
    if(!state||!state.canManage||!state.moduleEnabled)return;
    const next=!state.active;
    startTransition(async()=>{
      const result=await setTvPautaActivationAction(next);
      if(result.ok){setState(result.state);setMessage("");}else setMessage(result.message);
    });
  };
  const href="/tv/pauta?date="+encodeURIComponent(focusDate)+"&formato="+tvAspectParam(aspect);
  const on=state?.active===true;

  return <>
    <button type="button" className="pauta-tv-link" onClick={()=>setOpen(true)}>▣ Pauta TV</button>
    {open?<div className="pauta-tv-modal-backdrop" role="presentation"
      onMouseDown={event=>{if(event.target===event.currentTarget)setOpen(false);}}>
      <div className="pauta-tv-modal" role="dialog" aria-modal="true" aria-labelledby="pauta-tv-title">
        <header><h2 id="pauta-tv-title">Pauta TV</h2>
          <button type="button" aria-label="Fechar" onClick={()=>setOpen(false)}>×</button></header>
        <div className="pauta-tv-switch-row">
          <span className={on?"":"is-current"}>Desligado</span>
          <button type="button" role="switch" aria-checked={on} aria-label="Pauta TV"
            className={"switch-control"+(on?" is-on":"")}
            disabled={pending||!state||!state.canManage||!state.moduleEnabled} onClick={toggle}>
            <span className="switch-track"><span className="switch-thumb"/></span>
          </button>
          <span className={on?"is-current":""}>Ligado</span>
        </div>
        <p className="pauta-tv-status" role="status">
          {!state?"Verificando…":!state.moduleEnabled?"Módulo desabilitado.":on
            ?"Situação: ligada até "+untilLabel(state.activeUntil)+" (no máximo 24 h após ligar; Brasília)."
            :"Situação: desligada. A ativação é manual e expira 24 horas depois de ligada."}
        </p>
        {state&&!state.canManage&&state.moduleEnabled?<p className="pauta-tv-hint">Somente a administração pode ligar ou desligar.</p>:null}
        {message?<p className="pauta-tv-error" role="alert">{message}</p>:null}
        <fieldset className="pauta-tv-aspects">
          <legend>Formato</legend>
          {tvPautaAspects.map(item=><label key={item} className={item===aspect?"is-selected":""}>
            <input type="radio" name="tv-aspect" checked={item===aspect} onChange={()=>setAspect(item)}/>{item}
          </label>)}
        </fieldset>
        {on
          ?<a className="agenda-primary pauta-tv-open" href={href} target="_blank" rel="noopener noreferrer">Abrir Pauta TV</a>
          :<button type="button" className="agenda-primary pauta-tv-open" disabled>Abrir Pauta TV</button>}
        <p className="pauta-tv-hint">TV já aberta: ao ser desligada ou expirar, para de consultar. Para reativar, atualize a página na TV.</p>
      </div>
    </div>:null}
  </>;
}
