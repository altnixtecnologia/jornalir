# IR Controle — login, sessões e consumo: relatório técnico (06/12/2026)

- **Branch:** `feat/login-sessoes-consumo-20261206`, na worktree `C:/JornalIR-worktrees/login-sessoes-20261206`, criada
  a partir de `integracao/consolidacao-20261206` (`6c23c978`, que contém `f88e4a93`).
- **Sem commit**, por instrução. Também não houve push, merge, deploy, migration em produção, exclusão, desconexão
  geral, piloto ou envio de notificação.
- **Produção:** 3 consultas somente leitura (seção 9). A Pauta TV **já estava desligada**, então nada precisou ser
  desligado.

## 1. Implementado

### 1.1 Login inteligente (computador e celular, mesma tela)

| Pedido | Como ficou |
|---|---|
| Última conta usada, com nome e e-mail | Uma conta lembrada aparece pronta e pede só a senha. Com 2 a 5 contas, aparece a lista "Escolha uma conta", da mais recente para a mais antiga |
| Lembrar minha conta | Caixa marcada por padrão. Desmarcada, a conta não fica guardada e a já guardada é removida |
| Usar outra conta / Trocar de conta | Sempre disponível |
| Esquecer conta neste computador | No "×" de cada conta e na conta escolhida |
| Preenchimento da senha pelo navegador | Formulário real (`name="username"`/`"password"`, `autocomplete="username"`/`"current-password"`). Com a conta escolhida, um campo de usuário somente leitura e visualmente oculto permite ao navegador associar a senha salva. Depois do login há navegação completa, que o Chrome/Edge/Firefox reconhecem como envio |
| Senha nunca guardada pelo app | Guardados no `localStorage` apenas `email`, `name` e `lastUsedAt` (`ir-controle-contas-v1`). Teste em navegador: a senha não aparece em `localStorage`, `sessionStorage` nem cookies |
| Mostrar/ocultar senha | Componente existente `PasswordInput`, ao qual foi acrescentada a propriedade `name` |
| Recuperação de senha | Inalterada (`resetPasswordForEmail`) |
| Usuário e senha sempre disponíveis | Sim |

### 1.2 Encerramento por inatividade (15 min, compartilhado entre abas)

Arquivos: `lib/session/idlePolicy.ts` (regras puras), `components/session/IdleSessionGuard.tsx` e
`lib/session/sessionTermination.ts`.

- **Atividade humana:** só tecla, clique/toque, roda do mouse e movimento do ponteiro. Consultas, Realtime, push,
  renovação de token e sincronizações nunca registram atividade. No teste, consultas automáticas a cada 30 s não
  impediram o encerramento.
- **Compartilhado:** o instante da última atividade fica numa chave do `localStorage`, por usuário: registro de outro
  usuário é ignorado. A gravação acontece no máximo a cada 15 s por aba, com gravação final ao fim da rajada e ao
  sair da página. As outras abas sabem pelo evento `storage`; "continuar" e "encerrar" vão por `BroadcastChannel`.
- **Decisão sempre pelo relógio**, não pela contagem do temporizador:
  - computador suspenso: verifica na volta (`visibilitychange`/`focus`/`pageshow`/`online`) e encerra na hora;
  - app do celular em segundo plano: idem, ao voltar.
- **Aviso discreto** no último minuto, nas abas abertas, com "Continuar conectado". Clicar em uma aba remove o aviso
  em todas.
- **Ao atingir o limite**, nesta ordem:
  1. marca "encerrando" (o `AuthGate` não interfere);
  2. avisa as outras abas;
  3. `removeAllChannels()`: o cliente Supabase do navegador é único por aba, então todas as assinaturas Realtime
     fecham;
  4. `signOut({ scope: "local" })`;
  5. avisa "encerrado";
  6. **navegação completa** para `/login?erro=inatividade&next=<rota atual>`.

  Descartar o JavaScript da aba garante que nenhuma resposta assíncrona antiga, temporizador ou requisição pendente
  reative consultas ou assinaturas. As abas que recebem o aviso fecham o Realtime e esperam o "encerrado", com limite
  de 5 s (depois disso, encerram por conta própria).
- **Onde vale:** painel e Agenda (via `AuthGate`) e a visualização web da Pauta TV com sessão de equipe. A TV pareada
  (cookie de dispositivo) não tem sessão de equipe, portanto não é afetada e não depende de interação. Assim nenhuma
  sessão administrativa comum fica viva indefinidamente.
