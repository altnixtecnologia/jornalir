# Plano: publicação de D1/D2/D3/D6 e piloto da campainha (05/12/2026)

> **06/12/2026:** migration renumerada de `20261210100000` para `20261212100000` (a versão antiga colidia com
> `20261210100000_social_scheduling_instagram_advance` da branch de agendamento; ledger oficial termina em `20261209100000`).

**Nada aqui foi executado em produção.** Cada etapa marcada com 🔒 exige autorização própria.
Legenda: **[M]** medido · **[D]** documentação oficial do Supabase · **[E]** estimado · **[P]** só o piloto mede.

## 1. Estado dos commits (locais)

```
db091be3  (origin/solicitacoes-financeiro-contratos-irc-20261031)  P0 publicada
5c9fb2fc  registro da publicação da P0
356618c8  D1/D2/D3/D6  ← branch feat/otimizacoes-d1-d6-20261204
aace2a11  campainha experimental (como desenvolvida)
(trabalho) revisão pré-piloto da campainha (seção 4)  ← branch feat/campainha-eventos-20261204
```

- **D1–D6 existem uma única vez** (`356618c8`). A campainha está em cima desse commit. Integrações futuras devem
  levar `feat/otimizacoes-d1-d6-20261204` e depois a campainha, e nunca reaplicar o patch.
- A worktree `desperdicios-20261204` (branch `docs/desperdicios-supabase-vercel-20261204`, commit `19e32f20` e cópia
  não commitada) foi **preservada sem alteração**. O conteúdo dela está todo em `356618c8`: não integrar aquela branch
  (geraria conflito de "adicionado dos dois lados" no relatório de desperdícios).

## 2. Publicação isolada de D1/D2/D3/D6 (sem a migration da campainha)

**Conteúdo:** só código de cliente e um cabeçalho.
- Sistema: sininho (D1/D2), Agenda (D2), TV da pauta (D3) e `Access-Control-Max-Age` (D6).
- Portal: feed de avisos só com aba visível (D6).

**Sem migration, sem variável de ambiente e sem dependência de banco.** Desde o último deploy do sistema
(`d8b16254`), a linha só recebeu documentos, SQL e testes; publicar `356618c8` muda apenas D1–D6.

| # | Etapa | Verificação | Rollback |
|---|---|---|---|
| 0 | Conferências git (status, worktrees, stash, fetch, log); `origin` da linha ainda em `db091be3` | ancestralidade: `db091be3` ⊂ `356618c8` | — |
| 1 | Confirmar **projetos pelo domínio** e a equipe oficial da Vercel (o vínculo local de `apps/sistema` aponta para `prj_5fwC…`, diferente do registrado `prj_feFm…`) | `vercel inspect controle.altnix.com.br` e o domínio do portal | — |
| 2 | Anotar o deploy de produção atual dos dois projetos e o **commit de origem do portal** | portal precisa vir de um commit ancestral de `356618c8`; se não vier, **parar** (publicar o portal regrediria outro trabalho) | — |
| 3 🔒 | Push fast-forward `db091be3..356618c8` (2 commits) | `git log origin/...` | `git revert` (sem force) |
| 4 🔒 | Deploy do **sistema** (`jornalir-sistema`), pelo mesmo procedimento já usado (build de produção e deploy; sem mudar `commandForIgnoringBuildStep`) | `/login` 200; sininho conta e avisa; trocar de aba mantém contador; TV atualiza em ≤ 15 s; Agenda reconecta ao voltar | **promover o deploy anterior** (instantâneo; hoje `dpl_DzhvGkVr…` ou o que a etapa 2 registrar) |
| 5 🔒 | Deploy do **portal** (`jornalir`), separado e opcional (só D6 do feed) | página inicial 200; centro de avisos atualiza ao voltar à aba | promover o deploy anterior do portal |
| 6 | Janela de medição B (seção 6) | 2 retratos | — |

Riscos de D1–D6: a aba oculta solta o Realtime após 10 min. Os avisos com o sistema em segundo plano continuam
chegando pelo push (inalterado). A TV passa a 15 s (aprovado).

