# Orientações permanentes para assistentes de código — Jornal IR

## P0 permanente — controle de transferência (08/12/2026)

- Ler `docs/INCIDENTE-P0-FAST-ORIGIN-TRANSFER-20261208.md` antes de tocar portal, Jornal Online, R2, PDF.js, PWA ou app.
- Arquivo pesado: armazenamento → dispositivo; Vercel só autorização/metadados. Exceção exige causa, medição e aprovação.
- Nunca testar carga/rolagem integral contra produção. Usar Supabase/R2 simulados e registrar requisições, bytes e destino.
- Preservar bucket privado, liberação/retirada por edição, Range/ETag, paginação, prefetch desligado e kill switch isolado.
- Não afirmar causa do incidente sem telemetria que a comprove; separar causas arquiteturais, contribuições conhecidas e
  hipóteses. Sem deploy, push, DNS, migration, conta, plano ou cobrança por inferência deste documento.
- Toda revisão de consumo deve abranger Vercel, Supabase, Cloudflare, GitHub, Meta e demais fornecedores, somando dados,
  CPU/processamento, armazenamento, operações, requisições, automações e custos. Funcionalidade aprovada não basta:
  registrar medição e risco financeiro antes de declarar a otimização concluída.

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

### Atualização 05/12/2026 — vínculos locais, `VERCEL_TOKEN` antigo, guarda e dependências entre worktrees

- **Vínculos locais regularizados** (`scripts/regularizar-vinculos-vercel.ps1 -Apply`): 5 `.vercel/project.json` do time antigo agora apontam para `prj_feFmo15MHIg709l6QFW27LLnJhpU` (`apps/sistema`) / `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV` (`apps/site`); o vínculo da **raiz** do Site-sistema (portal antigo) foi removido. Backups `project.json.time-antigo-20261205.bak` na mesma pasta. Não rodar `vercel` na raiz do repositório.
- **`VERCEL_TOKEN` antigo:** vem da **variável de usuário do Windows** (HKCU\Environment) e é herdado por toda sessão nova; é válido na conta ANTIGA (vê só `team_ZeE622…`, 403 no projeto oficial) e o CLI o prioriza sobre a sessão oficial. Não excluir/revogar/expor sem autorização do proprietário; remover apenas da sessão em uso (`Remove-Item Env:VERCEL_TOKEN` / `unset VERCEL_TOKEN`).
- **Guarda obrigatória antes de qualquer comando `vercel`:** `pwsh scripts/vercel-guarda-conta.ps1 -ProjectId <id oficial>` (somente leitura). Bloqueia se `VERCEL_TOKEN` estiver na sessão, se a sessão do CLI (`%APPDATA%\com.vercel.cli\Data\auth.json`) estiver ausente/expirada/fora do time oficial, se o projeto não for um dos oficiais ou se o vínculo da pasta divergir.
- **Procedimento seguro de publicação (somente com decisão de publicação):** guarda OK → `git archive <commit autorizado>` → contêiner descartável com cópia do `auth.json` (sem `-e VERCEL_TOKEN`) → `vercel pull/build --prod` com o projectId oficial → `vercel deploy --prebuilt --prod --skip-domain --scope suportealtnix-5004` → smoke no URL do deployment → `vercel promote <dpl> --scope suportealtnix-5004` → copiar de volta o `auth.json` se o CLI renovou a sessão → remover o contêiner. Registrar o deployment anterior para rollback (`vercel promote <anterior>`).
- **`node_modules` compartilhados entre worktrees (junções do Windows):** várias worktrees em `C:\JornalIR-worktrees` usam junções encadeadas para dependências reais em `Site-sistema\apps\{sistema,site}\node_modules` e em `jornalir-integracao-20261127\{.,apps\sistema,apps\site}\node_modules`. Não remover, reinstalar ou atualizar essas pastas reais; não usar `rm -rf`/`Remove-Item -Recurse` numa junção (apaga o destino); para retirar uma worktree, primeiro desfazer as junções dela com `cmd /c rmdir <junção>` (sem `/s`). Inventário: `docs/DEPENDENCIAS-LOCAIS-WORKTREES.md`.

## Diretriz definitiva (2026-11-29): simplicidade, reutilização e preservação

Substitui decisões anteriores que tenham aumentado a complexidade ou descaracterizado interfaces.