- **Custo:**
  - 1 temporizador por aba, recalculado só nas mudanças de fase;
  - contador de segundos só durante o aviso;
  - **nenhuma requisição ao servidor**;
  - medido: 60 s de mouse em movimento geraram 4 gravações no `localStorage`.

### 1.3 Validade no servidor (distinção pedida)

| Mecanismo | Efeito real |
|---|---|
| `signOut({ scope: "local" })` (inatividade e "Sair") | Revoga no Supabase Auth os refresh tokens **desta sessão** e apaga os cookies. Outras sessões do mesmo usuário (celular, outro computador) continuam |
| Access token JWT já emitido | **Não é revogável.** Vale até expirar (configuração do projeto, padrão 1 h). O PostgREST o aceita até lá |
| Middleware (`getUser()`) | Recusa a sessão encerrada já na próxima navegação, porque o Auth exige a sessão existente |
| Encerramento geral (seção 5) | Apaga as sessões da equipe no servidor. As abas antigas perdem a renovação e o Realtime fecha quando o JWT expira |

- **Correção importante:** "Sair" usava `signOut()` sem opções, e o padrão do SDK é **global**, que desconectava o
  usuário em **todos os aparelhos**. Agora usa o escopo local, sincronizado entre as abas do navegador.
- Não há proteção apenas visual sendo apresentada como revogação.

### 1.4 Continuar de onde parou

- `lib/session/safeNext.ts`: o retorno é só caminho interno começando por `/sistema`, `/agenda` ou `/tv/pauta`, com a
  consulta da URL (filtros, página e pesquisa que estejam na URL).
- São recusados domínio, `//`, barra invertida, caracteres de controle, `..` que saia do painel e textos com mais de
  512 caracteres.
- Middleware, `AuthGate` e login usam a mesma regra. Na chegada, o middleware valida de novo sessão, conta e
  permissão do módulo.
- Nada é reenviado: o retorno é só o endereço. Formulários, operações financeiras e publicações nunca são repetidos.
- "Sair" manual recomeça no painel (login sem `next`).
- Depois do login, a navegação completa garante que a aba começa limpa, sem estado de outro usuário em memória.
- **Rascunhos:** não existe mecanismo de rascunho reaproveitável no IR Controle (verificado: só o `sessionStorage`
  de retorno da lista de matérias, que continua valendo). Não foi criado armazenamento novo de conteúdo; a proteção
  é o aviso de 1 minuto. Proposta na seção 7.

### 1.5 Pauta TV

| Regra | Situação |
|---|---|
| Desabilitada por padrão | Já era |
| Ativação manual por owner/admin | Já era |
| Desativação manual | Já era |
| Sem cron | Já era |
| Atualizar a página não renova o prazo | Já era: só a função grava o prazo, e só por ação manual |
| Desligada ou expirada interrompe consultas e assinaturas | Já era: resposta `inactive` e temporizador local de expiração |
| **Máximo de 24 h a partir da ativação** | **Novo:** migration local `20261211100000_tv_pauta_activation_24h.sql` (`now() + 24 h`; antes era até a meia-noite seguinte). Rollback exato em `supabase/rollback/`. Os textos do modal e da tela "desligada" foram atualizados |
| Exibição não encerrada por falta de interação | TV pareada: sim. Visualização web com sessão de equipe: segue a inatividade |

- **Estado em produção (leitura, 06/12 17:05 UTC):**
  - `active_until = null`, nunca ativada desde 01/12, ou seja, **desligada**;
  - 1 TV pareada, último contato em 11/11;
  - nada a desativar.
- **Atenção de consumo:** com 24 h, uma ativação feita de manhã fica ligada mais tempo do que antes (de 08:00, antes
  eram 16 h até a meia-noite; agora são 24 h). Na TV visível, isso significa 240 consultas por hora.

### 1.6 Notificações

- Web Push, push nativo, som e vibração, preferências, cadastros de dispositivos, convites e lembretes da Agenda:
  **nenhum arquivo alterado**.
- O encerramento não remove o cadastro do dispositivo (teste estático garante que não há `unsubscribe`, preferências
  ou dispositivos no encerramento). O único `unsubscribe()` continua no "Recadastrar" explícito.
- Notificação clicada sem sessão: o SW abre a rota e o middleware redireciona ao login com retorno. Não há acesso a
  página protegida.
- O conteúdo do aviso (título e texto do push) é o mesmo de antes. Esta etapa não muda o que aparece na tela
  bloqueada.

## 2. Arquivos

