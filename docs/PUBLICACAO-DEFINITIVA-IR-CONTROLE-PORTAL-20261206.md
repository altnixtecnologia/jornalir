# Publicação definitiva: IR Controle e portal (preparada em 06/12/2026, aguardando autorização)

Para o proprietário e a análise externa. **Nada foi publicado:** sem push, deploy, migration em produção, exclusão,
desconexão geral ou ativação experimental. Consultas em produção somente de leitura.

## 0. Estado local (commits autorizados e feitos)

| Branch | Commit | Situação |
|---|---|---|
| `feat/login-sessoes-consumo-20261206` | `a2bab5c5` | login e sessões, commit local |
| `integracao/consolidacao-20261206` | `a2bab5c5` | fast-forward de `6c23c978`, sem merge e sem conflito |
| `feat/campainha-eventos-20261204` | `499effbc` (renumeração), `4eac25cd` (Agenda/TV Broadcast) | **isolada**, fora da consolidação |
| `feat/d5-retencao-cron-20261206` | `62d2ee70` | **isolada**, fora da consolidação |
| `feat/dispositivos-push-20261205` | `11e0242f` | já commitada; fora da consolidação (decisão separada) |
| `feat/agendamento-redes-20261205` | `195b5443` | já commitada; fora da consolidação (decisão separada; migration `20261210100000`) |

- **Linha de produção no GitHub:** `origin/solicitacoes-financeiro-contratos-irc-20261031` = `f88e4a93`, que é a versão
  publicada do IR Controle (`dpl_G7E2vbre…`). A consolidação está **31 commits à frente, por fast-forward** (sem force push).
- **`origin/main`** tem 1 commit fora da consolidação (`9a2ae7b0`, só documentação de cadastros). Não é a linha de
  produção, e nada dele é necessário.
- **Preservado:** os 3 stashes, todas as branches e todos os worktrees.

## 1. O que entra no próximo deploy (`f88e4a93` → `a2bab5c5`)

### IR Controle (`jornalir-sistema`, controle.altnix.com.br): 49 arquivos de `apps/sistema`

| Funcionalidade | Commits | Observação |
|---|---|---|
| Login com contas lembradas; gerenciador de senhas | `a2bab5c5` | só e-mail e nome no navegador; nenhuma senha armazenada |
| Encerramento por inatividade de 15 min entre abas, aviso de 1 min, retorno à página anterior | `a2bab5c5` | sem polling nem servidor |
| "Sair" só nesta sessão (`scope: local`) | `a2bab5c5` | antes, o `signOut()` global derrubava todos os aparelhos |
| Rascunho de recuperação do editor de matérias | `a2bab5c5` | isolado por conta (seção 3) |
| Textos e regra da Pauta TV 24 h | `a2bab5c5` | depende da migration `20261211100000` para a regra (seção 2) |
| Preferências de notificação com consentimento explícito; teste direto ao dispositivo (1 a cada 2 min) | `e66f62dc`, `20be1451` | tabela `native_push_rate_limits` já existe |
| Fotos convertidas em WebP no navegador; media-proxy exige sessão e permissão editorial | `9cdeb324`, `3c1f4644` | |
| Revalidação do portal ao publicar | consolidação | inerte sem `PORTAL_REVALIDATE_*` |
| Constante do R2 após os imports | `cbe75524` | sem mudança de comportamento |

**Não entram:** campainha, Agenda/TV Broadcast, D5, dispositivos, agendamento das redes, importador real.
Financeiro, Asaas, NFS-e e Contratos não foram alterados.

### Portal (`jornalir`): 63 arquivos de `apps/site`

- módulo 1: cache inteligente, invalidação por evento, armazenamento local;
- módulo 2: galeria por lotes, capa prioritária, publicidade pausada em aba oculta;
- Jornal Online: P1 (lista em cache, tag `pub:editions`) e P3 (ETag e 304 no proxy de PDF/capa).

O login não tocou no portal. O build do portal aprovado em (74) continua válido.

