# Medição de consumo da etapa B — relatório técnico (06/12/2026)

Somente avaliação. Não houve push, deploy, migration, escrita no banco, build, teste de carga ou ativação de
funcionalidade. Nenhuma coleta nova foi feita para este relatório: o retrato final existe (seção 1).

## 1. Coleta

| Item | Situação |
|---|---|
| Retrato inicial | 05/12/2026 03:37:07,85 UTC (`scratchpad/piloto-B-inicio.json`) |
| Retrato final (programado) | **Realizado** pela tarefa local agendada às 06/12/2026 03:37:10,86 UTC, HTTP 201 (`scratchpad/piloto-B-fim.raw`) |
| Janela efetiva | 24 h 00 min 03 s (24,0008 h). Fechamento exato das 24 h, sem coleta complementar |
| Consulta usada | `scratchpad/pub/piloto-a.sql`: `pg_stat_statements` (cumulativo, diferença entre retratos), `pg_replication_slots`, `pg_stat_activity`, `pg_stat_database`, `pg_current_wal_lsn()` |
| Consulta adicional | 1 leitura de `realtime.subscription` às ~03:40 UTC de 06/12 (agrupada por tabela, sem expor ids) |

**Agrupamento do "sininho" no retrato:** o filtro soma consultas a `admin_notifications`, `site_interest_requests` e
`agenda_event_invitees`. O número abrange **sininho e Agenda juntos** e não pode ser separado com os dados coletados.

## 2. Referências "antes" (já registradas, não repetidas)

| Medição | Data e período | Fonte |
|---|---|---|
| **M0**, antes de D1/D2 | 04/12, ~19 h local, 15,2 min, uso baixo, 1 aba aberta | `docs/DESPERDICIOS-SUPABASE-VERCEL-20261204.md` §1 |
| **A**, linha de base | 05/12 03:01–03:37 UTC (madrugada), 36 min, logo após o deploy de D1–D6 (abas antigas ainda sem recarregar) | `docs/PUBLICACAO-ETAPA-B-20261205.md` §5 |
| **B** | 05/12 03:37 → 06/12 03:37 UTC (24 h) | este relatório |

O deploy de D1/D2/D3/D6 (IR Controle, `dpl_G7E2vbre…`, commit `356618c8`) foi promovido em 05/12 antes de A. Abas já
abertas continuam com o código antigo até recarregar.

## 3. Resultados

### 3.1 Valores brutos de B (diferença entre retratos)

| Contador | Início | Fim | Δ 24 h | Por hora |
|---|---|---|---|---|
| `banco_total.calls` | 8.466.042 | 8.688.945 | 222.903 | 9.287 |
| `banco_total.ms` | 33.377.790 | 34.710.719 | 1.332.929 ms | **55,5 s/h** |
| WAL (`realtime.list_changes` / `pg_logical_slot_get_changes`) calls | 3.502.602 | 3.671.652 | 169.050 | **7.044** |
| WAL ms | 23.093.749 | 24.247.222 | 1.153.473 ms | **48,1 s/h** |
| Sininho + Agenda calls | 302.499 | 303.170 | 671 | 28 |
| Sininho + Agenda ms | 67.209,3 | 67.525,4 | 316,1 ms | 0,013 s/h |
| `realtime.messages` (SQL) calls | 136 | 137 | 1 | — |
| WAL gerado (MB, LSN) | 808.528 | 820.064 | 11.536 MB | ~481 MB/h |
| Commits (`xact_commit`) | 8.332.924 | 8.585.809 | 252.885 | 10.537 (2,9/s) |
| Blocos lidos do disco | 439.562 | 439.582 | 20 | — |
| Blocos do cache | 7.531.738.455 | 7.902.075.947 | 370,3 milhões | — |

### 3.2 Antes × depois

