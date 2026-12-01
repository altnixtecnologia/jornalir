import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCommercialSigners } from "../src/lib/contracts/commercialSigners";

const pair = [
 {role:"contratante" as const,name:"Maria da Silva",email:"Maria@Exemplo.com",phone:"(48) 99999-1111"},
 {role:"contratada" as const,name:"João da Silva",email:"joao@exemplo.com"},
];

test("prepara dois representantes com e-mails normalizados",()=>{
 const result=normalizeCommercialSigners(pair);
 assert.equal(result.length,2);
 assert.equal(result[0].email,"maria@exemplo.com");
 assert.equal(result[0].phone,"48999991111");
});
test("novas listas não aceitam testemunha (decisão de 01/12/2026: só CONTRATADA e CONTRATANTE)",()=>{
 assert.throws(()=>normalizeCommercialSigners([...pair,{
   role:"testemunha",name:"Pessoa Testemunha",email:"testemunha@example.com",
 }]),/não têm testemunhas/);
 // representação conjunta continua possível: mais de um representante da mesma parte
 const joint=normalizeCommercialSigners([...pair,{role:"contratante",name:"Sócio Conjunto",email:"socio@example.com"}]);
 assert.equal(joint.filter(row=>row.role==="contratante").length,2);
});
test("não aceita duas vezes o mesmo e-mail",()=>{
 assert.throws(()=>normalizeCommercialSigners([
   pair[0],{...pair[1],email:"MARIA@EXEMPLO.COM"},
 ]),/repita e-mails/);
});
test("requer ao menos um representante de cada parte",()=>{
 assert.throws(()=>normalizeCommercialSigners([
   {...pair[0],role:"contratada",email:"outra@exemplo.com"},pair[1],
 ]),/representante de cada parte/);
});
test("rejeita participantes com endereço de e-mail ou contato inválido",()=>{
 assert.throws(()=>normalizeCommercialSigners([
   pair[0],{...pair[1],email:"invalido"},
 ]),/Confira papel/);
 assert.throws(()=>normalizeCommercialSigners([
   pair[0],{...pair[1],phone:"12"},
 ]),/Confira papel/);
});
test("limita número de participantes e não permite rodada vazia",()=>{
 assert.throws(()=>normalizeCommercialSigners([]),/2 e 10/);
 assert.throws(()=>normalizeCommercialSigners([
   ...pair,...Array.from({length:9},(_,i)=>({
    role:"contratante" as const,name:"Representante "+i,email:"rep"+i+"@example.com",
   })),
 ]),/2 e 10/);
});