## 2. Matriz de migrations × registro oficial (consulta somente leitura, 06/12/2026)

**Comparação completa:**
- 291 versões na árvore da consolidação e 294 no registro de produção;
- 15 versões da árvore não aparecem no registro com o mesmo número.

Análise das 15 versões, pelo **nome**:

| Versões na árvore | Situação real | Necessária para o deploy? |
|---|---|---|
| `20261117193000`, `221000`, `223000`, `224000`, `224700`, `224800` (6) | **já aplicadas** com outras versões (`20261117192126`, `221532`, `221703`, `221814`, `224922`, `225015`): mesmos nomes (`article_original_source_url`, `articles_admin_edition_order`, `articles_edition_sort_cache`, `remove_unneeded_edition_sort_view`, RLS initplan ×2) | não, já está no banco |
| `20261122340400` … `20261122341000` (7, NFS-e) | **já aplicadas** com as versões `20261114195153` … `20261116011525` (mesmos nomes) | não, já está no banco |
| `20261207100000_portal_revalidate_on_article_status` | **pendente** | IR Controle: **não**. Portal: opcional, só para matérias programadas (sem ela, aparecem em até 60 s) |
| `20261211100000_tv_pauta_activation_24h` | **pendente** | **sim, antes do deploy do IR Controle** (sem ela o painel diria "24 horas" e a TV desligaria à meia-noite; o código funciona nos dois casos) |

**18 versões só no registro:** `ir_controle_staff_push_devices`, `staff_agenda_notify_outbox`, NFS-e etc. Foram aplicadas a
partir de outras linhas ou com versão diferente. São esperadas e não exigem ação.

**Conferência por objeto**, independente do número de versão: todas as **177 RPCs** e **123 tabelas/views** que os
códigos do IR Controle e do portal chamam (`.rpc()`/`.from()` em `a2bab5c5`) **existem em produção**.

**Conclusão:**
- IR Controle: só `20261211100000` é necessária.
- Portal: `20261207100000` é opcional e depende do Vault configurado antes.
- Não fazem parte deste deploy: `20261210100000` (agendamento), `20261212100000` (campainha), `20261213100000` (D5),
  `20261214100000` (Agenda/TV).

## 3. Rascunhos isolados por usuário

| Camada | Proteção |
|---|---|
| Armazenamento | `sessionStorage` da própria aba (não compartilhado; some ao fechar), validade de 12 h, só campos editoriais |
| Chave | `ir-rascunho-v1:<id do usuário>:<matéria>` |
| Entrada no sistema | **novo:** ao entrar com senha, os rascunhos de qualquer OUTRA conta na aba são apagados antes de navegar |
| Leitura | `readSessionDraft` apaga os de outras contas e os vencidos, e confere `u` e `scope` |
| Editor | **novo:** sem usuário (carregando, saindo, trocando de conta), nenhum rascunho fica disponível. O aviso só aparece, e "Recuperar" só aplica, se o dono e a matéria do rascunho forem os da sessão atual |
| Recuperação | só por ação do usuário; avisa quando a matéria foi salva depois |

Testes: `session-drafts.test.ts` 5/5 (novo caso: A sai, B entra na mesma aba, o rascunho de A some e nunca é oferecido).
Junto com login e senha: 17/17. `tsc` 0. `next build` do IR Controle **OK** na consolidação, com variáveis públicas
fictícias e nenhuma chave real.

## 4. Experimentais desativados

- **Código fora da publicação:** a campainha e a Agenda/TV Broadcast **não estão na consolidação**. A busca por
  `BELL_SIGNAL_MODE`, `openAgendaSync`, `staff-bell` e `staff-agenda` em `a2bab5c5` não encontrou nada.
- **Migrations fora da publicação:** as migrations desses recursos (`20261212100000`, `20261214100000`) também não
  entram.