| Indicador | M0 (04/12, antes de D1/D2) | A (madrugada) | **B (24 h)** | Variação B × A | Natureza |
|---|---|---|---|---|---|
| Leituras do WAL por hora | 7.020 (117/min) | 7.042 | **7.044** | **0%** | medido |
| Custo por leitura do WAL | ~6,7 ms | 6,9 ms | 6,8 ms | 0% | medido |
| Tempo SQL do WAL | ~47 s/h | 48,7 s/h | **48,1 s/h** | −1% | medido |
| Tempo SQL total do banco | ~50,6 s/h¹ | 63,1 s/h | **55,5 s/h** | −12%² | medido |
| Tempo SQL fora do WAL | ~3,6 s/h¹ | 14,4 s/h | 7,4 s/h | −49%² | medido |
| Participação do Realtime (WAL) no tempo SQL | 92,9% | 77% | **86,6%** | +9,6 pp³ | medido |
| Sininho + Agenda | não isolado (estimativa pré-D1: 360–480 consultas/h por aba visível) | 0/h | **28/h** | — | medido (B); estimado (M0) |
| Assinaturas Realtime (clientes) | 3: `admin_notifications` ×2, `site_interest_requests` ×1 | não lido | **3, as mesmas**, criadas 06/12 03:00:28 UTC | igual | medido no instante |
| Conexões do servidor Realtime ao banco⁴ | — | 2 `realtime_connect` | 2 `realtime_connect` | igual | medido no instante |
| Conexões PostgREST | — | 3 | 8 | pool; não é pico | medido no instante |
| Execuções internas dos crons | 4 jobs/min = 5.760/dia (`cron.job_run_details`) | — | **5.762 em 24 h, sem falhas** (verificado pelo ChatGPT; coerente com 4/min) | 0% | medido (externo) |
| Chamadas HTTP efetivas à Vercel pelo `pg_net` | 1 em 24 h (período após 28/11) | 0 em 30 min antes do teste | **≥ 2 conhecidas**, ambas de testes: entrega do teste do proprietário (cron, 12:52 UTC) e P0 (despertar, 17:41:40 UTC, HTTP 200). Total exato **não medido** | — | parcial |
| Slots de replicação | — | atraso 0 kB | 6 kB e 1 kB | saudável | medido |

¹ M0: 11,9 s de WAL = 92,9% em 15,2 min ⇒ ~12,8 s no total ⇒ ~50,6 s/h. A janela é curta e foi coletada ao fim da tarde.
² A tem só 36 min e inclui a própria leitura do retrato. A queda de 12% (e de 49% fora do WAL) é **indicativa**, não
conclusiva.
³ A participação subiu porque o restante caiu, não porque o WAL aumentou.
⁴ `realtime_connect`, `realtime_rls`, `realtime_subscription_manager*` e `realtime_replication_connection` são conexões
do próprio serviço Realtime ao Postgres, e não navegadores. **Elas não indicam clientes conectados.** Os clientes
aparecem em `realtime.subscription`.

### 3.3 Períodos equivalentes (madrugada, expediente e testes)

- **Madrugada × madrugada:** A (03:01–03:37 UTC) teve 7.042 leituras/h. B não tem retrato intermediário, mas às 03:37 UTC
  de 06/12 havia 3 assinaturas ativas. Na madrugada o ritmo do WAL foi o mesmo nos dois dias.
- **Expediente:** B não foi fracionado (só dois retratos, por decisão de não fazer monitoramento contínuo). M0 (fim da
  tarde de 04/12) teve 117/min, o mesmo ritmo.
- **Conclusão medida:** a média de 24 h (7.044/h) é igual ao ritmo com assinatura ativa (7.020–7.042/h). Assim, **a
  leitura do WAL não parou em nenhum momento relevante da janela.** Uma hora sem assinantes baixaria a média em ~4%.
  O ritmo independe do expediente, do uso e de alterações nas tabelas.
- **Testes dentro da janela** (descontados e desprezíveis no total):

  | Horário (UTC) | Atividade |
  |---|---|
  | 12:51:09 | Teste de push do proprietário pela tela (entregue pelo cron às 12:52:01) |
  | 17:39:50–17:49:40 | Validação funcional leve (Playwright, sequencial) e 1 evento P0 (17:41:40, entrega em 1,9 s) |
  | Ao longo do dia | ~15 consultas somente leitura de diagnóstico; os testes SQL de agendamento rodaram em PG18 **local**, não em produção |

  São algumas dezenas de requisições contra 222.903 chamadas SQL na janela, menos de 0,1%.

### 3.4 O que não foi medido