| Arquivo | Tipo |
|---|---|
| `apps/sistema/src/app/login/page.tsx` | alterado |
| `apps/sistema/src/app/globals.css` | alterado (estilos do login e do aviso) |
| `apps/sistema/src/components/PasswordInput.tsx` | alterado (`name`) |
| `apps/sistema/src/components/admin/AuthGate.tsx` | alterado (guarda, `next`) |
| `apps/sistema/src/components/admin/AccountMenu.tsx`, `AdminShell.tsx` | alterados ("Sair") |
| `apps/sistema/src/lib/auth/AuthProvider.tsx` | alterado (escopo local, abas) |
| `apps/sistema/src/middleware.ts` | alterado (`next` seguro) |
| `apps/sistema/src/features/pauta-tv/PautaTvBoard.tsx`, `PautaTvControl.tsx`, `tvModel.ts` | alterados |
| `apps/sistema/src/lib/session/idlePolicy.ts`, `safeNext.ts`, `sessionTermination.ts` | novos |
| `apps/sistema/src/lib/auth/rememberedAccounts.ts` | novo |
| `apps/sistema/src/components/session/IdleSessionGuard.tsx` | novo |
| `apps/sistema/test/login-sessoes.test.ts` | novo |
| `supabase/migrations/20261211100000_tv_pauta_activation_24h.sql` + rollback | novos (não aplicados) |
| `tests/release/encerramento-geral-sessoes-ir-controle.sql` | novo (não executado) |
| `docs/LOGIN-SESSOES-CONSUMO-20261206.md`, `docs/STATUS-E-HANDOFF.md` (80), `docs/PENDENCIAS-UNICAS.md` | documentação |

## 3. Infraestrutura reaproveitada

- Supabase Auth: sessão em cookies via `@supabase/ssr`, `signInWithPassword`, `resetPasswordForEmail` e `signOut` com
  escopo.
- Middleware com `getUser()` e as permissões por módulo existentes.
- `AuthGate`, `AuthProvider`, `PasswordInput`, `getInitials`, `staffNameLabel`.
- `BroadcastChannel` (já usado pelo sininho); os Web Locks do sininho continuam como estavam.
- Pauta TV: tabela, funções, modal e expiração local existentes.
- Nenhuma dependência nova, serviço pago ou instância adicional.

## 4. Testes (resultados reais)

**Automatizados (sem rede):**
- `test/login-sessoes.test.ts`: **9/9**. Cobrem:
  - regras de 15 min, aviso e suspensão;
  - 5 abas simuladas;
  - isolamento por usuário;
  - retorno seguro (incluindo tentativas de redirecionamento externo);
  - contas lembradas (sem senha, máximo 5, esquecer);
  - contrato de "Sair"/inatividade (escopo local, ordem dos passos, Realtime fechado);
  - guarda sem servidor e sem polling;
  - migration da TV, com o rollback idêntico à função publicada.
- Suítes existentes que leem os arquivos alterados, mais a nova: **96/96**.
- `tsc --noEmit` do `apps/sistema`: 0 erros.
- Na primeira execução, `perfil-password-toggle` falhou por causa da ordem das propriedades do `PasswordInput`.
  Corrigi a ordem na tela, sem alterar o teste.

**Navegador real** (Chromium headless, Playwright). O componente real foi empacotado com o cliente Supabase simulado;
não houve servidor Next nem Supabase.

| Teste | Resultado |
|---|---|
| Inatividade | **15/15** |
| Tela de login, desktop 1280×800 e celular 390×844 | **17/17** |

O teste de inatividade cobriu:
- 1 aba, com aviso no 14º minuto e encerramento aos 15 com retorno à rota e à pesquisa;
- consultas automáticas que não contam como atividade;
- 5 abas sem interação: todas encerradas, 1 `signOut` local e Realtime fechado nas 5;
- 5 abas com atividade só na aba 3: todas mantidas por 40 min e encerradas 15 min depois da última atividade;
- aviso nas 5 abas e "Continuar" removendo de todas;
- suspensão de 20 min: encerramento imediato ao voltar;
- "Sair" em uma aba encerrando as 3;
- custo de gravação.

Os testes também encontraram e corrigiram 2 defeitos reais:
- esquecer uma conta pela lista não deixava pronta a conta restante;
- rolagem horizontal no celular com e-mail longo.

O relógio do Playwright é do contexto inteiro, compartilhado entre as abas; o primeiro roteiro ajustava o relógio por
aba e foi corrigido.