- **Duas travas para a publicação futura, além de as migrations não estarem aplicadas:**
  - as variáveis `NEXT_PUBLIC_BELL_SIGNAL_MODE` e `NEXT_PUBLIC_AGENDA_SIGNAL_MODE` ausentes mantêm o comportamento atual;
  - interruptores de emergência no banco.
- **Conferência antes do deploy:** confirmar que essas variáveis não existem no projeto `jornalir-sistema`.

## 5. Sequência definitiva de publicação

### A. IR Controle (primeiro)

1. **Push**: `integracao/consolidacao-20261206` (`a2bab5c5`) para a linha de produção
   `solicitacoes-financeiro-contratos-irc-20261031`, por fast-forward. Sem force push.
2. **Migration `20261211100000`** em produção:
   - antes: conferir no registro que `20261211100000` não existe e que `tv_pauta_set_activation(boolean)` existe;
   - aplicar;
   - depois: conferir a nova versão no registro e que a TV continua desligada (`active_until` nulo).
3. **Vercel:**
   - `Remove-Item Env:VERCEL_TOKEN`;
   - renovar a sessão do CLI no contêiner;
   - `pwsh scripts/vercel-guarda-conta.ps1 -ProjectId prj_feFmo15MHIg709l6QFW27LLnJhpU` deve terminar em **OK**;
   - conferir que não há variáveis `NEXT_PUBLIC_*_SIGNAL_MODE`.
4. **Build e deploy:**
   - build no contêiner a partir de `git archive a2bab5c5`;
   - `vercel deploy --prebuilt --prod --skip-domain --scope suportealtnix-5004`;
   - smoke no URL do deployment;
   - `vercel promote`.
5. **Não configurar `PORTAL_REVALIDATE_*` nesta etapa.**
6. **Homologação autenticada** (seção 6). Se reprovar, rollback (seção 7).

### B. Portal (depois de A estável, decisão separada)

1. Registrar o deployment atual do portal, que é o rollback.
2. Gerar o segredo (48+ caracteres):
   - `PORTAL_REVALIDATE_SECRET` em `jornalir` e em `jornalir-sistema`;
   - `PORTAL_REVALIDATE_URL` em `jornalir-sistema`.
3. Opcional (matérias programadas):
   - Vault `portal_revalidate_url` e `portal_revalidate_secret`;
   - migration `20261207100000` (rollback: `drop trigger`/`drop function`).
4. Guarda com `-ProjectId prj_wtPXmg99fnQXUeu49HsPaBZZiKHV`; build; deploy prebuilt; smoke; promote.
5. Redeploy do IR Controle só para ler as variáveis novas (ou na próxima publicação).
6. Testes físicos do portal e do Jornal Online: celular, app instalado, galerias, anúncios em aba oculta, PDF/304.

### C. Depois, cada um com decisão própria

1. Agendamento das redes (`20261210100000`) e dispositivos.
2. D5:
   - aplicar com o job desativado;
   - rodar a simulação;
   - ativar;
   - acompanhar a 1ª execução e o registro em `audit_events`.
3. Campainha e Agenda/TV:
   - migrations `20261212100000` e `20261214100000`;
   - deploy com as variáveis ausentes;
   - piloto só do proprietário;
   - medição do WAL.
4. Desconexão geral das sessões antigas (seção 7.2), opcional, depois de A.

## 6. Homologação funcional autenticada (IR Controle publicado)

Executar com a conta do proprietário, em computador e celular. Registrar ok/falha e horário de cada item.

