# Desperdícios em consultas ao Supabase e funções da Vercel — 04/12/2026

Escopo: identificação direcionada, sem repetir auditorias completas e sem serviço novo. **Nada foi alterado em produção.**
Medições feitas só com leituras em `pg_stat_statements`, `cron.*` e `realtime.subscription` pela API de gerenciamento,
mais leitura do código. WhatsApp não está no escopo: o automático segue preservado e o de atendimento é tratado à parte.

## 1. Medição atual (real)

Dois retratos de `pg_stat_statements`, 15,2 min de intervalo (sexta, cerca de 19 h, uso baixo):

| Origem | Tempo de banco | Chamadas |
|---|---|---|
| Realtime lendo o WAL (`postgres_changes`) | **11,9 s (92,9%)** | 117/min |
| 4 crons por minuto (já filtrados em SQL) | 0,7 s (5,4%) | 1/min cada |
| Feed público de notificações (rate limit + feed) | 0,07 s | 0,5/min |
| Todo o resto | menos de 0,1 s | — |

Acumulado desde 02/11 (inclui o período anterior às correções): Realtime/WAL 3,46 milhões de chamadas e **22.807 s**,
contra cerca de 1.566 s do maior cron.

Assinaturas Realtime no momento: `admin_notifications` (2) e `site_interest_requests` (1). Isso corresponde a uma aba
do sistema aberta com o sininho. Enquanto houver qualquer assinatura, o Realtime consulta o WAL cerca de 2 vezes por
segundo, a ~6,7 ms cada (≈ 47 s de banco por hora), **com ou sem alteração nas tabelas**.

## 2. Já está eficiente (não mexer)

- **Crons do `pg_cron`:** desde a migration `20261128100000`, só chamam a Vercel quando há trabalho pendente. Em 24 h
  houve 1 chamada HTTP. Os números altos de `claim_*`/`invoke_*` no acumulado são anteriores a 28/11.
- **Middleware do sistema:** limitado a `/sistema`, `/agenda`, `/tv` e `/login`; o portal não passa por ele.
- **Cabeçalho do portal:** as duas consultas do navegador (`public_editorial_sections`, `site_offer_settings`) já foram
  trocadas por `/api/public/navegacao` em cache no Módulo 1 (local, aguardando publicação).

## 3. Desperdícios e propostas (nenhuma implementada)

| # | Desperdício | Proposta (prioriza navegador, reuso e execução sob demanda) | Ganho | Risco |
|---|---|---|---|---|
| D1 | Sininho do sistema (`AdminNotificationBell`) mantém 3 assinaturas Realtime **mesmo com a aba oculta ou esquecida aberta**, o que mantém a leitura do WAL (93% do banco) | Remover os canais quando a aba fica oculta e reassinar mais um `refresh()` ao voltar. O `SiteRequestNotificationBell` (não usado em nenhuma tela) pode ser retirado | Sem abas visíveis, o Realtime para de consultar o WAL. Estimativa: maior parte dos ~47 s/h | Baixo: o aviso chega ao voltar à aba (já há `refresh` em foco e visibilidade). Só código do sistema |
| D2 | O mesmo sininho faz **também** polling a cada 30 s (3 a 4 consultas por vez) com o Realtime ativo; ~90 mil execuções de cada contagem desde 02/11 | Polling como rede de segurança a cada 5 min. Realtime, foco e visibilidade continuam disparando | Cerca de 10× menos consultas por aba visível | Baixo |
| D3 | Agenda e TV da pauta assinam 7 a 8 tabelas cada (também mantêm o WAL ativo). A TV em modo dispositivo faz polling de `/api/tv-pauta/snapshot` a cada **5 s** (17.280 funções Vercel e RPCs de ~29 ms por dia por TV ligada; 5.680 chamadas desde 02/11) | Agenda: mesma regra de D1 (soltar canais com a aba oculta). TV dispositivo: 30 s e/ou resposta 304 quando o snapshot não mudou (hash) | Até 6× menos funções na TV | Médio: a TV mostra mudanças com até 30 s de atraso; precisa de validação do proprietário |
| D4 | Alternativa estrutural a D1/D3: trocar `postgres_changes` por **Broadcast disparado por gatilho** (`realtime.broadcast_changes`), que não lê o WAL | Avaliar como módulo próprio | Elimina o custo fixo do WAL | Exige migration, políticas em `realtime.messages` e mudança nos 4 clientes. Não recomendado antes de D1 |
| D5 | `cron.job_run_details`: **254.833 linhas / 46 MB**, crescendo 5.760 linhas/dia sem limpeza (os 4 crons por minuto). Também gera WAL que o Realtime precisa decodificar (hipótese, não medido) | Job diário em SQL apagando registros com mais de 7 dias | Libera cerca de 46 MB e mantém a tabela em ~40 mil linhas | Baixo, mas é **SQL em produção**: exige autorização |
| D6 | Feed público de notificações: polling de 2 min **mesmo com a aba oculta**, e cada GET com token gera também um preflight CORS (sem `Access-Control-Max-Age`), ou seja, 2 funções Vercel por ciclo, mais 1 escrita de rate limit e 2 a 3 consultas | Pausar com a aba oculta e buscar ao voltar; `Access-Control-Max-Age: 600` nas rotas `/api/public/*` | Até metade das funções; zero com a aba oculta | Baixo. Mexe no portal (site) e no sistema (CORS) |
| D7 | Páginas do sistema chamam `auth.getUser()` no middleware e de novo no servidor (~92 mil leituras de sessão desde 02/11) | Avaliar `getClaims()` (validação local do JWT) onde a checagem é só de identidade, mantendo a validação no servidor para escrita | Menos idas ao Auth | Médio: depende da configuração de chaves JWT. Só investigar |