**Não testado (exige autorização ou aparelho):**
- login e logout reais contra o Supabase (sem credenciais; nenhuma escrita em produção);
- janela de "salvar senha" do Chrome/Edge/Firefox (não aparece no modo headless);
- Android, iPhone e PWA instalado;
- migration da TV em banco descartável (validação estática, com o rollback conferido idêntico ao original);
- encerramento geral.

## 5. Encerramento geral das sessões antigas (preparado, não executado)

Roteiro: `tests/release/encerramento-geral-sessoes-ir-controle.sql`.

1. Publicar a versão nova (com inatividade).
2. Avisar a equipe, com antecedência, para salvar o que estiver aberto.
3. **Etapa 0 e 1, leitura:** quantas sessões e quem; assinaturas Realtime; inscrições e aparelhos de push (para
   comparar depois).
4. **Etapa 2, com autorização:** `delete from auth.sessions` somente de contas da equipe (`staff_memberships` e papel
   owner/admin/operator). Os refresh tokens caem junto, em cascata. A transação confere o número esperado.
5. **Etapa 3, verificação**, na hora e após ~65 min:
   - sessões da equipe = 0;
   - assinaturas Realtime → 0 em até ~1 h (validade do JWT);
   - push igual a antes;
   - retrato do WAL (apêndice A da medição B) parando de crescer.

O que não é afetado:
- contas, senhas, permissões, cadastros, dispositivos e preferências;
- signatários e clientes com OTP (não são equipe);
- a TV pareada;
- o portal;
- o Altnix Informativo, que é outro projeto Supabase.

**Reversão:** não há o que restaurar. Ninguém perde dados; cada pessoa só entra de novo. Recriar sessões
reativaria as abas antigas.

## 6. Avaliações (sem implementação, por limitação ou decisão)

### 6.1 Biometria (Android digital/rosto, iPhone Face ID/Touch ID, Windows Hello)

- **Arquitetura real:**
  - o IR Controle no celular é **PWA** (manifest `/sistema`, standalone), aberto no navegador ou instalado;
  - **não existe app nativo do IR Controle**: o app Capacitor `apps/mobile` (`com.jornalir`) é o do portal de
    leitores e aponta para `jornalir.vercel.app`;
  - não há app iOS.
- **Caminho seguro e compatível:** passkeys WebAuthn com o autenticador da plataforma (digital ou rosto no Android,
  Face ID ou Touch ID no iPhone, Windows Hello no PC). Com elas, a biometria fica no aparelho, nunca sai dele, e cria
  uma **sessão real** depois do encerramento.
- **Limitação:** no SDK em uso (`@supabase/supabase-js` 2.116), `signInWithPasskey`/`registerPasskey` existem, mas
  estão marcados como **experimentais** (`auth.experimental.passkey`). Também dependem da ativação de passkeys no
  projeto Supabase, que é uma configuração externa.
- **Recomendação:** não introduzir agora. Quando estabilizar, ou num piloto só do proprietário: botão "Entrar com
  biometria" (detecção por `PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()`), ativação após o
  login com senha, desativação no perfil e senha sempre como alternativa.
- Cancelamento, troca de aparelho e mudança de biometria são tratados pelo próprio WebAuthn: a passkey é por aparelho
  ou sincronizada pelo sistema.
- Nada de "desbloqueio visual" de tela com sessão inválida.

### 6.2 Turnstile

- O Turnstile do Supabase Auth é **global ao projeto**: exige `captchaToken` em `signInWithPassword`, `signInWithOtp`,
  `resetPasswordForEmail` e `signUp`.
- Neste projeto ele afetaria, além do login:
  - assinatura comercial (OTP);
  - assinatura interna de contratos (OTP);
  - complementar cadastro (OTP por e-mail ou SMS);
  - convites e redefinições em Usuários;
  - reautenticação em Meu perfil;
  - assinante da empresa (`signInWithPassword` no servidor).

  Os fluxos de servidor não têm como gerar o token. **Ativar quebraria esses fluxos.**
- Um Turnstile só na tela do app, validado no nosso servidor, **não protege**: o endpoint do Supabase Auth continua
  acessível diretamente com a chave pública. Seria proteção visual.
- **Recomendação:** manter os limites de taxa nativos do Supabase Auth (por IP, no painel), que já existem. Reavaliar
  o Turnstile só se o login passar a ser feito por rota própria do servidor, ou se cada fluxo de OTP for adaptado.

### 6.3 Inatividade também no servidor