## 3. Desligamento emergencial

**`NEXT_PUBLIC_BELL_SIGNAL_MODE` exige novo build/deploy:** variáveis `NEXT_PUBLIC_*` são embutidas no código no
momento do build do Next.js. Mudar o valor na Vercel só vale para o próximo build. Promover um deploy anterior é
instantâneo, mas é um deploy.

**Mecanismo sem deploy (implementado na revisão):** a tabela de 1 linha `public.bell_signal_control`.

**Revisão de 06/12/2026 (lote local):** as tabelas `bell_signal_control` e `agenda_signal_control` **nascem desligadas**
(`enabled = false`, `updated_at = 'epoch'`). Aplicar as migrations não envia aviso nem grava em `realtime.messages`, e a entrada
nos canais é recusada. O reaviso de desligamento só ocorre nas 6 h seguintes a um desligamento real. Ligar o piloto passa a
exigir, além da variável de ambiente, o comando `update ... set enabled = true` (decisão separada, reversível sem deploy).
Reaplicar a migration preserva o estado da linha (`on conflict do nothing`).

```sql
update public.bell_signal_control set enabled = false where id = 1;   -- desligar (instantâneo)
update public.bell_signal_control set enabled = true  where id = 1;   -- religar
```

Ao desligar:
1. os gatilhos param de gravar avisos;
2. novas entradas em canal são recusadas (as 2 políticas checam o controle);
3. um aviso `control` final faz os navegadores **já conectados** voltarem na hora ao modo D1/D2, sem tentar de novo
   por 6 h.

Um navegador recusado 3 vezes também volta ao D1/D2 por 30 min. **Não cria consulta periódica:** o controle é lido
só na entrada no canal, na renovação do token e em cada aviso. Testado no banco descartável
(desligar → 1 `control`, gatilhos mudos, entradas recusadas; religar → volta) [M].

**Rollbacks independentes:**

| Camada | Como | Tempo |
|---|---|---|
| Banco, sem remover nada | `update ... enabled = false` | imediato |
| Banco, remoção | `supabase/rollback/20261212100000_bell_private_signals.rollback.sql` (11 gatilhos, 9 funções, 2 políticas, tabela de controle, ledger) — testado: 0 objetos restantes [M] | segundos |
| Navegador do piloto | apagar `localStorage["ir:bell-signal-mode"]` | imediato |
| Frontend, todos | promover o deploy anterior, ou remover a variável e fazer novo build (volta ao D1/D2) | instantâneo / build |

## 4. Revisão pré-piloto da campainha