| Indicador | Motivo |
|---|---|
| CPU e memória do Supabase | Disponível só no painel (Reports > Database) |
| Mensagens, conexões de clientes e pico do Realtime | Painel (Reports > Realtime) |
| Requisições da API, egress, logs de erro do Supabase | Painel |
| Vercel `jornalir-sistema`: invocações, CPU ativa, duração, memória, transferência, 4xx/5xx | Painel (Usage/Observability). A API de métricas devolveu HTTP 400 ao ChatGPT; não foi tentada aqui |
| Funções da Vercel chamadas pela TV da pauta (15 s visível / 60 s oculta, por TV ligada) | Não se sabe se havia TV ligada na janela |
| Total exato de chamadas HTTP do `pg_net` | Não fazia parte do retrato (`net._http_response` tem retenção curta) |

**Atenção:** o "tempo SQL" acima é a soma de `total_exec_time` do `pg_stat_statements`. Ele **não é CPU** (inclui espera e
I/O e conta processos em paralelo), **não é faturamento** do Supabase (plano/instância fixa; o custo variável é egress,
storage e MAU) e **não é** CPU ativa da Vercel. Ele serve para comparar a proporção entre origens dentro do mesmo
banco.

## 4. Reconciliação com a verificação do ChatGPT

- **"Zero conexões Realtime no momento da consulta":** é compatível com este relatório. Às 03:37–03:40 UTC havia 3
  assinaturas de 1 usuário; depois a aba foi fechada ou solta. Se a contagem do ChatGPT veio de `pg_stat_activity`,
  as conexões `realtime_*` são do próprio serviço (seção 3.2, nota 4). O sinal de cliente é `realtime.subscription`.
- **5.762 execuções de cron sem falhas:** coerente com os 4 jobs por minuto registrados em 04/12 (5.760/dia). Os crons
  não mudaram na etapa B, nem deveriam (D5 e a unificação não foram autorizados).
- **Vercel HTTP 400:** sem números da Vercel neste relatório.

## 5. Redução obtida e desperdícios restantes

### 5.1 Redução da etapa B

| Alvo | Resultado |
|---|---|
| Leitura do WAL (maior custo) | **0%**: continuou o dia inteiro |
| Tempo SQL total | −12% (indicativo; base curta) |
| Consultas do sininho/Agenda | Baixas (28/h). Coerente com D1 (liderança entre abas e menos consultas redundantes); sem base "antes" isolada |
| Crons | Inalterados (5.760/dia), já filtrados em SQL desde 28/11 |

### 5.2 Desperdícios restantes (por ordem de peso)

1. **Realtime lendo o WAL: 48,1 s/h, 86,6% do tempo SQL, 169 mil chamadas/dia.** Mantido por qualquer assinatura
   `postgres_changes`. Às 03:37 UTC eram 3 assinaturas de 1 usuário (`admin_notifications` ×2,
   `site_interest_requests` ×1), criadas à 00:00 em Brasília. O código atual do sininho (`AdminNotificationBell`) assina
   as mesmas tabelas, então não dá para saber pela assinatura se a aba era antiga ou nova. Hipóteses, **não
   distinguidas**:
   - (a) aba aberta antes do deploy, nunca recarregada, rodando o código anterior a D1/D2 e reconectando sozinha;
   - (b) aba com o código novo e **visível**, por exemplo um computador com o painel na tela (D2 só solta após 10 min
     com todas as abas ocultas);
   - (c) outro cliente com `postgres_changes`: Agenda (7–8 tabelas) ou TV da pauta. Menos provável, porque as tabelas
     vistas são só as do sininho.
2. **WAL gerado: 11,5 GB/dia (2,9 commits/s).** A maior parte dos commits coincide com o ritmo das leituras do WAL
   (~2/s). A hipótese, **não medida**, é que a própria leitura do Realtime e os crons gerem boa parte desse WAL. Não há
   base anterior para comparar.
3. **`cron.job_run_details`:** +5.760 linhas/dia, sem retenção (46 MB em 04/12, D5 não autorizado).
4. **TV da pauta:** 240 funções da Vercel por hora por TV visível (estimativa do código), se houver TV ligada.

## 6. Recomendação para a próxima etapa

Em ordem. Cada item precisa da autorização indicada.