Recomendação de ordem: **D1 + D2** (um único módulo pequeno no sistema, só navegador), depois **D5** (com autorização
de SQL), **D6**, e D3 com decisão sobre a TV. D4 e D7 só se as medições após D1 ainda justificarem.

## 4. Como medir depois

Repetir os dois retratos de `pg_stat_statements` (só leitura) com a mesma janela e comparar a linha do WAL e
`realtime.subscription` com o sistema aberto em aba oculta.

## 5. Módulo de otimização (04/12/2026, noite) — implementado LOCALMENTE, sem commit

Por instrução do proprietário, nenhum commit, deploy, migration ou escrita em produção foi feito nesta etapa. As
alterações estão na working tree desta branch. O único push foi a regularização das permissões (`a69bfe93..311f3d74`,
fast-forward na linha de produção).

### 5.1 Mapa das notificações (verificado no código antes de alterar)

| Mecanismo | Onde | Som/vibração | Depende do Realtime? |
|---|---|---|---|
| Web Push da equipe | `public/sw.js` (`showNotification`, `vibrate`, `renotify` na agenda), enviado por `/api/cron/push` | **Sim**, conforme as preferências (`sound_enabled`/`vibration_enabled`) e o aparelho | **Não**: chega com a aba oculta ou fechada e no PWA |
| Push nativo (apps) | FCM (`native-push`) | Sim | Não |
| Sininho (`AdminNotificationBell`, em `AdminHeader`) | contador (solicitações do site + `admin_notifications` não lidas + convites pendentes da agenda) e aviso visual de 8 s | **Não toca som** | Sim, para solicitações e notificações; **convites não têm Realtime** e só chegavam pelo ciclo de 30 s |
| `SiteRequestNotificationBell` | não é usado em nenhuma tela | — | — |
| Agenda | `router.refresh()` agrupado (no máximo 1 por minuto) | Não | Sim; **com a aba oculta os eventos já eram ignorados** |
| TV da pauta (sessão) | Realtime + `router.refresh` a cada 60 s | Não | Sim |
| TV da pauta (dispositivo) | `/api/tv-pauta/snapshot` a cada 5 s | Não | Não |
| Feed público do portal | `GET /api/public/notifications` a cada 2 min | Não (o som vem do push do portal) | Não |

**Correção (revisão arquitetural, entrada 65):** o Web Push e o push nativo independem do Realtime, mas são enviados
pela rota `agenda-telegram`. Desde `20261128100000`, essa rota só é chamada com lembrete de agenda ou aviso de Telegram
pendente. A entrega do push depende de corrigir essa condição (P0 em `docs/REVISAO-ARQUITETURAL-EVENTOS-20261204.md`).