| Ponto | Conclusão |
|---|---|
| **Consumo dos gatilhos** | +≈ 85 µs por gravação que gera aviso; +≈ 10 µs em atualização irrelevante [M local]. Volume real dos últimos 30 dias [M]: **0 avisos administrativos, 0 solicitações, 0 convites/respostas, 15 atualizações da Agenda** (nenhuma geraria aviso). Custo diário esperado: desprezível |
| **Replicação e canais privados** | o slot de `realtime.messages` já está ativo [M], mas **isso não prova custo zero**: cada aviso é mais um registro no WAL, decodificado e entregue pelo Realtime [D: "lê o WAL por publicação em realtime.messages"]. Cada entrada em canal privado executa uma verificação de autorização com o RLS (inserção de teste + rollback) [D]; o custo é [P]. A manutenção de partições já roda hoje (≈ 0,2–1,3 s por dia de partição, medido em `pg_stat_statements`) [M] |
| **Avisos administrativos para toda a equipe** | `staff-bell` chega a todo staff **inscrito** (mesma regra de leitura da tabela). O contador muda sem consulta; o aviso visual faz 1 leitura por navegador. Hoje (A) cada aba reconta 4–5 consultas por alteração |
| **Despertar desnecessário** | convites só para o convidado. Avisos gerais só para quem já vê aquele dado. Fora do piloto ninguém está inscrito, então **nenhum navegador é despertado** |
| **Sinais para quem não está no piloto** | com a migration aplicada, os gatilhos **gravam avisos mesmo sem inscritos**. Cada um custa a gravação, o registro no WAL e a leitura pelo Realtime, sem entrega nem cobrança por destinatário [D: cobrança por cópia entregue]. Com o volume real (≈ 0/dia), o impacto é desprezível. A fase F2 (seção 5) mede isso isoladamente |
| **Agrupamento em transações distintas** | o banco agrupa por instrução. Transações separadas geram avisos separados, cada um barato e sem consulta para o contador. O cliente agrupa convites em 1 s, avisos visuais em 300 ms e recontagens em 1–4 s |
| **Revogação com conexão aberta** | [D] o RLS é verificado ao entrar e a cada novo token (`access_token`); sem novo token, o cliente é desconectado quando o JWT expira. O JWT dura **3.600 s** [M]. Exposição máxima de ~1 h, só a avisos **sem conteúdo**. O texto e os convites são lidos sob RLS e a revogação vale na hora |
| **Isolamento** | tópico pessoal amarrado a `auth.uid()`: A não entra no de B [M]. Abas de outra sessão ignoram as mensagens; trava por usuário |
| **Recuperação de perdidos** | recontagem ao reconectar, ao voltar à aba, no foco e a cada 5 min (mantida). [D] Canais privados oferecem *replay* (até 25 mensagens, 72 h), mas **não foi usado**: a recontagem já cobre e é mais simples |
| **Limites de concorrência** | [D] Free/Pro: 200/500 conexões, 100/500 mensagens/s, 100/500 entradas/s. Equipe ativa: 5 pessoas [M], 1 conexão por navegador. Folga de duas ordens de grandeza. Recusa por limite cai no D1/D2 |
| **Picos de CPU** | gatilhos de instrução; ≤ 20 mudanças por aviso; lote vira `recount`; recontagem com atraso aleatório de 1–4 s (N navegadores não consultam juntos); recontagens simultâneas viram uma |
| **Retentativas após indisponibilidade** | o SDK reconecta com espera crescente. 3 recusas seguidas levam ao D1/D2 por 30 min, sem martelar entradas. Na volta, a recontagem é espalhada |
| **Partição diária** | [D] `realtime.send` não cria a partição do dia. O Realtime já mantém partições 2–3 dias à frente [M]. Se faltar, o aviso se perde com WARNING e a recontagem corrige |

## 5. Plano do piloto (só o navegador do proprietário)

**Princípio:** nenhum evento artificial em quantidade, nenhum teste de carga. As métricas vêm de
`tests/campainha/piloto-metricas.sql` (somente leitura), com no máximo 2 execuções por janela, porque cada uma custa
≈ 0,35 s de banco [M]. CPU, memória, mensagens e conexões do Realtime vêm dos relatórios do painel do Supabase.
Invocações vêm do painel da Vercel.

| Fase | O que muda | Duração | Pergunta respondida |
|---|---|---|---|
| A | nada (produção atual) | retrato tirado em 05/12 03:01 UTC [M] + 1 retrato no início de B | linha de base |
| B 🔒 | publicar D1/D2/D3/D6 (seção 2) | 24 h | ganho de D1/D2 |
| F2 🔒 | aplicar a migration (nasce desligada) e depois `update bell_signal_control set enabled = true`, **sem nenhum navegador no piloto** | 24 h | custo dos gatilhos e avisos sem inscritos (deve ser ≈ igual a B) |
| C 🔒 | deploy da campainha com `NEXT_PUBLIC_BELL_SIGNAL_MODE=pilot`; o proprietário liga `localStorage["ir:bell-signal-mode"]="broadcast"` só no próprio navegador | 24–48 h | custo e confiabilidade da campainha |

**Janela decisiva para o WAL:** um período (ex.: início da manhã) em que **só o proprietário** está com o sistema
aberto, sem Agenda nem TV abertas:
- em B espera-se ≈ 117 leituras/min do WAL com a aba visível;
- em C espera-se **≈ 0**.

