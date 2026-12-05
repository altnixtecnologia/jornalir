import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {msUntilExpiry,parseTvAspect,tvAspectParam,tvPautaAspects} from "../src/features/pauta-tv/tvModel";

const read=(p:string)=>readFileSync(new URL(p,import.meta.url),"utf8").replace(/\r\n/g,"\n");

test("Pauta TV: quatro formatos; valor desconhecido cai em 9:16 (TVs já pareadas)",()=>{
  assert.deepEqual([...tvPautaAspects],["9:16","16:9","4:3","5:4"]);
  assert.equal(parseTvAspect(undefined),"9:16");
  assert.equal(parseTvAspect("lixo"),"9:16");
  for(const a of tvPautaAspects)assert.equal(parseTvAspect(tvAspectParam(a)),a);
});

test("Pauta TV: expiração calculada localmente, sem servidor",()=>{
  const now=Date.parse("2026-11-30T20:00:00Z");
  assert.equal(msUntilExpiry(null,now),null);
  assert.equal(msUntilExpiry("invalido",now),null);
  assert.equal(msUntilExpiry("2026-12-01T03:00:00Z",now),7*3600*1000);
  assert.equal(msUntilExpiry("2026-11-30T19:00:00Z",now),0);
  assert.equal(msUntilExpiry("2030-01-01T00:00:00Z",now),2147483647);
});

test("Pauta TV: migration expira à meia-noite de Brasília, sem cron, desligada por padrão",()=>{
  const sql=read("../../../supabase/migrations/20261201150000_tv_pauta_activation.sql");
  assert.match(sql,/date_trunc\('day',now\(\) at time zone 'America\/Sao_Paulo'\)\+interval '1 day'/);
  assert.doesNotMatch(sql,/cron\.schedule/);
  assert.match(sql,/active_until timestamptz,/); // nulo = desligada
  assert.match(sql,/module_enabled boolean not null default true/);
  assert.match(sql,/tv_pauta_is_manager\(\)/);
  assert.match(sql,/revoke all on public\.tv_pauta_settings from public,anon,authenticated/);
});

test("Pauta TV: TV aberta interrompe consultas (resposta inactive e expiração) e não cria polling novo",()=>{
  const board=read("../src/features/pauta-tv/PautaTvBoard.tsx");
  assert.match(board,/"inactive" in next/);
  assert.match(board,/msUntilExpiry\(activeUntil\)/);
  assert.match(board,/if\(!deviceMode\|\|halted\)return;/);
  assert.match(board,/if\(deviceMode\|\|halted\)return;/);
  // continuam exatamente os dois temporizadores de consulta (dispositivo e sessão de 60 s); dispositivo em 15 s desde 04/12/2026 (D3)
  assert.equal((board.match(/setInterval\(\(\)=>\{void refresh\(\);\},TV_DEVICE_POLL_MS\)/g)??[]).length,1);
  assert.match(board,/const TV_DEVICE_POLL_MS=15_000;/);
  assert.equal((board.match(/60000\)/g)??[]).length,1);
});

test("Pauta TV: página não consulta a Pauta quando desligada e o botão abre o modal",()=>{
  const page=read("../src/app/tv/pauta/page.tsx");
  assert.match(page,/"inactive" in reading/);
  assert.match(page,/!activation\.active\)return <PautaTvOff/);
  const agenda=read("../src/features/agenda/AgendaWorkspace.tsx");
  assert.match(agenda,/<PautaTvControl focusDate=/);
  assert.doesNotMatch(agenda,/Modo TV 9:16/);
  const control=read("../src/features/pauta-tv/PautaTvControl.tsx");
  assert.match(control,/Desligado/);assert.match(control,/Ligado/);
  assert.match(control,/Abrir Pauta TV/);
  assert.doesNotMatch(control,/setInterval/); // sem polling para detectar reativação
});