Na medição, havia 3 assinaturas ativas (2 de `admin_notifications` + 1 de `site_interest_requests`), o que corresponde
a **uma única aba do sistema aberta**. Mesmo assim, ela manteve o Supabase lendo o WAL 117 vezes por minuto, o que
representou 93% do tempo do banco.

### 5.2 D1/D2: sininho e Agenda (`AdminNotificationBell.tsx`, `lib/browser/tabLeadership.ts`, `AgendaWorkspace.tsx`)

- **Uma aba por navegador mantém o Realtime.** A liderança é decidida pelo Web Locks, recurso nativo. As outras abas
  recebem contador e avisos pelo BroadcastChannel, sem consultar o banco e sem abrir assinatura. A aba que fica visível
  assume a liderança e recalcula na hora. Quando a líder fecha, a próxima assume sozinha. Em navegador sem esses
  recursos, cada aba trabalha sozinha, como antes.
- **Consultas redundantes cortadas.** Com o Realtime conectado, o ciclo de 30 s consulta só os convites, que não têm
  Realtime. As três contagens completas rodam por evento, foco, volta à aba e reconexão, e a cada 5 min como rede de
  segurança. Sem conexão, o ciclo volta a ser completo a cada 30 s (comportamento anterior).
- **Aba esquecida aberta.** Se nenhuma aba do sistema ficar visível por **10 min**, o Realtime é solto. Ao voltar, a
  aba reconecta e recalcula tudo. A Agenda segue a mesma regra e reconcilia pelo callback de reconexão, que já
  existia; durante a pausa ela não exibe "offline".
- **Preservado:**
  - avisos importantes: chegam ao contador e ao aviso visual;
  - **som com o funcionário em outra aba**: vem do push e não foi alterado;
  - contador de não lidas;
  - push;
  - atualização ao retornar;
  - PWA: mesmos recursos de página.

  Melhoria colateral: um aviso visual que chega com a aba oculta agora fica guardado e aparece quando o funcionário
  volta. Antes ele sumia sem ser visto depois de 8 s.

### 5.3 D3: TV da pauta (`PautaTvBoard.tsx`)

- O ciclo **já parava** com a TV desativada (`inactive`) e expirada (temporizador local). Isso foi mantido.
- 5 s → **15 s**: a desativação manual passa a chegar em até 15 s; a expiração continua imediata.
- Com a página oculta: no máximo 1 consulta por minuto. O ciclo nunca para de vez, para que um WebView de quiosque que
  informe "oculto" não congele o painel. Ao voltar ou reconectar, consulta na hora.
- Nenhum serviço ou conexão permanente foi criado.

### 5.4 D6: feed público (`NotificationCenterContext.tsx`, `lib/publicApi/cors.ts`)

- O polling de 2 min só roda com a aba visível. Ao voltar, busca na hora se a última leitura passou de 2 min.
- Os dados continuam reaproveitados no provider do layout: a navegação dentro do portal não refaz a busca.
- `Access-Control-Max-Age: 600`: o navegador guarda o preflight por 10 min. Sem isso, o Chrome guarda por 5 s, e cada
  GET com token gerava OPTIONS + GET, ou seja, 2 funções por ciclo.
- A allow-list de origem, o token no cabeçalho e o rate limit continuam valendo em cada requisição.
- O push e o som do portal não dependem do feed.

### 5.5 Medições e estimativas (separadas)

**Medido (real, produção, só leitura):** Realtime/WAL com 1 aba aberta: 117 consultas/min, 11,9 s de banco em
15,2 min (≈ 47 s/h, 93% do total). **Medido (Chrome real, local):** liderança com 3 abas: uma líder; a visível toma a
frente e a anterior encerra; ao fechar a líder, a próxima assume; o estado chega às outras pelo BroadcastChannel.

**Estimado (a confirmar após publicação, repetindo os retratos de `pg_stat_statements`):**