- **Cadastro:** o Jornal IR é a fonte oficial; CPF/CNPJ identificam o cliente (sem duplicar), usando os IDs e vínculos existentes. Alterou no Jornal → aparece no Informativo; alterou no Informativo → grava no cadastro do Jornal. Preservar as validações originais do Jornal (nada de restrições novas) e **não alterar a estrutura fiscal** por causa de apresentação de campos. Tenants independentes preservados.
- **Financeiro:** Jornal IR = cadastro financeiro, vendas, contratos, serviços, cobranças, contas a receber, pagamentos, recibos, negociações e Asaas. Informativo administrativo = **somente consulta e apresentação** (sem gerenciamento paralelo). Portal do cliente = ver cobranças, pagar, acompanhar confirmação e recibos, sempre com o Jornal como autoridade. Não reativar o financeiro legado do tenant principal.
- **Layout:** a mudança é na **fonte dos dados**, não na aparência. Restaurar a interface imediatamente anterior à centralização (Git) sem reverter o repositório. Só são desejadas: menos espaço em branco, melhor distribuição, cabeçalhos/filtros/linhas compactos e responsividade. Sem nova identidade visual; não remover informação porque a origem mudou.
- **Consumo:** consultas simples, diretas, paginadas e em lote; sem requisição por item, sem polling, sem novos crons ou infraestrutura, sem duplicar dados financeiros.
- **Publicação:** consolidar localmente; uma rodada por aplicação; sem push, deploy, migration de produção, GitHub Actions ou ativação sem autorização; apenas a conta Vercel oficial Suporte Altnix.
- **Regra permanente:** SIMPLICIDADE, REUTILIZAÇÃO E PRESERVAÇÃO. Não criar problemas para justificar soluções, não ampliar escopo, não reabrir decisões do proprietário. Diante de impedimento real: causa comprovada, impacto e solução mínima.

## Diretriz permanente (2026-12-04): otimização consciente

- **Objetivo:** eliminar desperdício real de processamento, armazenamento, consultas e transferências, não economizar a qualquer custo.
- **Custo acumulado:** considerar a infraestrutura inteira (Supabase, Vercel, Cloudflare R2, CloudConvert, API do WhatsApp, domínios e demais integrações). Não contratar serviços pagos novos.
- **Navegador primeiro:** executar no navegador o que for possível (Canvas, Web Workers, Blob, PDF.js, cache local, filtros e cálculos sobre dados já carregados), desde que isso não comprometa segurança, qualidade, desempenho, compatibilidade nem a experiência do usuário, e sem sobrecarregar o aparelho.
- **Nunca no cliente:** credenciais, segredos, validações críticas, operações financeiras ou fiscais e regras de autorização.
- **Prioridade:** desperdício comprovado por medição e solução simples. Não alterar o que já é eficiente por uma possibilidade teórica, nem criar complexidade para uma economia insignificante. Nos relatórios, separar medição real de estimativa.
- **WhatsApp:** são dois projetos distintos. (A) O automático (número exclusivo, API oficial: cobranças, recibos, notificações e códigos) deve ser preservado. (B) O de atendimento da equipe é projeto separado, sem infraestrutura nesta fase.

## Contexto definitivo do portal (decisão do proprietário, 2026-12-04)

- **Fase atual:** `jornalir.vercel.app` em testes e homologação. A operação definitiva começa quando `informativoregional.net` for vinculado ao novo portal.
- **Até lá:**
  - manter a importação incremental do site antigo **somente quando solicitada**;
  - preservar os endereços `r2.dev` atuais;
  - manter o Facebook em homologação;
  - não alterar DNS;
  - não criar subdomínios provisórios;
  - não contratar serviços.
- **Na entrada definitiva** (cada passo com autorização própria):
  - fazer a última sincronização do site antigo e encerrar essas importações;
  - passar a ter como fontes as matérias capturadas dos PDFs das edições e as cadastradas pela equipe;
  - fazer a integração definitiva com as redes sociais;
  - avaliar `midias.informativoregional.net` para o R2.
- **Código preparado para a transição:**
  - nenhum endereço de mídia novo fixo no código: usar as variáveis (`R2_PUBLIC_BASE_URL` etc.);
  - validações que aceitam o host do R2 devem aceitar uma lista, com o `r2.dev` sempre incluído;
  - links históricos `r2.dev` nunca são reescritos no banco sem lote auditado e aprovado.
- **Correções independentes:** a correção das permissões das redes sociais (branch `fix/permissoes-redes-sociais-20261204`) é publicada separadamente, sem vínculo com DNS nem com os módulos de otimização.
- **WhatsApp de atendimento:** a infraestrutura está sendo tratada à parte, na Oracle Cloud, por outro agente. Não alterar esse módulo aqui. O WhatsApp automático, número exclusivo de cobranças, recibos e notificações, é preservado.

## Diretriz permanente (2026-12-04): campainha, navegador e controle de consumo

- **Campainha:** a função não procura o acontecimento quando há forma mais eficiente de ser avisada. A alteração
  relevante emite um sinal mínimo (quando possível com os dados suficientes para dispensar nova consulta); só a função
  ou o usuário interessado é despertado, busca o necessário, executa e volta ao repouso. A sinalização não pode criar
  consultas periódicas próprias. **Não impor** eventos onde o periódico for mais simples, confiável ou eficiente
  (publicação programada, vencimentos, segurança, recuperação de falhas, validade de sessão).
- **Classificar antes de mudar:** A manter · B otimizar · C eventos · D navegador · E eliminar · F periódico necessário.
  Cada proposta depende de aprovação individual do proprietário.