- O Supabase Auth tem limite de duração e inatividade de sessão próprios, mas são configurações do projeto inteiro,
  ligadas ao plano.
- Reduzir a validade do JWT (por exemplo, para 15–30 min) encurtaria a janela do token já emitido, porém aumenta as
  renovações e vale para todas as aplicações do projeto.
- Nada foi alterado. Decisão do proprietário.

## 7. Limitações e pendências de homologação

**Limitações:**
- Abrir ou recarregar o painel depois de mais de 15 min sem interação encerra na carga. É proposital: é a regra da
  suspensão, e o login devolve à mesma tela.
- Abas **todas ocultas**: o navegador pode atrasar o temporizador em até ~1 min. Ao voltar, a verificação é imediata.
- A guarda é do navegador. A garantia no servidor é a revogação do refresh token no encerramento mais a validade do
  JWT (seção 1.3).
- Filtros que não estão na URL (estado interno de algumas telas) não são restaurados; os que estão na URL, sim.
- Rascunhos: sem mecanismo existente.
  - **Proposta:** rascunho só de texto editorial, em `sessionStorage` (mesma aba), com chave por usuário e rota,
    apagado ao salvar ou restaurar.
  - **Nunca:** financeiro, documentos ou dados pessoais.

**Homologação física:**
- Login no Chrome, Edge e Firefox: salvar e preencher a senha, trocar e esquecer conta.
- Inatividade real com 5 abas, suspensão do notebook e celular em segundo plano.
- Recebimento de push com a sessão encerrada e clique levando ao login.
- Pauta TV desligada, ligada e expirada, depois da migration.

## 8. Otimização Supabase/Vercel (seção 10 do pedido)

### 8.1 Assinaturas `postgres_changes` restantes (código atual)

| Tela | Tabelas | Coberta pela branch de Broadcast? |
|---|---|---|
| Sininho (`AdminNotificationBell`) | `admin_notifications` (INSERT/UPDATE), `site_interest_requests` | **Sim** |
| Convites (no sininho) | `agenda_event_invitees` (hoje por consulta) | **Sim** |
| `SiteRequestNotificationBell` | `site_interest_requests` | Componente não usado em nenhuma tela; pode ser retirado |
| Agenda (`AgendaWorkspace`) | 8 tabelas: `agenda_events`, `agenda_event_assignees`, `weekly_pauta_items`, `pauta_week_overrides`, `event_coverages`, `event_coverage_members`, `event_coverage_member_transfers`, `event_coverage_transfers` | **Não** |
| Pauta TV com sessão | 7 das mesmas tabelas | **Não** (a TV pareada usa consulta de 15 s, sem Realtime) |

- **Branch `feat/campainha-eventos-20261204`** (revisada, sem alteração). Ela já tem:
  - Broadcast privado por usuário (`staff-bell`, `staff-user:<id>`) com avisos sem conteúdo;
  - deduplicação e recontagem;
  - líder único por usuário;
  - desligamento emergencial sem deploy (`bell_signal_control`), com volta a D1/D2;
  - piloto por `localStorage` com `NEXT_PUBLIC_BELL_SIGNAL_MODE=pilot`;
  - rollback e testes em banco descartável (36/36).
- **Falta:** Agenda e TV com sessão. Proposta: o mesmo modelo, com um tópico `staff-agenda`, gatilhos nas 8 tabelas
  emitindo só "mudou: tabela/semana" e o cliente recarregando a semana, com coalescência de 1 s. Isso não transfere
  custo para a Vercel: a recarga usa as mesmas consultas de hoje, só quando há mudança.
- **Conflito de versão encontrado:** `20261210100000` é usado por **duas** migrations diferentes:
  - `bell_private_signals` (campainha);
  - `social_scheduling_instagram_advance` (agendamento).

  Uma delas precisa ser renumerada antes de publicar. Sugestão: a da campainha, que é a que publica depois.

### 8.2 Efeito desta branch sobre o WAL

- A medição B mostrou que **uma aba aberta** (assinatura `postgres_changes`) mantém a leitura do WAL ~2 vezes por
  segundo.
- Com a inatividade, **toda aba esquecida, inclusive visível, fecha o Realtime em no máximo 15 min**. O encerramento
  geral elimina as abas com o código antigo.
- **Estimativa (a confirmar com 2 retratos depois da publicação):** a leitura do WAL passa a existir só enquanto
  alguém usa o painel. Por exemplo, ~10 h por dia útil contra 24 h hoje: cerca de −58% em dia útil e ~0 à noite e nos
  fins de semana.
