# Instruções permanentes — Jornal IR / Claude Code

**LEIA ANTES DE QUALQUER ANÁLISE, EDIÇÃO OU COMMIT:**

## P0 permanente — transferência de arquivos (08/12/2026)

- PDFs, capas, vídeos, imagens e outros arquivos pesados não podem atravessar Vercel Functions quando o armazenamento
  puder entregá-los diretamente. A Vercel serve autorização/metadados pequenos; o dispositivo processa e o R2 entrega.
- Jornal Online: bucket R2 privado + autorização por edição efetivamente liberada; URLs opacas do Worker, Range/ETag,
  PDF.js sob demanda, acervo paginado e nenhum PDF usado como capa. Proxy Vercel pesado é contingência explícita,
  desligada por padrão. Preservar retirada: item inativo/agendado não entrega bytes.
- Toda mudança que possa aumentar transferência exige medição local com serviços simulados, origem/destino dos bytes e
  separação entre fato, inferência e hipótese. Proibido teste de carga, rolagem integral automatizada ou varredura em
  produção. Monitorar Vercel e R2 antes do limite, sem polling pesado novo.
- Interruptores independentes: `JORNAL_ONLINE_ENABLED` no portal e `DELIVERY_ENABLED` no Worker. Não desligar os demais
  módulos do portal para conter apenas o Jornal Online. Referência: `docs/INCIDENTE-P0-FAST-ORIGIN-TRANSFER-20261208.md`.
- Avaliação de consumo é sempre ponta a ponta: Vercel, Supabase, Cloudflare, GitHub, Meta e qualquer outro fornecedor
  envolvido. Contabilizar transferência, processamento, armazenamento, operações, requisições, automações e custo,
  inclusive cotas compartilhadas. Teste funcional verde não conclui otimização sem medição e orçamento operacional.

1. `docs/ACORDOS-E-FONTE-DA-VERDADE.md` (decisões do usuário, UX aprovada, limites e definição de pronto).
2. `docs/STATUS-E-HANDOFF.md` (estado dos lotes, commits locais e tarefas abertas).
3. `docs/AUDITORIA-GERAL-REQUISITOS-E-PENDENCIAS-2026-10-17.md` (varredura das conversas, critérios de aceite e pendências por módulo).

As instruções nesses documentos são obrigatórias para este projeto, mas não prevalecem sobre pedidos explícitos mais recentes do usuário. Atualize o handoff depois de cada lote e as decisões quando forem aprovadas/revisadas pelo usuário.

**Obrigatório:** antes de trabalhar, `pwd`, `git status -sb`, `git rev-parse HEAD` e identificação da pasta. Só alterar a pasta oficial `Site-sistema`; preservar backup e worktrees. Consultar implementação atual antes de fazer nova funcionalidade; nunca reverter UX aprovada silenciosamente.

**Método definitivo de trabalho (registrado em 17/10/2026)** — lotes de **~3 tópicos coerentes** por vez, sempre nesta ordem:
1. Consultar decisões/funcionalidades aprovadas (docs listados acima).
2. Implementar os ~3 tópicos localmente.
3. Testar e conferir que nada anterior foi prejudicado.
4. Atualizar a documentação `.md` pertinente (`STATUS-E-HANDOFF.md` sempre; `ACORDOS-E-FONTE-DA-VERDADE.md` só se uma decisão mudou).
5. Fazer commit(s) locais.
6. Sincronizar com o GitHub (`git push`) somente quando o conjunto estiver pronto **e** confirmado que não dispara Preview/produção automático.
7. Publicar na Vercel somente quando autorizado explicitamente (deploy manual/controlado).
8. Testar as funcionalidades no ambiente oficial após a publicação.
Entregar de cada vez FEITO/FALTA/BLOQUEIOS e testes reais versus mocks.

**Proibido sem autorização explícita:** push, deploy Vercel, migrations remotas, cobrança real, WhatsApp/e-mail reais, nota fiscal real, alteração de segredos/`.env`, mudanças destrutivas, alterações nas pastas antigas ou merge aleatório de branches. Não confundir compilação com funcionalidade homologada. **Deploys Preview automáticos por commit/branch não são desejados** — ver `apps/sistema/vercel.json`/`apps/site/vercel.json` (`git.deploymentEnabled`) e a seção de deploy em `docs/ACORDOS-E-FONTE-DA-VERDADE.md`.

Se outros arquivos `CLAUDE.md` já existirem ao instalar estas instruções, **não sobrescrevê-los**; mesclar cuidadosamente preservando regras antigas e adicionar referências aos docs.

## Alternância de agentes — Assistente IR (18/10/2026)

