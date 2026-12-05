# Dependências locais compartilhadas entre worktrees (inventário de 05/12/2026)

Para não reinstalar dependências a cada worktree, várias pastas `node_modules` em `C:\JornalIR-worktrees` são
**junções do Windows** (encadeadas) para pastas reais em outras cópias. Elas são ignoradas pelo Git.

## Pastas reais (não remover, não reinstalar, não atualizar sem decisão)

| Cópia | Pastas reais |
|---|---|
| `Site-sistema` (checkout principal) | `node_modules`, `apps/sistema/node_modules`, `apps/site/node_modules` |
| `jornalir-integracao-20261127` | `node_modules`, `apps/sistema/node_modules`, `apps/site/node_modules` |
| também reais (independentes) | `captura-visual`, `ir-controle`, `ir-controle-release`, `migracao-vercel-20261125`, `nfse-61-consolidado`, `nfse-webhook-resend` |

## Junções (origem → destino imediato)

| Worktree | `node_modules` (raiz) | `apps/sistema/node_modules` | `apps/site/node_modules` |
|---|---|---|---|
| consolidacao-jornalir-20261130 | jornalir-integracao | jornalir-integracao | jornalir-integracao |
| campainha-eventos-20261204 | consolidacao | Site-sistema | Site-sistema |
| desperdicios-20261204 | consolidacao | Site-sistema | Site-sistema |
| financeiro-finalizacao-20261202 | consolidacao | consolidacao | — |
| fix-listagem-materias-20261201 | consolidacao | consolidacao | — |
| fix-navegacao-editorial-20261201 | consolidacao | consolidacao | — |
| imagens-navegador-20261204 | consolidacao | Site-sistema | — |
| jornal-online-pdf-20261204 | consolidacao | — | Site-sistema |
| permissoes-redes-20261204 | consolidacao | Site-sistema | — |
| portal-cache-20261203 | consolidacao | consolidacao | consolidacao |
| push-cron-p0-20261204 | consolidacao | Site-sistema | — |
| preferencias-notificacao-20261205 | campainha-eventos | campainha-eventos | — |
| consolidacao-20261206 (06/12) | jornalir-integracao (direto) | jornalir-integracao (direto) | jornalir-integracao (direto) |

Resolvendo as cadeias, quase tudo termina em `jornalir-integracao-20261127` (raiz) e em `Site-sistema/apps/sistema`
ou `apps/site`. Atenção: o checkout principal está em outra branch (NFS-e); trocar dependências ali afeta todas as
worktrees ligadas a ele.

Extras de 06/12:
- `consolidacao-20261206/scripts/legacy-audit/node_modules` → `Site-sistema/scripts/legacy-audit/node_modules` (cheerio etc.; mesma origem do `sync-materias-20261204`).
- **Use o `next` de cada app** (`apps/sistema/node_modules/.bin/next`, `apps/site/node_modules/.bin/next`, 15.5.29). O `node_modules/.bin/next` da raiz é 14.2.33 e produz erros falsos (`createClientModuleProxy`, `canvas`).
- A raiz do `Site-sistema` não tem `@pdf-lib/fontkit` (checkout em outra branch); a de `jornalir-integracao-20261127` tem.
- Testes que importam `server-only` exigem `NODE_OPTIONS=--conditions=react-server`; `usuarios-modal-cadastro-compacto` roda da raiz.

## Regras para agentes

- **Não** executar `npm install`/`npm ci`/`npm update` numa worktree com junção (alteraria a pasta real de outra cópia).
  Se uma alteração exigir dependência nova, fazer em worktree com `node_modules` próprio e registrar.
- **Não** usar `rm -rf`, `Remove-Item -Recurse` ou ferramentas de limpeza numa junção: podem apagar o conteúdo do destino.
- Para retirar uma worktree: primeiro desfazer as junções dela com `cmd /c rmdir <caminho-da-junção>` (sem `/s`), depois
  `git worktree remove`.
- Não remover nem mover `jornalir-integracao-20261127`, `consolidacao-jornalir-20261130`, `campainha-eventos-20261204`
  ou o `Site-sistema` enquanto houver junções apontando para eles.
- Testes direcionados podem rodar pelas junções (`node_modules/.bin/tsx --test ...`, `tsc --noEmit -p apps/sistema`)
  sem instalar nada.
- Conferir uma junção: `(Get-Item <caminho> -Force).LinkType` / `.Target`.
