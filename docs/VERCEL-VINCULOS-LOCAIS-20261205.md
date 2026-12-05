# Vínculos locais da Vercel — regularização preparada (05/12/2026)

Branch local `docs/vercel-vinculos-locais-20261205`. **Nada aplicado.** Sem projeto novo, sem deploy, sem alterar
configurações do projeto na Vercel, sem tocar em credenciais (`auth.json` do CLI, variáveis de ambiente).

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

Simulação executada em 05/12: 1 remoção (raiz) + 5 atualizações, exatamente as da tabela; vínculos oficiais
reconhecidos como inalterados.

Depois de aplicar, antes de qualquer uso do CLI: `Remove-Item Env:VERCEL_TOKEN` na sessão e conferir a conta
(`/v2/user`, `/v2/teams`) — o vínculo correto não substitui essa checagem.
