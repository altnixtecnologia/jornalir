import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {ADMIN_BEFORE_BACK_EVENT,resolveAdminBackFallback} from "../src/lib/adminBackNavigation";
const read=(file:string)=>readFileSync(new URL(file,import.meta.url),"utf8");

// Padronização (2026-11-29): um único Voltar por tela administrativa, o global (bolinha com seta).
test("ModuleHeader não renderiza um segundo Voltar e preserva os mini-cards",()=>{
 const header=read("../src/components/admin/ModuleHeader.tsx");
 assert.doesNotMatch(header,/ModuleBackButton/);
 assert.match(header,/module-header-middle/);
 assert.equal(existsSync(new URL("../src/components/admin/ModuleBackButton.tsx",import.meta.url)),false);
 assert.doesNotMatch(read("../src/app/globals.css"),/module-back-button/);
});
test("o Voltar global do AdminShell é o único componente e mantém bolinha com seta e acesso direto seguro",()=>{
 const shell=read("../src/components/admin/AdminShell.tsx");
 assert.equal((shell.match(/<AdminBackButton \/>/g)||[]).length,1);
 const back=read("../src/components/admin/AdminBackButton.tsx");
 assert.match(back,/admin-global-back-arrow/);
 assert.match(back,/resolveAdminBackFallback\(pathname\)/);
 assert.match(back,/dismissTopLayer\(\)/);
});
test("páginas não têm links 'Voltar' próprios duplicando o global",()=>{
 const pages=[
  "../src/app/sistema/financeiro/relatorios/abatimentos/page.tsx","../src/app/sistema/financeiro/relatorios/contratos/page.tsx",
  "../src/app/sistema/financeiro/relatorios/creditos/page.tsx","../src/app/sistema/financeiro/relatorios/recebimentos/page.tsx",
  "../src/app/sistema/editorial/audiencia/page.tsx","../src/app/sistema/editorial/importar-pdf/[candidateId]/page.tsx",
  "../src/app/sistema/configuracoes/tv-pauta/page.tsx","../src/features/editorial/ArticleForm.tsx",
 ];
 for(const page of pages)assert.doesNotMatch(read(page),/Voltar (para|às|aos)|← Voltar/,page);
});
test("destinos de acesso direto equivalem aos antigos links próprios",()=>{
 assert.equal(resolveAdminBackFallback("/sistema/financeiro/relatorios/contratos"),"/sistema/financeiro/relatorios");
 assert.equal(resolveAdminBackFallback("/sistema/financeiro/relatorios/recebimentos"),"/sistema/financeiro/relatorios");
 assert.equal(resolveAdminBackFallback("/sistema/editorial/audiencia"),"/sistema/editorial/materias");
 assert.equal(resolveAdminBackFallback("/sistema/configuracoes/tv-pauta"),"/sistema/configuracoes");
 assert.equal(resolveAdminBackFallback("/sistema/configuracoes"),"/sistema");
});
test("matéria com alterações não salvas mantém a confirmação ao usar o Voltar global",()=>{
 const form=read("../src/features/editorial/ArticleForm.tsx");
 assert.match(form,/addEventListener\(ADMIN_BEFORE_BACK_EVENT/);
 assert.match(form,/event\.preventDefault\(\);\s*void handleBackRef\.current\(\)/);
 assert.match(form,/Sair sem salvar\?/);
 assert.equal(ADMIN_BEFORE_BACK_EVENT,"admin:before-back");
 assert.match(read("../src/components/admin/AdminBackButton.tsx"),/dispatchEvent\(new CustomEvent\(ADMIN_BEFORE_BACK_EVENT/);
});

test("Voltar global respeita o 'cancel' dos diálogos (bloqueios e confirmações das telas)",()=>{
 const back=read("../src/components/admin/AdminBackButton.tsx");
 assert.match(back,/new Event\("cancel", \{ cancelable: true \}\)/);
 assert.match(back,/openDialog\.dispatchEvent\(cancel\)/);
 assert.match(back,/if \(!cancel\.defaultPrevented && openDialog\.open\) openDialog\.close\(\)/);
 // não pode voltar a chamar close() direto, que pulava onCancel (ex.: salvamento em andamento no UsersManager)
 assert.equal((back.match(/openDialog\.close\(\)/g)||[]).length,1);
 const users=read("../src/features/usuarios/UsersManager.tsx");
 assert.match(users,/onCancel=\{\(event\) => \{ if \(pending\) event\.preventDefault\(\)/);
 // modal do editor de PDF trata Escape (com confirmação de captura não salva) e o Voltar o dispara com bubbles
 assert.match(read("../src/features/editorial/PdfVisualCaptureModal.tsx"),/if \(hasPendingSave\) setCloseConfirm\(true\)/);
 assert.match(back,/key: "Escape", code: "Escape", bubbles: true, cancelable: true/);
});