- A confirmação depende de o Realtime parar de consultar sem assinantes. Isso é esperado, mas ainda não foi medido; a
  verificação do ChatGPT (0 conexões) é o momento de confirmar.

### 8.3 WAL gerado: 11,5 GB por dia (investigado, somente leitura)

- `archive_timeout = 120 s` com `archive_mode = on` e segmento de 16 MB: **720 arquivos por dia** (`pg_stat_archiver`,
  0 falhas) × 16 MB = **11.520 MB por dia**. Isso coincide com os 11.536 MB medidos.
- Ou seja, é o **arquivamento contínuo do Supabase** (backup e recuperação no tempo), que troca de segmento a cada
  2 min. Não é escrita da aplicação.
- Pelo `pg_stat_statements`, a escrita real de WAL foi de 377 MB em 34 dias (~11 MB por dia). O maior escritor é o
  log do cron: inserts e updates em `cron.job_run_details` somam ~204 MB em 34 dias.
- **Recomendação:** nenhuma ação. É configuração da plataforma e não reflete consumo da aplicação.

### 8.4 D5: retenção do log do cron (revisão, sem exclusão)

- `cron.job_run_details`: **265.233 linhas, 47,7 MB**, desde 26/09; **16 falhas** no total.
- Nas últimas 24 h: 4 jobs por minuto com 1.440 execuções cada, mais 2 diários, todos sem falha (5.762, igual à
  verificação do ChatGPT).
- `social-publications-worker` está inativo.
- `net._http_response` guarda só ~6 h (1 resposta, HTTP 200).
- **Proposta, para autorização futura:** job diário em SQL que apague só `status = 'succeeded'` com mais de 14 dias e
  **preserve todas as falhas** (e o que não for `succeeded`) por 365 dias.
  - Regime estável: ≈ 80 mil linhas (~15 MB).
  - Reduz a maior fonte real de WAL da aplicação.
  - Sem unificar crons.

## 9. Consumo nesta etapa

| Recurso | Uso |
|---|---|
| Produção (Supabase) | 3 consultas somente leitura: estado da Pauta TV; maiores escritores de WAL, log do cron e `net`; arquivamento do WAL. Nenhuma escrita |
| Vercel | Nada |
| Computador | Testes locais em segundos (Chromium headless e `tsx`); nenhum build Next; nenhum servidor de desenvolvimento |
| Worktree nova | Arquivos sem `node_modules` (junções para a instalação compartilhada). C: estava com 23 GB livres antes |

**Impacto previsto em uso:**
- inatividade: 0 requisições;
- login: +1 consulta leve (nome do perfil) só quando "Lembrar" está marcado;
- "Sair" local: igual;
- WAL: seção 8.2;
- TV: até 24 h por ativação (seção 1.5).

## 10. Publicação (quando autorizada)

1. **Autorização da migration da TV** `20261211100000`, aplicada antes do deploy (o modal passa a dizer 24 h). Ela é
   independente do login: se não for autorizada, publicar sem os textos da TV.
2. **Deploy do IR Controle**: esta branch junto com a sequência da consolidação (publicação A), pelo procedimento já
   usado (contêiner, projeto oficial `jornalir-sistema`).
3. Aviso à equipe, depois o **encerramento geral** (seção 5), com verificação em ~65 min.
4. Retrato do WAL de madrugada (2 leituras, 1 h de intervalo) para confirmar a seção 8.2.
5. Homologação física (seção 7).

**Rollback:**
- Vercel: `promote` do deployment anterior (instantâneo).
- TV: `supabase/rollback/20261211100000_tv_pauta_activation_24h.rollback.sql`.
- Login e inatividade são só código do navegador, sem banco. As chaves `ir-controle-contas-v1` e
  `ir-controle-atividade-v1` são ignoradas pela versão anterior.

## 11. Autorizações necessárias para avançar

1. Commit desta branch (local).
2. Aplicar a migration da TV `20261211100000` (produção).
3. Publicar o IR Controle com este módulo.
4. Executar o encerramento geral, depois do aviso à equipe.
5. Homologação física em Chrome, Edge, Firefox, Android e iPhone.
6. Decisões:
   - passkeys/biometria (piloto quando o SDK estabilizar);
   - Turnstile (manter só os limites nativos);
   - validade do JWT;
   - D5 (retenção 14 dias para sucesso e 365 dias para falhas);
   - renumerar a migration da campainha;
   - Broadcast para Agenda e TV.