| # | Cenário | Esperado |
|---|---|---|
| H1 | Entrar com "Lembrar minha conta" | navega para `/sistema`; a conta aparece na próxima ida ao login; o gerenciador oferece salvar a senha |
| H2 | Escolher a conta lembrada; "Usar outra conta"; "Esquecer" | campos corretos; esquecer remove só a conta escolhida |
| H3 | Abrir `/login?next=/agenda` e entrar | vai para `/agenda`; `next` externo (`//site`, `https://…`) vai para `/sistema` |
| H4 | 2 abas abertas; usar só uma por 15 min | nenhuma das duas encerra (atividade compartilhada) |
| H5 | 2 abas paradas | aviso aos 14 min nas duas; "Continuar conectado" em uma vale para as duas |
| H6 | Deixar encerrar | as duas vão para `/login?erro=inatividade&next=<página>`; ao entrar, volta à página e à pesquisa anteriores |
| H7 | Notebook suspenso por mais de 15 min | ao voltar, encerra na hora, sem ações com a sessão antiga |
| H8 | Editar matéria sem salvar e deixar encerrar | sem o diálogo "sair do site?"; após entrar, aviso com Recuperar/Descartar; Recuperar restaura o texto; salvar apaga o rascunho |
| H9 | Mesmo caso, mas entrar com OUTRA conta na mesma aba | nenhum rascunho oferecido; voltar com a 1ª conta também não traz (apagado na entrada da 2ª) |
| H10 | "Sair" no computador com o celular logado | o computador sai; **o celular continua logado** |
| H11 | Notificações depois de entrar de novo | sininho conta; push da Agenda chega no celular; preferências preservadas; teste direto ao dispositivo funciona (e respeita 1 a cada 2 min) |
| H12 | Pauta TV: ligar pelo controle | prazo exibido = agora + 24 h; desligar funciona; TV pareada mostra desligada em até 15 s |
| H13 | Imagens: enviar foto pelo celular | conversão para WebP, orientação correta |
| H14 | Realtime | Agenda atualiza com alteração feita em outra aba; nenhum erro no console relacionado a canais |

Critério de aprovação: H1 a H12 sem falha. H13 e H14 podem ser registrados como ressalvas, se não bloquearem o uso.

## 7. Rollback e sessões antigas

### 7.1 Rollback

| Parte | Como | Observação |
|---|---|---|
| IR Controle (código) | `vercel promote dpl_G7E2vbreJfe3ki4zgt25e3HeR6Mf --scope suportealtnix-5004` | imediato; as contas lembradas e os rascunhos ficam no navegador e são ignorados pela versão antiga |
| Migration TV 24 h | `supabase/rollback/20261211100000_tv_pauta_activation_24h.rollback.sql` (volta à meia-noite) | validado em banco descartável (22/22). Só é necessário se a regra de 24 h for rejeitada; o código antigo funciona com ela |
| Portal | `vercel promote <deployment anterior registrado>` | migration `20261207100000`: `drop trigger`/`drop function` |
| GitHub | nada a desfazer | a linha só avança por fast-forward; voltar o código é feito pela Vercel, não por reescrita do histórico |

### 7.2 Desconexão das sessões antigas (opcional, autorização própria, depois de A)

Procedimento: `tests/release/encerramento-geral-sessoes-ir-controle.sql`.

- **Escopo:** apaga só `auth.sessions` da equipe. Hoje são 10 sessões, de 5 pessoas, e 0 fora da equipe.
- **Não é imediato:** o JWT já emitido vale até o `exp`.
  - Uma aba antiga cai quando a renovação é recusada (o AuthGate antigo leva ao login) ou quando o Realtime vence o JWT.
  - Uma aba congelada cai por falta de heartbeat.
- **Sucesso:**
  - 0 sessões antigas da equipe logo após a execução;
  - 0 assinaturas Realtime criadas antes da execução, depois do maior `exp`.
- **Etapas:**
  1. avisar a equipe;
  2. etapas 0/1, só leitura (anotar o número esperado);
  3. etapa 2, em transação com conferência;
  4. etapa 3, logo após e depois do prazo.
- **Reversão:** nenhuma é necessária; cada pessoa só entra de novo.
- **Cuidado:** não apagar linhas de `realtime.subscription` manualmente.

## 8. Testes desta etapa

Só onde a integração mudou código: rascunhos, login e senha 17/17; `tsc` 0; `next build` do IR Controle OK. O
fast-forward não alterou nenhum outro arquivo, e os demais testes aprovados não foram repetidos.
