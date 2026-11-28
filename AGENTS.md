# Orientações permanentes para assistentes de código — Jornal IR

Ler, antes de qualquer edição:
- `docs/ACORDOS-E-FONTE-DA-VERDADE.md`
- `docs/STATUS-E-HANDOFF.md`
- `docs/AUDITORIA-GERAL-REQUISITOS-E-PENDENCIAS-2026-10-17.md`

Confirmar diretório, branch, HEAD, status Git; não agir na worktree/backup por engano. Preservar telas, fluxos e comportamento aprovados pelo usuário. Buscar implementação e decisões já existentes antes de alterar ou propor outra. Distinguir código pronto, testes locais, homologação real e produção.

**Método definitivo (17/10/2026):** lotes de **~3 tópicos** por vez — consultar decisões aprovadas → implementar → testar (nada anterior prejudicado) → atualizar `.md` pertinente → commit local → sincronizar GitHub só quando o conjunto estiver pronto e sem risco de deploy automático → publicar na Vercel só quando autorizado → testar no ambiente oficial. Relatar FEITO/FALTA/BLOQUEIOS, atualizar handoff com o usuário e commits.

Sem autorização explícita: nada de push, deploy Vercel, migrations remotas, segredos/`.env`, envio de mensagens, PIX, notas fiscais reais, operações destrutivas ou alterações nas pastas de referência. As branches locais podem conter trabalho não enviado ao GitHub. **Deploys Preview automáticos por commit/branch não são desejados** — ver `git.deploymentEnabled` em `apps/sistema/vercel.json`/`apps/site/vercel.json`.

Quando este arquivo for instalado em um repositório que já possua `AGENTS.md`, **preservar o existente** e integrar as novas regras, sem substituir automaticamente.

## Handoff ChatGPT/Claude/Codex — 18/10/2026

Consultar `docs/REGISTRO-DE-ENTREGAS.md` ANTES de editar. Um agente por vez no mesmo projeto. Ao retomar no VS Code, fazer fetch e inspecionar a branch `feature/assistente-ir-base-20261018` (base `a3d506a`), preservando todos os commits e a branch oficial local. O registro indica a integração segura por fast-forward quando possível e os bloqueios de migration, configuração e testes. Sem deploy ou alteração remota de banco sem autorização explícita.

## Regra de sincronização sob demanda — 18/10/2026

Por decisão expressa do proprietário, o ChatGPT desenvolve na branch remota e registra commits em `docs/REGISTRO-DE-ENTREGAS.md`, **sem atualizar o VS Code no meio do trabalho**. A sincronização de `Site-sistema` será realizada **somente na próxima sessão em que Claude Code ou Codex efetivamente forem usados**. Nesse início, conferir HEAD/status, executar fetch, incorporar TODOS os commits da branch correta com segurança e testar, sem perder trabalho local. Não realizar pull/merge preventivo, push da branch oficial, migrations ou deploys por conta própria.


## Proteção permanente de deploy Vercel (2026-11-28) — conta correta e sem deploy entre contas

**Conta oficial:** `suportealtnix@gmail.com`, escopo `suportealtnix-5004`, time `team_ZOEjrZL5CvliWPx1SWvMYykJ`.
**Conta ANTIGA, proibida para estes projetos:** time `cristians-projects-34074cc3` / `team_ZeE622FeA1dvTu7aFLQwxpLF` (plano hobby, bloqueado por fair use; contém cópias antigas dos projetos). Não apagar projetos/domínios antigos nem transferir recursos.

| Aplicação | Projeto | Project ID | Domínios |
|---|---|---|---|
| Altnix Informativo (`dashboard-next/`) | `altnix-informativo` | `prj_HLZnpRNtpP0ynBMCWS6sCULPDcwR` | painel.altnix.com.br, cliente.altnix.com.br |
| Jornal IR Sistema (`apps/sistema`) | `jornalir-sistema` | `prj_feFmo15MHIg709l6QFW27LLnJhpU` | controle.altnix.com.br |
| Jornal IR Portal (`apps/site`) | `jornalir` | `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV` | só implantar com decisão específica |

**Invariante obrigatório antes de QUALQUER deploy (se qualquer igualdade falhar: `STOP_DEPLOYMENT`):**

    authenticated_team_id == expected_team_id          # `vercel api /v2/user` + `/v2/teams/<id>` com o token em uso
    linked_project_id     == expected_project_id       # `.vercel/project.json` e `/v9/projects/<id>` no time esperado
    target_application    == expected_application      # raiz/app do commit corresponde ao projeto da tabela
    authorized_git_commit == release_commit            # `git rev-parse HEAD` limpo == commit autorizado/enviado ao GitHub

- Nunca identificar o alvo só pelo nome do projeto: sempre `--scope suportealtnix-5004` e vínculo `.vercel/project.json` com `orgId=team_ZOEjrZL5CvliWPx1SWvMYykJ` e o `projectId` da tabela.
- **Não cair automaticamente para outra conta**: se a autenticação não for da conta oficial (ou `VERCEL_TOKEN` de ambiente apontar para a conta antiga), parar e pedir a ação do proprietário. Não usar `vercel link` sem `--scope` explícito (ele também grava `.env.local` e altera `.gitignore`: reverter).
- Sequência: validar conta → projeto → commit → variáveis de produção → `vercel build --prod` local → verificar saída → `vercel deploy --prebuilt --prod --skip-domain` → smoke no URL do deployment → `vercel promote`. Não trocar silenciosamente para build remoto; não criar previews extras; não repetir builds bem-sucedidos.
- Manter deploy automático por Git desligado (`git.deploymentEnabled=false` / ignored build step) e evitar GitHub Actions (usar `[skip ci]` em commits de documentação). Sem upgrade, pagamento ou infraestrutura paga.