| Item | Antes | Depois |
|---|---|---|
| Realtime com aba esquecida (noite/fim de semana) | WAL ~2x/s indefinidamente (≈ 47 s de banco/h, ≈ 19 min/dia) | Solto após 10 min; 0 depois disso, **se** o Realtime parar de ler o WAL sem assinantes (comportamento esperado, a confirmar) |
| Sininho, por hora, com N abas visíveis | N × (360–480) consultas + N conjuntos de assinaturas | 140–260 consultas por navegador + 1 conjunto |
| TV dispositivo, por TV ligada | 720 funções Vercel/h + 720 RPCs (~29 ms) | 240/h visível; 60/h oculta |
| Feed público, aba oculta | 30 GET/h (+30 OPTIONS com token), cada GET com 1 escrita de rate limit + 2–3 consultas | 0 |
| Feed público, aba visível com token | 30 GET + 30 OPTIONS/h | 30 GET + ~6 OPTIONS/h |

### 5.6 Testes realizados

- `apps/sistema`: `test/realtime-notifications-d1-d6.test.ts` (novo: liderança com simulação fiel do Web Locks,
  regras do sininho, push intacto, Agenda, TV, feed e CORS), mais `pauta-tv-activation`,
  `cron-consumption-and-staff-check` (atualizados para as novas regras), `agenda-pauta-navigation` e
  `site-notification-clear-device`: **20/20**.
- `tsc` sem erros em `apps/sistema` e `apps/site`.
- Liderança em Chrome real (3 abas).
- **Não feito:** teste com sessão real da equipe e Supabase real (exige publicação) e teste em PWA instalado e em
  celular físico.

## 6. D5: logs do cron (investigação; nada excluído, nenhum SQL executado)

- **Composição** (≈ 254,9 mil linhas na leitura das 19 h, 46 MB, desde 26/09):
  - 254.914 execuções `succeeded` com mensagem `1 row` dos 4 jobs por minuto (`publish-due-scheduled-articles`,
    `agenda-telegram-reminders`, `publish-due-newspaper-editions`, `edition-materias-worker`). A mensagem é **idêntica
    havendo trabalho ou não**: não informa o que aconteceu;
  - 16 falhas: 14 `job startup timeout` entre 02/11 e 25/11, e 2 de configuração do Vault em 06/11;
  - poucas execuções dos jobs diários (financeiro, alertas de credenciais, vigia do Instagram).
- **Úteis:** as falhas e as execuções dos jobs diários. O trabalho efetivo já fica registrado nas próprias tabelas
  (`articles`, `newspaper_editions`, `site_request_telegram_dispatches`, publicações sociais, `audit_events`,
  `billing_*`, `nfse_*`, `notification_events`) e em `net._http_response` (6 h). **Nenhum** log de auditoria, financeiro,
  fiscal, de segurança ou de publicação está em `cron.job_run_details`.
- **Retenção atual:** nenhuma. `cron.log_run = on`, e não existe job de limpeza.
- **Crescimento:** ≈ 190 bytes por linha com índices. Os 5.760 registros/dia dão ≈ 1,1 MB/dia, **≈ 33 MB/mês, ≈ 400
  MB/ano**.
- **Evitar na origem:**
  - **Proposto:** um único job "despachante por minuto" chamando as 4 funções, cada uma com seu próprio bloco de
    exceção. A falha de uma não impede as outras, e o job termina `failed` citando qual falhou, então a falha continua
    registrada. Gera 1.440 linhas/dia (−75%) e 3 processos de job a menos por minuto. Quase todas as funções saem cedo
    sem trabalho, e as chamadas HTTP são assíncronas (`pg_net`), então uma não atrasa as outras.
  - **Rejeitado:** desligar `cron.log_run`. Também apagaria o registro das falhas, e no Supabase depende de
    configuração do servidor.
- **Política proposta, só para esse log operacional:** limpeza diária às 03:30 (horário de Brasília).
  - sucessos dos 4 jobs por minuto: 14 dias;
  - sucessos dos demais jobs: 180 dias;
  - falhas: 365 dias.

  Regime estável: ≈ 80 mil linhas (≈ 15 MB), ou ≈ 20 mil (≈ 4 MB) com o despachante. O espaço liberado é reaproveitado
  pela tabela, sem `VACUUM FULL`.
- **Rascunho para a futura migration (NÃO executado):**

