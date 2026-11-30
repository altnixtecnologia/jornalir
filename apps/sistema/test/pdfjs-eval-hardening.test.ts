import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync,readFileSync,statSync} from "node:fs";
import {join} from "node:path";

function walk(dir:string,out:string[]=[]):string[]{
  for(const name of readdirSync(dir)){
    if(name==="node_modules"||name===".next")continue;
    const p=join(dir,name);
    if(statSync(p).isDirectory())walk(p,out);
    else if(/\.(ts|tsx)$/.test(name))out.push(p);
  }
  return out;
}

// pdfjs-dist 3.x (GHSA-wgrm-67xf-hhpq): a mitigação oficial é isEvalSupported:false.
test("toda chamada a getDocument() desliga isEvalSupported (apps e pacotes)",()=>{
  const roots=["../../site/src","../src","../../../packages/pdf-extraction/src"].map(r=>new URL(r,import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,"$1"));
  let calls=0;
  for(const root of roots)for(const file of walk(root)){
    const source=readFileSync(file,"utf8");
    const re=/getDocument\(\s*\{/g;let m:RegExpExecArray|null;
    while((m=re.exec(source))){
      calls++;
      let depth=0,i=m.index+m[0].length-1,end=i;
      for(;i<source.length;i++){if(source[i]==="{")depth++;else if(source[i]==="}"){depth--;if(depth===0){end=i;break;}}}
      assert.match(source.slice(m.index,end+1),/isEvalSupported:\s*false/,`${file}: getDocument sem isEvalSupported:false`);
    }
  }
  assert.ok(calls>=8,`esperava ao menos 8 chamadas, achou ${calls}`);
});
