# Correções finais após a auditoria geral — 30/11/2026

Branches de consolidação (somente local, nada publicado):

- Jornal IR: `consolidacao/jornalir-auditoria-20261130`
- Informativo/Platform: `consolidacao/informativo-auditoria-20261130`

## 1. Pauta TV

| Item | Implementação |
|---|---|
| Botão | "Modo TV 9:16" virou **"Pauta TV"** e abre um modal compacto (`PautaTvControl`). |
| Modal | Chave Desligado ← → Ligado, situação atual (com horário de expiração), formatos 9:16 / 16:9 / 4:3 / 5:4 e botão **Abrir Pauta TV** (desabilitado enquanto desligada). |
| Padrão | **Desligada.** Só liga por clique manual. |
| Expiração | `active_until` = próxima 00:00 de `America/Sao_Paulo`. O estado "ativo" é *derivado* (`active_until > now()`): **sem cron, sem job**. |
| Consultas | Desligada: a página não consulta a Pauta e não abre Realtime. TV aberta: a resposta `{inactive:true}` ou o relógio local (`setTimeout` até `activeUntil`) encerra o ciclo de 5 s / 60 s. |
| Reativação | Exige ligar no Sistema IR e **atualizar a página na TV**. Não existe polling para detectar reativação (o pareamento inicial, que só roda antes de a TV ser autorizada, não mudou). |
| Permissão | Ligar/desligar só `owner`/`admin` (`tv_pauta_is_manager()`, aplicada na função SQL). Demais usuários veem a situação, com a chave desabilitada. |
| Desabilitar o módulo | Coluna `module_enabled` (padrão `true`). Com `false`, o estado nunca fica ativo e ligar é recusado. Decisão administrativa futura, sem alterar código. |
| Formatos | `?formato=9x16|16x9|4x3|5x4`. O painel mantém a proporção escolhida (centralizado, sem distorcer); sem parâmetro continua 9:16, então TVs já pareadas não mudam. As fontes usam `cqh` (altura do próprio painel) com recuo para `vh`. |

Arquivos: `supabase/migrations/20261201150000_tv_pauta_activation.sql` (**8ª migration pendente, local**),
`features/pauta-tv/{PautaTvControl,actions,PautaTvBoard,tvModel}`, `lib/tv-pauta/device.ts`, `app/tv/pauta/page.tsx`.

Funções novas: `tv_pauta_activation_state()` (authenticated), `tv_pauta_set_activation(boolean)` (authenticated, gerente),
`tv_pauta_snapshot_gated(token, data)` (uma única ida ao banco; desligada devolve só `{inactive:true}`).

**Validado em navegador real** (Chrome, `next dev` local, banco local, 6 pautas de teste):

- Modal: desligado → ligar grava `active_until = 2026-12-01 00:00 (Brasília)`; em 390 px o modal cabe (x=15, 360 px, sem rolagem horizontal).
- Proporções medidas: 9:16 → 0,563; 16:9 → 1,778; 4:3 → 1,333; 5:4 → 1,250; 6 cartões sem corte em todas. Painel 9:16 em tela 16:9 e 16:9 em tela vertical ficam centralizados, sem esticar.
- TV pareada (cookie de dispositivo): ligada fez 2 consultas em 12 s; ao desligar, a TV aberta ficou "desligada" em **2,5 s** e fez **0 consultas** nos 20 s seguintes; reativando no servidor, **0 consultas** e a TV continua desligada até atualizar a página (que então volta ao painel).
- Expiração local: com `active_until = agora + 12 s`, o painel se encerrou sozinho (sem resposta do servidor) e houve **0 requisições** nos 70 s seguintes (o refresh de 60 s estava ativo antes).
- SQL (transação com rollback): padrão desligada; sem sessão não gerencia; usuário comum recebe 42501; owner liga e desliga; expiração é 00:00 de Brasília; token inválido → `null`; tabela fechada a `anon`/`authenticated`; módulo desabilitado nunca fica ativo.