```sql
select cron.schedule('cron-run-details-retention', '30 6 * * *', $$
  delete from cron.job_run_details d
   where (d.status = 'succeeded' and d.end_time < now() - interval '14 days'
          and d.jobid in (select jobid from cron.job where jobname in ('publish-due-scheduled-articles',
            'agenda-telegram-reminders','publish-due-newspaper-editions','edition-materias-worker')))
      or (d.status = 'succeeded' and d.end_time < now() - interval '180 days')
      or (d.status <> 'succeeded' and coalesce(d.end_time, d.start_time) < now() - interval '365 days');
$$);
```

## 7. Pendências dos módulos anteriores (registradas para antes da publicação consolidada)

1. **PDF retirado acessível pelo cache por até 1 h.** O proxy responde `public, max-age=3600`, e a borda da Vercel
   guarda respostas 200. Opções a avaliar:
   - `max-age` menor para o PDF: com P3, a revalidação custa só HEAD + 304, sem reenviar os 6 MB, desde que a borda
     revalide de forma condicional (medir);
   - URL versionada (P2) com prazo aceito pelo proprietário.

   Decidir antes de publicar o Jornal Online.
2. **Lista de edições se a invalidação falhar:** o atraso máximo é o TTL de 300 s. Avaliar nova tentativa do aviso
   `edition` no sistema e registro de falha visível para a equipe.
3. **Fotos em Android e iPhone físicos:** testar depois. A validação até agora foi só desktop e emulação.
4. **Safari e WebP:** não presumir incompatibilidade definitiva com base em simulação. Testar em Safari real se o
   `toBlob("image/webp")` gera WebP.
5. **Plano B do servidor:** preservado. Ele converte quando o navegador não converte.
6. **Domínio próprio do R2:** continua adiado até a entrada definitiva do portal.

## 8. Estratégia de consolidação local (preparada, NÃO executada)

- **Base:** a linha de desenvolvimento atual, `solicitacoes-financeiro-contratos-irc-20261031`, em `311f3d74` (já com
  as permissões publicadas). Nunca `origin/main`.
- **Dependência:** `feat/jornal-online-pdf-20261204` **já contém** `feat/portal-cache-inteligente-20261203`
  (`278d4645`, `66145a0a`, `3f7cf14c`, pelo merge `292864cd`). Integrar **só** o Jornal Online traz o cache sem
  duplicar commits. **Não** fazer merge separado nem cherry-pick do portal-cache.
- **Ordem sugerida**, com `git merge --no-ff` em uma branch `integracao/otimizacao-<data>` criada a partir de `311f3d74`:
  1. `feat/jornal-online-pdf-20261204` (portal 1/2 + Jornal Online);
  2. `feat/sync-materias-20261204`;
  3. `feat/imagens-navegador-20261204`;
  4. `docs/desperdicios-supabase-vercel-20261204` (este módulo, depois de autorizado o commit).
- **Conflitos simulados** com `git merge-tree`, sem gravar nada:
  - todos os pares conflitam **só** em `docs/STATUS-E-HANDOFF.md`, onde cada branch acrescenta entradas no topo.
    Resolver mantendo **todas** as entradas, ordenadas pelo número (49 → 64);
  - `apps/sistema/src/providers/r2/mediaStorage.r2.ts` (importador + fotos) se integra automaticamente.
- **Migrations nas branches:**
  - `20261207100000_portal_revalidate_on_article_status.sql` (módulo 1) não faz nada enquanto URL e segredo não estiverem
    no Vault. O número é anterior ao `20261208100000` já aplicado, o que não é problema na aplicação manual pela API,
    mas fica registrado;
  - D5, se aprovado, será uma migration nova.
- **Publicação futura:** o site e o sistema do módulo 1 precisam ir juntos (o sistema envia os avisos `edition` e
  `article`), com `PORTAL_REVALIDATE_SECRET` nos dois projetos. Depois vêm a migration e os segredos no Vault.
- **Validação depois de integrar:**
  - testes de `apps/site` e `apps/sistema`;
  - `tsc` e `next build` dos dois;
  - repetir as medições do portal, do Jornal Online e de `pg_stat_statements`.
