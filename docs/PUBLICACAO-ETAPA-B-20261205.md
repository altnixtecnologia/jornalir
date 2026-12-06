# Publicação da etapa B — D1/D2/D3/D6 no IR Controle (05/12/2026)

Autorização: push dos commits da etapa B, deploy isolado do IR Controle, um único teste real da P0 direcionado ao
proprietário e registro dos resultados. **Não autorizados (não feitos):** migration e deploy da campainha, piloto,
portal, D5 e demais módulos.

## 1. Conferência da Vercel (divergência esclarecida)

Conta do host conferida na API: `suportealtnix-5004`, equipe `team_ZOEjrZL5CvliWPx1SWvMYykJ` (oficial).

| Projeto | Id oficial | Raiz | Domínios |
|---|---|---|---|
| **jornalir-sistema** (IR Controle) | `prj_feFmo15MHIg709l6QFW27LLnJhpU` | `apps/sistema` | `controle.altnix.com.br`, `jornalir-sistema-ruby.vercel.app` |
| jornalir (portal) | `prj_wtPXmg99fnQXUeu49HsPaBZZiKHV` | `apps/site` | `jornalir.vercel.app`, `jornalir-virid.vercel.app` |

- Os vínculos locais em `.vercel/project.json` do checkout principal (`prj_5fwCT7UK…` em `apps/sistema` e
  `prj_517bQNYW…` em `apps/site`) **não existem na equipe oficial**: a API devolve 404 para eles. São vínculos antigos
  de outra conta.
- **Nunca usar `vercel` a partir desses diretórios.** O deploy usa `.vercel/project.json` gerado no contêiner com o id
  oficial.
- Antes do deploy, `controle.altnix.com.br` apontava para `dpl_DzhvGkVru3gvrxY4KsJuGZwJdvh4` (projeto
  `jornalir-sistema`, gerado do commit `d8b16254`).

## 2. GitHub

- A linha `solicitacoes-financeiro-contratos-irc-20261031` estava em `db091be3`, sem commits de outros agentes.
- Push **fast-forward** `db091be3..356618c8` (sem force). Inclui `5c9fb2fc` (registro da P0) e `356618c8` (D1–D6).
- No lote: **nenhum arquivo da campainha**. `aace2a11` e `39a896bc` continuam só na branch experimental
  `feat/campainha-eventos-20261204`. A worktree `desperdicios-20261204` não foi integrada.
- Código de aplicação diferente do deploy anterior (`d8b16254..356618c8`): apenas D1–D6.
  - `apps/site/.../NotificationCenterContext.tsx` (D6 do portal) foi ao GitHub, mas **não foi publicado**: fica
    preparado para a futura publicação do portal.

## 3. Deploy

- Mesmo procedimento da publicação anterior:
  - `git archive 356618c8`;
  - contêiner descartável `node:22-bookworm-slim` com cópia da sessão oficial;
  - `vercel pull` e `vercel build --prod` (157 s, sem erros);
  - `vercel deploy --prebuilt --prod --skip-domain`;
  - `vercel promote`.
- Conferência dentro do contêiner: arquivos da campainha ausentes; D1 (liderança), D3 (TV 15 s / 60 s oculta) e D6
  (CORS) presentes; o service worker é o mesmo de antes.
- **Promovido:** `dpl_G7E2vbreJfe3ki4zgt25e3HeR6Mf` (`jornalir-sistema-db8whw50h-suportealtnix-5004.vercel.app`).
  Em `controle.altnix.com.br`:
  - `/login` 200;
  - `/sistema` 307 sem sessão;
  - `/api/cron/agenda-telegram` 401;
  - `/sw.js` 200.
- Sem migration e sem mudança de variáveis ou de configurações do projeto.
- A sessão da CLI não rotacionou. O host continua na conta oficial e o contêiner foi removido.
- **Rollback:**
  - `vercel promote dpl_DzhvGkVru3gvrxY4KsJuGZwJdvh4 --scope suportealtnix-5004` (instantâneo, sem build), a partir
    de um diretório vinculado ao id oficial;
  - opcionalmente, `git revert 356618c8` (sem force);
  - não há banco a reverter.
- **Abas já abertas continuam com o código antigo até recarregar.** O efeito de D1/D2 aparece conforme os navegadores
  carregam a versão nova.

## 4. Teste real da P0 — NÃO ENVIADO (pré-condição falhou)

Conferência somente leitura antes do envio:
- 1 proprietário ativo; 1 aparelho ativo (`web`, cadastrado em 10/11); proprietário na equipe;
- fila vazia; 0 chamadas HTTP em 30 min; nenhum teste anterior no dia.

**Nenhum registro de preferências** de notificação do sistema para o proprietário. A rota de envio descarta aparelhos
sem preferência (`if (!pref || !optedIn(...)) continue`). O evento acordaria o worker sem entregar nada. Por isso o
evento **não foi inserido**, e criar a preferência pelo proprietário seria uma escrita não autorizada.

**Achado [M]:**
- na equipe ativa (5 pessoas), só o proprietário tem aparelho cadastrado;
- **0 registros de preferência** no total;
- **0 entregas para a equipe em 30 dias**.

Na prática, o push da equipe não chegou a ninguém nesse período. Isso não foi causado pela P0: a regra de exigir
preferência é anterior.

**Para liberar o teste:**
1. O proprietário abre **/sistema/preferencias-notificacoes** no aparelho e salva (o upsert cria o registro), com a
   permissão de notificações do navegador concedida.
2. O teste é refeito pelo roteiro `tests/push/p0-04-teste-real-proprietario.sql`: 1 evento, conferência de despertar,
   fila, entrega e ausência de repetição.
3. Recebimento, som e vibração só podem ser confirmados pelo proprietário.

A decisão de produto (tratar a falta de registro como "ligado") fica pendente.

## 5. Medição da etapa B — janela iniciada

- **Início da janela de 24 h:** 05/12/2026 03:37 UTC (00:37 em Brasília). Retrato somente leitura de
  `pg_stat_statements`, slots, conexões e banco. O fim será às 03:37 UTC de 06/12, com o mesmo retrato. Sem consultas
  contínuas.
- **Linha de base A** (03:01–03:37 UTC, madrugada, sem uso visível do sininho):

  | Indicador | Valor |
  |---|---|
  | Leitura do WAL | 7.042 chamadas/h (117/min), **48,7 s/h = 77% do tempo do banco** (63,1 s/h) |
  | Consultas do sininho | **0/h** (abas ocultas não consultam) |
  | Conexões | 2 `realtime_connect`, 3 PostgREST |

  Isso confirma o caso da aba esquecida aberta (alguma assinatura ativa sem uso), que D2 solta após 10 min.
- **Comparação justa:** a mesma faixa horária em 06/12 (madrugada) e um período de uso diurno equivalente. Registrar o
  uso da equipe nas duas janelas.
- CPU, memória, mensagens do Realtime e invocações da Vercel vêm dos painéis do Supabase e da Vercel, na mesma janela.

- **Resultado (06/12 03:37 UTC):** ver `STATUS-E-HANDOFF.md` (78). Banco 55,5 s/h; leitura do WAL igual à base A
  (7.044 chamadas/h, 48,1 s/h, 86%), mantida por uma única aba do painel com `postgres_changes`.

## 6. Erros

Nenhum na publicação.
