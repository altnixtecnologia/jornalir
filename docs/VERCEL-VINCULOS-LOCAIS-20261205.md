# Vínculos locais da Vercel — regularização preparada (05/12/2026)

Branch local `docs/vercel-vinculos-locais-20261205`. **Aplicado em 05/12/2026 com autorização** (`-Apply`), só nos
6 vínculos da tabela abaixo. Sem projeto novo, sem deploy/build, sem alterar configurações remotas, sem tocar em
credenciais (`auth.json` do CLI, variáveis de ambiente).

## Resultado conferido após `-Apply`

- Site-sistema raiz: sem `project.json`; backup `project.json.time-antigo-20261205.bak` = `prj_517bQN…`/`team_ZeE622…`.
- Site-sistema `apps/sistema`, `captura-visual`/`ir-controle`/`ir-controle-release` `apps/sistema`:
  `prj_feFmo15MHIg709l6QFW27LLnJhpU`/`team_ZOEjrZL5CvliWPx1SWvMYykJ`; backups = `prj_5fwCT7…`/`team_ZeE622…`.
- Site-sistema `apps/site`: `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV`/`team_ZOEjrZL5…`; backup = `prj_517bQN…`/`team_ZeE622…`.
- Vínculos válidos inalterados (sem backup): `captura-visual` raiz, `deploy-468b717a`, `jornalir-integracao-20261127`,
  `migracao-vercel-20261125` (`apps/sistema`, `apps/site`) e `informativo-financeiro-20261127` (outro repositório).
- `git status` do Site-sistema sem alterações (`.vercel` ignorado).

## Origem do `VERCEL_TOKEN` antigo (conferido sem exibir o valor; impressões digitais SHA-256 parciais)

- Definido na **variável de usuário do Windows** (HKCU\Environment); o valor da sessão é o mesmo (herdado). Não está
  em variável de máquina, perfis de shell, `~/.claude/settings.json` nem nas configurações do VS Code.
- Consulta somente leitura com esse token: válido, enxerga **apenas** o time antigo `team_ZeE622…`; **403** no projeto
  oficial `prj_feFmo15M…`. O CLI dá prioridade a `VERCEL_TOKEN` sobre a sessão oficial (`auth.json`).
- Mantido como está (sem exclusão, substituição, revogação ou exposição). Ações que dependem do proprietário:
  remover a variável de usuário do Windows e/ou revogar o token na conta antiga.

## Proteção: `scripts/vercel-guarda-conta.ps1`

Executar antes de qualquer comando `vercel`: `pwsh scripts/vercel-guarda-conta.ps1 -ProjectId <id oficial>`.
Somente leitura; bloqueia (código 1) se `VERCEL_TOKEN` estiver na sessão, se a sessão do CLI estiver ausente,
expirada ou fora do time oficial, se o projeto não for um dos dois oficiais (nome e rootDirectory conferidos) ou se o
vínculo `.vercel` da pasta divergir.

Conferido em 05/12: bloqueia com o `VERCEL_TOKEN` herdado; bloqueia projeto antigo; sem o token, bloqueia porque a
sessão do CLI expirou às 05:19 UTC (o CLI renova no próximo uso no contêiner). O caminho "OK" só poderá ser
observado com a sessão renovada (não renovada agora: sem publicação).

## Projetos oficiais (time `team_ZOEjrZL5CvliWPx1SWvMYykJ`, escopo `suportealtnix-5004`, conferidos pela API em 05/12)

| Aplicação | Projeto | projectId | rootDirectory | Domínios |
|---|---|---|---|---|
| IR Controle | `jornalir-sistema` | `prj_feFmo15MHIg709l6QFW27LLnJhpU` | `apps/sistema` | controle.altnix.com.br, jornalir-sistema-ruby.vercel.app |
| Portal | `jornalir` | `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV` | `apps/site` | jornalir.vercel.app, jornalir-virid.vercel.app |

## Vínculos antigos encontrados (time `team_ZeE622FeA1dvTu7aFLQwxpLF`, conta anterior; API oficial = 404)

| Local | Vínculo atual | Ação proposta |
|---|---|---|
| Site-sistema (raiz) | `prj_517bQNYW…` (jornalir antigo = portal) | **remover** (backup) |
| Site-sistema `apps/sistema` | `prj_5fwCT7UK…` | → `prj_feFmo15M…` |
| Site-sistema `apps/site` | `prj_517bQNYW…` | → `prj_wtPXmg99…` |
| worktree `captura-visual` `apps/sistema` | `prj_5fwCT7UK…` | → `prj_feFmo15M…` |
| worktree `ir-controle` `apps/sistema` | `prj_5fwCT7UK…` | → `prj_feFmo15M…` |
| worktree `ir-controle-release` `apps/sistema` | `prj_5fwCT7UK…` | → `prj_feFmo15M…` |

Já oficiais (inalterados): `captura-visual` raiz (portal), `deploy-468b717a` e `jornalir-integracao-20261127` raiz
(IR Controle), `migracao-vercel-20261125` `apps/sistema`/`apps/site`.

### Por que importa

- Com o token antigo (`VERCEL_TOKEN` do ambiente aponta para a conta anterior), um `vercel` executado nessas pastas
  falaria com a **conta antiga**; com a sessão oficial, falha com 404. Em nenhum caso atinge o projeto certo.
- A raiz do repositório vinculada ao **portal**: um `vercel` por engano na raiz miraria o portal, não o IR Controle.
  Por isso a proposta é remover o vínculo da raiz em vez de "corrigir".
- Os deploys oficiais seguem o procedimento documentado (contêiner, `projectId` explícito), que não usa esses arquivos.

## Como aplicar (quando autorizado)

```powershell
pwsh scripts/regularizar-vinculos-vercel.ps1          # simulação (padrão)
pwsh scripts/regularizar-vinculos-vercel.ps1 -Apply   # aplica
```

- Só altera um `project.json` cujo `orgId` seja o time antigo **e** cujo `projectId` seja um dos dois antigos
  conhecidos; qualquer outro conteúdo fica intacto.
- Antes de alterar, guarda `project.json.time-antigo-20261205.bak` na mesma pasta `.vercel` (ignorada pelo Git).
- Não chama a Vercel; `README.txt` e demais arquivos de `.vercel` ficam como estão.
- Desfazer: renomear o `.bak` de volta para `project.json`.

Simulação e aplicação em 05/12: 1 remoção (raiz) + 5 atualizações, exatamente as da tabela; vínculos oficiais
reconhecidos como inalterados.

Depois de aplicar, antes de qualquer uso do CLI: `Remove-Item Env:VERCEL_TOKEN` na sessão e conferir a conta
(`/v2/user`, `/v2/teams`) — o vínculo correto não substitui essa checagem.