Limite honesto: o app de TV (WebView/APK) não foi testado; a verificação foi no Chrome com o mesmo endpoint e cookie. O RPC antigo
`tv_pauta_snapshot` continua executável por `anon` (necessário enquanto o código atual de produção o chama). Como o token só existe em cookie
HttpOnly, o risco é baixo; **após o deploy do código novo**, uma migration posterior pode revogar o acesso direto para que a desativação seja
inevitável também na camada SQL.

## 2. Vulnerabilidades (Jornal IR, `npm audit --omit=dev`, instalação limpa)

Antes: 2 críticas, 10 altas, 26 moderadas. Depois: **0 críticas, 2 altas, 27 moderadas.**

Esclarecimento sobre o aviso do Next.js: o "crítico" do `next` vinha de uma entrada **órfã** `next@14.2.33` no lockfile (nenhum
workspace dependia dela). Os apps `sistema` e `site` usam `next@15.5.29`, e **nenhum dos avisos listados se aplica a 15.5.29**
(todos terminam em ≤ 15.5.28). A entrada órfã foi removida. Resta apenas o `postcss` embutido no Next (ver abaixo).

| Pacote | Situação | Produção? | Decisão |
|---|---|---|---|
| `tar` (crítico) | só na cadeia opcional `pdfjs-dist → canvas → node-pre-gyp`; roda **na instalação** do binário pré-compilado do `canvas`, que o app não usa (usa `@napi-rs/canvas`) | Instalação, não execução | Override restrito: `@mapbox/node-pre-gyp → tar ^7.5.22` (7.5.24). Resolvido. |
| `canvas`, `@mapbox/node-pre-gyp` (altos) | mesma cadeia | idem | Cobertos pelo override; o audit ainda os cita porque a correção "oficial" é a major do pdfjs-dist. |
| `node-forge` 1.4.0 (alto, NFS-e) | dentro do semver | Sim | Atualizado para **1.4.4**. Core: 282/282 testes. |
| `undici` 8.11.2 (alto, NFS-e) | dentro do semver | Sim | Atualizado para **8.14.0**. |
| `markdown-it`, `nanoid`, `source-map-js`, `brace-expansion` | dentro do semver | Sim/transitivo | Atualizados (14.3.3, 3.3.20, 1.3.0, 1.1.22). |
| `pdfjs-dist` 3.11.174 (alto, execução de JS em PDF malicioso) | única correção é a major 4.2.67+/6.x (mudança de worker/ESM) | Sim, no navegador | **Mitigação oficial aplicada**: `isEvalSupported:false` em **todas as 8 chamadas** `getDocument` (a de servidor e a do extrator já tinham). Teste automatizado impede regressão. Major adiada: exige homologação visual de leitor/captura. |
| `@tiptap/*` (moderado, ~25 entradas) | prototype pollution em `mergeAttributes` com chave `__proto__` própria; correção exige 2.x → 3.x | Sim (editor da equipe) | **Adiado.** O conteúdo vem de editores internos autenticados, não de JSON externo. Migração 2→3 do editor exige ciclo de testes próprio. |
| `postcss` embutido em `next@15.5.29` e `next` (alto/moderado) | processa só o CSS do próprio projeto, em build | Não (build) | Sem ação; some quando o Next for atualizado. |

Informativo/Platform:

- `platform-next`: `next 16.3.4 → 16.4.6` (mesma linha 16.x) e `sharp`/`source-map-js` corrigidos → **0 vulnerabilidades**. `next build` passa.
- `dashboard-next`: `nanoid` e `source-map-js` atualizados; restam 2 avisos (postcss embutido no Next 15.5.29, build-time).

O `next` 15.5.29 de `dashboard-next`, `apps/sistema` e `apps/site` **não** foi atualizado: não há aviso aplicável e a major 16 exigiria
ciclo próprio.

## 3. Registros de exibições (833 mil eventos)