Se em C a leitura continuar, o ganho de WAL não existe e a campainha **não** é superior.

**Eventos durante C (naturais, poucos):** o proprietário marca um aviso como lido, aceita ou recusa um convite real e
observa o atraso do aviso e o contador. Sem lotes.

**Métricas por janela (diferença entre os 2 retratos, por hora):** tempo total de banco; chamadas e tempo de leitura
do WAL (`list_changes`); consultas do sininho; avisos em `realtime.messages`; atraso dos slots; conexões por aplicação;
CPU e memória (painel); mensagens e conexões do Realtime (painel); invocações da Vercel (painel; esperado: inalterado).

**Critérios objetivos de interrupção** (qualquer um → desligar pelo controle; depois decidir sobre o rollback):

1. qualquer erro ou WARNING `bell_signal_*` ou `WarnSendingBroadcastMessage` acima de 10 por hora;
2. F2 com tempo total de banco por hora acima de B **+ 5%**, ou C acima de B **+ 5%** fora dos eventos;
3. mais de 200 avisos em `realtime.messages` por dia (esperado: menos de 20);
4. atraso do aviso acima de 5 s em mais de uma ocorrência, ou contador divergente corrigido pela recontagem de 5 min
   mais de 2 vezes por dia;
5. qualquer notificação esperada (push, som, convite) que não chegue;
6. recusa de canal ou volta ao D1/D2 sem causa conhecida;
7. erros de limite do Realtime (`too_many_*`, `tenant_events`);
8. CPU do banco mais de 10 pontos acima da linha de base por 15 min, ou atraso de slot crescente.

**Critério de sucesso para propor `broadcast` a todos:** C sem nenhuma interrupção; WAL ≈ 0 na janela decisiva;
consultas do sininho ≤ 60/h por navegador; F2 ≈ B.

## 6. Notificações preservadas e teste real da P0

- Web Push, som, vibração, PWA e notificações da equipe não mudam (o SW só passa a avisar as abas, depois de mostrar a
  notificação). A contagem de segurança de 5 min continua.
- **Teste real da P0, só para o proprietário 🔒:** `tests/push/p0-04-teste-real-proprietario.sql`, em 3 passos:
  1. conferência somente leitura (1 proprietário, aparelho ativo, preferência ligada, **fila vazia**);
  2. 1 evento comum direcionado ao proprietário, com chave única do dia;
  3. conferência do despertar, da chamada HTTP e da entrega.

  Esperado: despertar em segundos, 1 chamada, entrega `sent` e confirmação de som/vibração pelo proprietário.

## 7. Fora do escopo

Campainha na Agenda, TV, Financeiro ou outros módulos; D5; contratação de serviços; correção das 24 falhas
preexistentes (`docs/FALHAS-PREEXISTENTES-SUITE-20261204.md`).

## Extensão: Agenda e Pauta TV (06/12/2026, sem commit)

- Migration `20261214100000_agenda_tv_broadcast_signals.sql` + rollback: tópico privado `staff-agenda`, 1 aviso sem conteúdo por
  transação nas 8 tabelas da Agenda/Pauta, desligamento próprio (`agenda_signal_control`), mesma autorização de leitura.
- Cliente `src/lib/notifications/agendaSignals.ts` (Agenda e Pauta TV com sessão da equipe). Ativação independente da campainha:
  `NEXT_PUBLIC_AGENDA_SIGNAL_MODE` (ausente = atual; `pilot` + `ir:agenda-signal-mode=broadcast`; `broadcast`). Volta ao
  `postgres_changes` após 3 recusas (30 min) ou aviso de desligamento (6 h). TV pareada inalterada.
- Testes: `tests/campainha/c-04-agenda-tv.sql` 28/28 (32/32 em 06/12 com a instalação desligada); `apps/sistema/test/agenda-tv-broadcast.test.ts` + vizinhos 35/35; `tsc` 0.
- Aplicar depois de `20261212100000`; piloto só do proprietário; separado da publicação do login.