Antes de iniciar novo lote, ler também `docs/REGISTRO-DE-ENTREGAS.md`, fazer `git fetch origin` e conferir a branch `feature/assistente-ir-base-20261018`. A branch oficial local NÃO recebe automaticamente os commits do ChatGPT; integrar TODOS os commits da feature por fast-forward apenas com worktree limpa e histórico compatível. Um agente por vez no projeto, nunca dois operadores escrevendo simultaneamente. Não fazer deploy, migration remota ou alteração de segredos sem autorização.

## REGRA APROVADA — sincronizar o VS Code SOMENTE ao voltar a usar Claude/Codex (18/10/2026)

Enquanto o ChatGPT estiver trabalhando diretamente no GitHub, **NÃO pedir nem realizar sincronização do VS Code/OneDrive a cada commit**. Ele trabalha somente em branch própria e registra TODOS os commits e pendências em `docs/REGISTRO-DE-ENTREGAS.md`. A pasta local `Site-sistema` permanece intocada nesse período.

**Somente quando o usuário decidir iniciar nova sessão do Claude Code ou Codex**, a PRIMEIRA tarefa do agente será conferir os arquivos e o Git local, fazer `git fetch origin`, ler o registro de entregas, e então incorporar a totalidade da branch do ChatGPT de forma segura (fast-forward quando cabível). Verificar conflitos, testar e registrar novo HEAD. Nunca sincronizar parcialmente, nunca descartar mudanças locais, nunca fazer deploy automático. A sincronização local não é pré-requisito para o ChatGPT continuar programando no GitHub.

## Handoff remoto pendente — Agenda/Pauta (20/10/2026)
Na **próxima sessão local do Claude Code/Codex**, ler `docs/AGENDA_EQUIPE_MOBILE_AUDITORIA_HANDOFF_20261020.md` e buscar a branch remota `feature/agenda-mobile-sync-auditoria-20261020`. Primeiro verificar `pwd`, `git status -sb`, branch, HEAD e worktrees; preservar alterações locais e as branches dos outros agentes. Não integrar parcialmente nem sobrescrever; não fazer migrations remotas, push adicional ou Vercel deploy sem autorização. O usuário exige atualização local somente ao voltar a usar Claude/Codex. O ChatGPT **não** atualizou a pasta local.

## Novo lote remoto depois do seu relatório (20/10/2026)
A Claude validou a **primeira etapa** da Agenda em checkout local isolado no HEAD `b53bb06`. O ChatGPT fez depois a **segunda etapa** de unificação Agenda↔Pauta na mesma branch remota, com nova migration `20261020204121_agenda_pauta_unified_source_20261020.sql` (a primeira migration `20261020155100...` permanece pendente). Ao retomar Claude/Codex, executar fetch e ler `docs/AGENDA_EQUIPE_MOBILE_AUDITORIA_HANDOFF_20261020.md`; os testes anteriores não homologam a segunda etapa. Preservar os 4 commits Android e stash; não aplicar migrations remotas ou fazer Vercel deploy sem pedido expresso.

## 20/10/2026 — AGENDA E PAUTA PUBLICADAS: ESTADO FINAL CONFIRMADO
A versão de sistema da Agenda/Pauta foi publicada na Vercel PRODUCTION, deployment `dpl_7BZUuoRTtNr7xDZ5uS3tjvYPwLgY`, commit de código `46c0f17595f4404f9874a6b1a9fbb518b74730b9`, status READY, domínio `controle.altnix.com.br` confirmado. Staging READY `dpl_2PoV84isbHBgpqQuXkWjemzseMgK` do mesmo commit. Três migrations foram APLICADAS com sucesso no projeto Supabase `site-system-ir` na seguinte ordem e com as versões reais do ledger: `20261020204050_agenda_team_permissions_progress_audit_20261020`, `20261020204121_agenda_pauta_unified_source_20261020`, `20261020204306_agenda_internal_trigger_exec_hardening_20261020`. Os arquivos SQL do GitHub foram renomeados para os mesmos nomes/versões reais neste commit para evitar reexecução inadvertida. NUNCA reaplicar estes SQLs no projeto remoto; conferir sempre o ledger primeiro. A primeira e segunda migrations foram também verificadas juntas em transação com ROLLBACK, com testes reversíveis de criação de pauta, conclusão individual, reabertura, edição, sincronização e auditoria; dados de teste não persistiram. A produção tinha 0 pautas/0 agendas antes da publicação e manteve 0 ao fim das migrations. Realtime habilitado nas 3 tabelas. Execução direta das três funções de trigger foi revogada para `anon` e `authenticated`, verificado por `has_function_privilege`. Build Next.js e TypeScript aprovados no staging e produção. Sem testes com múltiplos usuários ou celulares reais autenticados. Claude deve FAZER FETCH da branch para incorporar renomeação e documentação e preservar a branch Android v.00.03 e stash; não executar migration/deploy adicionais sem autorização. Auditoria de todos os módulos, notificações pessoais e app administrativo ainda pendentes.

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