- **Proteções obrigatórias em eventos:**
  - idempotência e deduplicação;
  - 1 aviso por transação;
  - lote máximo por execução;
  - retentativas limitadas;
  - recuperação periódica com condição;
  - sem loops entre gatilhos e funções;
  - desligamento emergencial por flag.

  Nenhuma cobrança, publicação ou mensagem passa a ser disparada por gatilho novo sem revisão. Nada de credenciais ou
  regras de segurança no navegador.
- **Sessões e abas:** uma aba líder por navegador para trabalho compartilhado; recursos soltos com a aba oculta só
  quando o retorno reconcilia; sem logout automático nem suspensão indiscriminada; preservar formulários, uploads, avisos
  e som (push).
- **Consumo durante o desenvolvimento:**
  - priorizar análise estática e relatórios existentes;
  - sem carga ou varredura em produção;
  - não repetir medições;
  - sem builds desnecessários nem testes pesados simultâneos;
  - sem serviços, crons ou conexões criados só para medir;
  - consumo significativo exige aviso prévio.
- **Exceções justificadas (aprovadas pelo proprietário, mantidas como estão):** Financeiro/Asaas; WhatsApp automático; Instagram/Facebook; publicações programadas e liberação de edições; renovação de tokens; rotação local de anúncios; TV da Pauta a 15 s (60 s com a aba oculta). Funcionam por periodicidade ou integração própria por serem mais simples, confiáveis ou exigidos pelo serviço externo; mudar qualquer uma exige nova aprovação individual. Não aplicar D5 nem unificar os 4 crons sem decisão específica.
- **Medir antes e depois**, separando medido de estimado, e processamento, transferência, consultas e custo comprovado.
- Referência: `docs/REVISAO-ARQUITETURAL-EVENTOS-20261204.md`.

## Diretriz definitiva (2026-12-06): desenvolvimento local, publicação agrupada e controle permanente de consumo

- **Desenvolver e consolidar localmente** todas as melhorias antes de publicar. Agrupar alterações em uma frente local
  de integração; publicar **por projeto** (IR Controle, portal) em lotes decididos pelo proprietário. Deploy por
  alteração individual só em **urgência autorizada**.
- **Reaproveitar** testes, builds, auditorias e medições já aprovados: repetir só o que a alteração ou a integração
  realmente modificou, e agrupar as verificações finais de cada lote. Sem builds ou auditorias repetitivos.
- **Navegador e dispositivo primeiro** e **eventos reais em vez de consultas constantes**, quando adequado (ver as
  diretrizes de 04/12/2026; prazos de cache são mecanismo de recuperação, não atraso intencional).
- **Monitorar** CPU, memória, invocações de função, transferência de dados, Realtime (conexões, WAL, `list_changes`) e
  consumo do GitHub (Actions, armazenamento) — com retratos antes/depois de cada publicação, separando medido de estimado.
- **Antes de cada publicação:** conferir os limites disponíveis dos planos (Vercel, Supabase, R2, GitHub) e o consumo
  atual; registrar no relatório.
- **Sem custo novo sem autorização:** nenhum serviço, plano, cron, conexão permanente ou recurso pago adicional sem
  decisão explícita do proprietário.
- Código presente na consolidação **não significa ativação**: recursos experimentais entram desligados (variável
  ausente, interruptor no banco, job inativo) e só são ligados por decisão separada.

## Segurança: SUPABASE_ACCESS_TOKEN e credenciais (regra permanente, 14/12/2026)

- O token da Management API do Supabase fica **somente** no cofre DPAPI `C:\Users\caber\AltnixSecrets\Shared\supabase-access.env.dpapi`. Não existe mais variável de ambiente permanente; nunca guardar na Vercel, no GitHub, em `.env`, em documentação ou na conversa.
- Consultas e migrations: usar `C:\Users\caber\AltnixSecrets\Tools\sb-sql.ps1 -Ref JornalIR|Informativo|Platform -Sql "..."`. Scripts que leem `$env:SUPABASE_ACCESS_TOKEN`: carregar no processo com `. C:\Users\caber\AltnixSecrets\Tools\Use-SupabaseToken.ps1`. Gestão do cofre: `sb-token.ps1` (Status, ImportNextFromClipboard, Validate, Promote, RemoveOld). Procedimento: `docs/PROCEDIMENTO-TOKEN-SUPABASE.md` (repositório Jornal IR).
- **Proibido:** `Invoke-RestMethod`/`curl` direto com o token; exibir, serializar ou registrar exceções, cabeçalhos, `ErrorRecord`, `-Verbose`/`--debug`, `$env:` de credenciais ou o conteúdo da área de transferência; colar credenciais em arquivos. Erros devem passar por `Hide-SupabaseSecrets` (já embutido nos scripts).
- DPAPI abre só com o usuário Windows `caber`. Se um agente em sandbox não conseguir ler o cofre, pedir aprovação para rodar fora do sandbox; nunca copiar o token para contornar.
- Qualquer exposição acidental de credencial deve ser registrada como pendência de segurança e comunicada ao proprietário; rotação e revogação são decisões do proprietário.