Índices existentes: `(client_id, delivery_date)`, `(ad_client_id, delivery_date)`, `(screen_id, delivery_date, completed_at)`,
`(media_id, delivery_date)`, `(playlist_item_id)`, mais a PK `event_id`.

Medição em banco local com **833.402 eventos sintéticos** (25 anunciantes, um com 35%; 4 telas; 174 mídias; 55 dias; 334 MB com índices):

| Consulta | Resultado |
|---|---|
| Contagem tela+playlist+dia (caminho de sincronização) | **2,8 ms** |
| Relatório de provas, anunciante grande, 30 dias (159 mil eventos), página 1 | 58 ms |
| Mesma consulta, página profunda (offset 100 mil) | 53–75 ms |
| Agregado do relatório v2 (159 mil eventos) | 183 ms |

**Conclusão: nenhum índice, tabela de resumo ou compactação é necessária hoje.** Nada foi criado, apagado, resumido ou alterado nos
eventos. Estimativa de crescimento: ~15 mil eventos/dia (≈5,5 milhões/ano com 4 telas); reavaliar quando uma única consulta de relatório
passar de ~1 s ou o volume por anunciante-mês passar de ~1 milhão de linhas.

Uma única alteração de código, de integridade e não de desempenho: a paginação do relatório de provas ordenava só por `completed_at`; a
ordem agora é `completed_at, event_id`. O PostgreSQL não garante ordem estável entre páginas quando há empate. Nos dados sintéticos a
paginação sem desempate também leu todas as linhas (159.092), então **nenhuma perda foi demonstrada**: a mudança é preventiva e sem custo
(página profunda 53 ms).

## 4. Testes e compilações executados (somente afetados)

- Jornal IR, instalação limpa (`npm ci`) em worktree descartável após as mudanças de lock:
  `tsc` de `sistema` e `site`; `next build` de `sistema` e `site`; testes do site 58/58; core (`npm test`) 282/282;
  17 arquivos de teste do sistema relacionados a PDF/Pauta/NFS-e/markdown: 104/104 (um teste textual que fixava a chamada antiga de
  `getDocument` foi atualizado); 2 arquivos de teste novos (`pauta-tv-activation`, `pdfjs-eval-hardening`) e o `pauta-tv-layout` existente aprovados.
- Banco local: migration nova aplicada e `tests/security/tv-pauta-activation-assertions.sql` aprovado.
- Informativo: testes de `delivery-report-groups`, `finance-central-route-contract` e `jornalir-systems-contract` (9/9);
  `tsc` do `dashboard-next`; `next build` do `platform-next`.
- **Não** repetida a auditoria geral nem a suíte completa.

## 5. Riscos remanescentes

1. `pdfjs-dist` 3.x segue na linha 3 (mitigado por `isEvalSupported:false`); atualizar para a major exige homologação visual.
2. `@tiptap` 2.x com aviso moderado (adiado, ver tabela).
3. `postcss` embutido no Next 15.5.29 (build-time).
4. Migration `20261201150000` ainda **não** está em produção; o código novo da Pauta TV **depende** dela (sem ela, `tv_pauta_snapshot_gated`
   não existe e as TVs param de carregar). Aplicar antes do deploy.
5. RPC `tv_pauta_snapshot` ainda executável por `anon` (ver §1).
6. App de TV (WebView) não testado.

## 6. Ordem de publicação (atualizada, nada executado)

Backup → migrations na ordem `20261130100000`, `20261130110000`, `20261201100000`, `20261201110000`, `20261201120000`, `20261201130000`,
`20261201140000`, **`20261201150000`** → Jornal IR → Informativo/Platform (`platform-next` agora em Next 16.4.6) → ativar segredos e flags uma a
uma → APK em etapa própria. A Pauta TV permanece **desligada** após o deploy até alguém ligar no modal.

Reversão da Pauta TV: desligar no modal (ou `update public.tv_pauta_settings set active_until=null`); a tela de TV volta a "desligada" sozinha.
Reversão de dependências: `git revert` dos commits `fix(deps)` restaura os locks anteriores.
