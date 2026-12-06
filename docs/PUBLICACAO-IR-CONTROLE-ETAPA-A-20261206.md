# Publicação do IR Controle — Etapa A (06/12/2026)

Relatório para o proprietário e para a revisão do ChatGPT.

Publicação autorizada pelo proprietário (etapa A). Executada conforme `docs/PUBLICACAO-DEFINITIVA-IR-CONTROLE-PORTAL-20261206.md`.

## Resumo

| Item | Resultado |
|---|---|
| Commit publicado | `3e067c59`: código de `a2bab5c5` mais a documentação final e o status (82) |
| Branch oficial | `solicitacoes-financeiro-contratos-irc-20261031`: `f88e4a93..3e067c59`, **fast-forward**, sem force push |
| Migration | `20261211100000_tv_pauta_activation_24h`, **somente esta**, aplicada e registrada |
| Deployment novo | **`dpl_3B3Lx4fUAiXFJYgi3mhX4qU2iL1f`** (`jornalir-sistema-ff6l5tjat-suportealtnix-5004.vercel.app`), promovido em controle.altnix.com.br |
| Rollback | `dpl_G7E2vbreJfe3ki4zgt25e3HeR6Mf` (versão anterior, conferida como produção antes da promoção) |
| Broadcast | desligado: código fora da publicação; variáveis `NEXT_PUBLIC_BELL_SIGNAL_MODE` e `NEXT_PUBLIC_AGENDA_SIGNAL_MODE` inexistentes |
| Não executado | portal, desconexão geral, Broadcast, D5, agendamento das redes, outras migrations, envios a clientes |

## 1. Conferências prévias

- **Documentação:** commit `3e067c59` (publicação definitiva e status 82).
- **Branch oficial:** antes do push, `origin/solicitacoes-financeiro-contratos-irc-20261031` = `f88e4a93`, sem commits
  concorrentes. O worktree da consolidação estava limpo.
- **Vercel:**
  - A guarda (`scripts/vercel-guarda-conta.ps1`) primeiro **bloqueou**, porque a sessão do CLI tinha expirado em 05/12.
  - A sessão foi renovada pelo procedimento documentado:
    1. backup do `auth.json`;
    2. CLI 62.2.0 num contêiner descartável;
    3. o `auth.json` renovado foi devolvido ao host.
  - Depois disso, a guarda deu **OK**: conta `suportealtnix-5004`, projeto `jornalir-sistema`
    (`prj_feFmo15MHIg709l6QFW27LLnJhpU`), domínio controle.altnix.com.br.
  - `VERCEL_TOKEN` antigo não usado; preservado.
  - Ao final, o `auth.json` foi devolvido de novo, o contêiner removido e a guarda repetida: OK.
- **Produção antes da promoção:** `dpl_G7E2vbre…`, que é o alvo do rollback.

## 2. Equivalência das migrations aplicadas com outra numeração

O nome não foi tomado como prova. Para cada uma das 13 migrations, o SQL guardado no registro oficial
(`schema_migrations.statements`) foi comparado com o arquivo da árvore, ignorando apenas comentários e espaços:

| Grupo | Resultado |
|---|---|
| 7 de NFS-e (`20261122340400…341000` ↔ `20261114195153…20261116011525`) | **SQL idêntico** |
| `articles_admin_edition_order`, `articles_edition_sort_cache`, `remove_unneeded_edition_sort_view`, `editorial_related_select_rls_initplan` | **SQL idêntico** |
| `article_original_source_url` (`20261117193000` ↔ `20261117192126`) | Mesmos comandos. A árvore só envolve a restrição em `if not exists` (idempotência). O catálogo confere: restrição `CHECK (source_url IS NULL OR (length <= 2048 AND ~* '^https?://…'))`, coluna `text` nula, comentário, `grant select` para anon na view. A view tem também `editorial_edited_at`, de migration posterior |
| `articles_select_rls_initplan` (`20261117224700` ↔ `20261117224922`) | Diferença só na quebra de linha dos parênteses. Política no catálogo idêntica: `(SELECT is_active_staff()) AND (SELECT staff_can_see_module('editorial'))` |

Conclusão: **funcionalmente equivalentes**.

Também conferido: todas as 177 RPCs e 123 tabelas/views usadas pelo código publicado existem em produção.

## 3. Migration `20261211100000` (Pauta TV 24 h)

**Antes:**
- versão não registrada;
- função `tv_pauta_set_activation(boolean)` presente com a regra da meia-noite;
- TV desligada (`active_until` nulo);
- anon sem execução.

A definição anterior da função foi salva como backup local, junto com o script de rollback do repositório.

**Aplicação:** uma única transação com o registro em `schema_migrations` (`version 20261211100000`,
`name tv_pauta_activation_24h`). HTTP 201.