1. **Distinguir as hipóteses (a)/(b) sem custo de infraestrutura:** pedir à equipe para recarregar ou fechar todas as
   abas do IR Controle (ação operacional, sem código). Depois, uma janela curta de madrugada com **2 retratos** iguais
   aos de B, 1 h de intervalo, mais 1 leitura de `realtime.subscription`. Se as assinaturas forem 0 e as leituras do WAL
   caírem a ~0, D1/D2 funcionam e o resíduo vinha de abas antigas. A verificação do ChatGPT (0 conexões) já sugere
   esse momento como oportunidade. Autorização: só leitura.
2. **Se o WAL continuar com assinatura de aba visível**, a correção estrutural é tirar o `postgres_changes` do sininho,
   da lista de interesses, da Agenda e da TV. A campainha por Broadcast privado (`realtime.messages`), já preparada e
   isolada na branch `feat/campainha-eventos-20261204`, faz isso (fases F2/C). Estimativa: até ~48 s/h (~86% do
   tempo SQL) enquanto houver painel aberto. Autorização: migration, deploy e piloto, com nova medição de 24 h igual a B.
3. **Retenção do log do cron (D5)**, com auditoria e autorização de SQL em produção.
4. **Números dos painéis** (proprietário), na janela de B, para fechar CPU, memória, Realtime e Vercel. Indicadores na
   seção 3.4.
5. **Não fazer agora:** unificar crons, mudar a TV (15 s), agir sobre o WAL gerado sem base de comparação.

## 7. Arquivos

- Retratos: `scratchpad/piloto-B-inicio.json`, `scratchpad/piloto-B-fim.raw`. A pasta de sessão é temporária; os números
  estão transcritos na seção 3.1.
- Consulta do retrato: transcrita no apêndice A (somente leitura).
- Status: `docs/STATUS-E-HANDOFF.md` (78) e (79).

## Apêndice A — consulta do retrato (somente leitura)

```sql
-- Piloto da campainha — retrato de métricas SOMENTE LEITURA (consultas leves de catálogo/estatística).
-- Rodar no início e no fim de cada janela (A, B, F2, C) e comparar as diferenças por hora.
-- Não grava nada, não reinicia estatísticas, não cria eventos.
select json_build_object(
  'tirado_em', now(),
  -- Tempo de banco total e das linhas que interessam (pg_stat_statements é cumulativo: comparar diferenças).
  'banco_total', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 0)) from pg_stat_statements),
  'wal_postgres_changes', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 0))
                             from pg_stat_statements where query ilike '%realtime.list_changes%' or query ilike '%pg_logical_slot_get_changes%'),
  'realtime_messages_sql', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 2))
                              from pg_stat_statements where query ilike '%realtime.messages%'),
  'gatilhos_campainha', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 2))
                           from pg_stat_statements where query ilike '%bell_signal%'),
  'consultas_sininho', (select json_build_object('calls', sum(calls), 'ms', round(sum(total_exec_time)::numeric, 1))
                          from pg_stat_statements where query ilike '%admin_notifications%' or query ilike '%site_interest_requests%' or query ilike '%agenda_event_invitees%'),
  -- Replicação lógica (os dois slots do Realtime): atraso e se estão ativos.
  'slots', (select json_agg(json_build_object('slot', slot_name, 'ativo', active,
             'atraso_kb', round(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn) / 1024))) from pg_replication_slots),
  'wal_gerado_mb', round(pg_wal_lsn_diff(pg_current_wal_lsn(), '0/0') / 1048576),
  -- Avisos do Broadcast do banco (só existem depois da migration).
  'avisos_campainha', (select json_build_object('total', count(*), 'ultima_hora', count(*) filter (where inserted_at > now() at time zone 'utc' - interval '1 hour'),
                         'por_evento', (select json_object_agg(event, c) from (select event, count(*) c from realtime.messages group by event) x))
                         from realtime.messages),
  -- Conexões abertas por aplicação (Realtime, PostgREST, cron...).
  'conexoes', (select json_object_agg(coalesce(nullif(application_name, ''), usename), c)
                 from (select application_name, usename, count(*) c from pg_stat_activity where datname = current_database() group by 1, 2) x),
  'banco', (select json_build_object('commits', xact_commit, 'blocos_lidos', blks_read, 'blocos_cache', blks_hit) from pg_stat_database where datname = current_database())
);
-- CPU e memória: painel do Supabase (Reports > Database), mesma janela; Mensagens/conexões do Realtime: Reports > Realtime;
-- invocações da Vercel: painel do projeto jornalir-sistema (Usage > Functions), mesma janela.
```