**Depois:**
- registro presente; função com `interval '24 hours'`; `security definer` mantido; anon sem execução e authenticated com execução;
- **teste real desfeito:** numa transação revertida, a conta do proprietário ligou a TV. O prazo resultou em exatamente
  **1 dia**, e desligar devolveu `active=false`. A transação foi revertida e a TV continua **desligada** (`active_until` nulo).

**Rollback, se necessário:** `supabase/rollback/20261211100000_tv_pauta_activation_24h.rollback.sql` (meia-noite), já validado em
banco descartável.

## 4. Build e deploy

- **Build:** o build validado localmente (Windows, com variáveis fictícias) não era um artefato implantável. Por isso foi feito
  **um único** build Linux:
  - contêiner, a partir de `git archive 3e067c59`, com as variáveis de Production (`vercel pull`);
  - `vercel build --prod`: 28 funções, Middleware 96 kB, concluído em cerca de 2 min;
  - `NEXT_PUBLIC_BELL_SIGNAL_MODE` e `NEXT_PUBLIC_AGENDA_SIGNAL_MODE`: ausentes.
- **Deploy:** `vercel deploy --prebuilt --prod --skip-domain` → `dpl_3B3Lx4fUAiXFJYgi3mhX4qU2iL1f`. O domínio não foi associado
  antes da validação.
- **Validação antes da promoção:** a URL do deployment é protegida pelo SSO da Vercel.
  - O teste usou o bypass de automação **já existente** no projeto. Lido pela API, não impresso e sem criar segredo; o
    `vercel curl` foi descartado porque criaria um segredo se faltasse.
  - Resultados:
    - `/login` 200, com o bundle novo (contas lembradas, chave de inatividade, rascunho);
    - `/sistema` → `/login?erro=sessao` (o destino padrão não leva `next`, comportamento coberto por teste);
    - `/agenda?d=…` → `next=%2Fagenda%3Fd%3D…`, preservando rota e pesquisa;
    - `/tv/pauta` 200;
    - crons sem segredo: 401.
- **Promoção:** `vercel promote dpl_3B3Lx4fUAiXFJYgi3mhX4qU2iL1f`. O domínio controle.altnix.com.br passou a responder com esse
  deployment.

## 5. Homologação no domínio oficial

**Executada sem credenciais** (não houve login nem criação de sessão/conta em produção):

| Verificação | Resultado |
|---|---|
| HTTP: `/login` 200; `/sistema` 307 → login; `/agenda?d=…` 307 com `next` preservado; `/tv/pauta` 200; 3 crons 401 sem segredo | OK |
| Navegador real (desktop 1280 e celular 390): aviso de encerramento por inatividade, formulário reconhecível pelo gerenciador de senhas, "Lembrar minha conta", conta lembrada exibida (dado fictício, removido em seguida), sem rolagem horizontal, sem erros de JavaScript | OK (a 1ª leitura do aviso falhou por erro na expressão do teste; a captura de tela confirma a mensagem "…após 15 minutos sem atividade…") |
| Banco depois da promoção (leitura): 80 execuções de cron em 20 min, **0 falhas**, 0 respostas 5xx | OK |
| Banco depois da promoção (leitura): 6 aparelhos nativos e 10 sessões preservados; TV desligada | OK |
| Banco depois da promoção (leitura): jobs inalterados (`social-publications-worker` segue inativo) | OK |

**Pendente: homologação AUTENTICADA pelo proprietário.** Cenários H1 a H14 da seção 6 de
`PUBLICACAO-DEFINITIVA-IR-CONTROLE-PORTAL-20261206.md`:
- login e conta lembrada;
- inatividade em 2 abas, aviso e retorno à página;
- rascunho, inclusive troca de conta na mesma aba;
- "Sair" sem derrubar o celular;
- notificações, Pauta TV, fotos, Realtime.

Critério: H1 a H12 sem falha. Em caso de falha crítica: `vercel promote dpl_G7E2vbreJfe3ki4zgt25e3HeR6Mf --yes --scope suportealtnix-5004`
(sem correção improvisada em produção).

Observação: as sessões abertas antes da publicação continuam válidas, porque a desconexão geral não foi autorizada. As abas
antigas seguem com o código anterior até serem recarregadas.

## 6. Pendências

1. Homologação autenticada H1–H14 (proprietário).
2. Portal (etapa B): não autorizado nesta etapa.
3. Desconexão geral das sessões antigas: opcional, com autorização própria.
4. Itens com decisões separadas: agendamento das redes, dispositivos, D5, campainha/Agenda Broadcast.
5. Ambiente: `VERCEL_TOKEN` antigo continua nas variáveis de usuário do Windows (aviso da guarda; preservado por
   orientação).
6. Ambiente: o Docker Desktop foi iniciado para o build e continua aberto.

**Preservados:** branches, os 29 worktrees e os 3 stashes.
