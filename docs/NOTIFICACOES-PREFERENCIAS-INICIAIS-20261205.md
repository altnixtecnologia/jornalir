# Notificações push do IR Controle — preferências com consentimento explícito e teste do dispositivo (05/12/2026)

Branch local `feat/preferencias-notificacao-inicial-20261205` (base `f88e4a93`, linha publicada). **Não publicado.**
Sem migration, sem mudança na rota de envio de rotina, sem cron/serviço novo, sem consulta periódica.

## Diagnóstico (medido em 05/12, leitura única)

- 5 funcionários ativos; 1 com aparelho registrado (o proprietário); **0 linhas** em `notification_preferences`;
  0 entregas da equipe em 30 dias.
- Sem linha de preferência, nada é enviado: `/api/cron/push` descarta o aparelho (`if (!pref || !optedIn(...)) continue`)
  e `push_work_pending` (migration 20261209100000) nem acorda o envio. **Mantido** (consentimento explícito aprovado).

Causas na interface publicada:

1. **Dois passos independentes:** ativar o dispositivo grava só `notification_devices`; as preferências exigem outro
   clique. Nada avisava que o primeiro passo sozinho não basta.
2. **Texto desatualizado:** "o envio de push ... ainda serão ativados em uma etapa posterior" e "O envio das
   notificações depende da ativação do serviço push".
3. **Sem linha = tela idêntica a "tudo desligado".**
4. **Teste silencioso:** "Enviar teste" enfileirava um evento `ordinary` para o cron; sem "Avisos administrativos"
   salvo, nunca chegava e a tela dizia "Teste agendado". Além disso iria a todos os aparelhos da pessoa.

## Preferências (decisão de 05/12: consentimento explícito)

- Ausência de linha **não** autoriza envio. Ativar o dispositivo **não grava** preferências.
- Sem linha, a tela mostra a **sugestão** marcada (ainda não gravada) e um aviso "nenhuma notificação push é enviada
  até confirmar"; a pessoa confere, altera e clica **"Confirmar preferências"**:
  - Convites e lembretes da Agenda: **ligado** (categoria existente `agenda_enabled` — convites e lembretes são a mesma
    categoria; separá-los exigiria coluna nova, não criada);
  - Avisos importantes (`urgent_enabled`): **ligado**;
  - Avisos administrativos comuns (`ordinary_enabled`): **desligado**;
  - Som e vibração: **ligados** (quando suportado; o envio atual não consulta esses campos — som/vibração vêm do
    navegador/sistema e da regra de lembrete silencioso da Agenda).
- A primeira confirmação usa `insert ... on conflict do nothing` sob o RLS existente: se outra aba/aparelho já tiver
  cadastrado, **nada é sobrescrito** — a tela avisa e recarrega. Edições posteriores continuam como antes.
- O sininho do sistema aparece sempre, independentemente das preferências e da permissão do navegador (inalterado).
- As duas seções da página trocam estado por evento de janela (`ir:notification-preferences-changed`); nenhuma
  consulta nova além da leitura única que a página já fazia.

## Teste do dispositivo (pedido explícito)

`sendMyPushTestAction(endpoint)` em `apps/sistema/src/features/notificacoes/actions.ts`, regras em
`apps/sistema/src/lib/notifications/pushTestPolicy.ts`:

- **Destinatário autenticado:** sessão (`auth.getUser`) e perfil ativo conferidos no servidor.
- **Só o dispositivo solicitado:** o navegador envia o endpoint da própria inscrição; o servidor só aceita se houver
  `notification_devices` **do próprio usuário**, `app_kind='sistema'`, ativo, com esse endpoint. Envio direto por
  `sendWebPush` (mesmo emissor/VAPID da rota; lista de provedores confiáveis conferida).
- **Independe das categorias:** não lê nem altera `notification_preferences`; não passa por `notification_events`,
  então o cron não o reenvia a outros aparelhos.
- **Identificação:** título "TESTE — Jornal IR | Sistema", texto "Notificação de teste solicitada por você neste
  dispositivo. Nenhuma preferência foi alterada.", etiqueta fixa `push-test` (um teste novo substitui o anterior).
- **Limite e ausência de duplicidade:** 1 teste por usuário por janela de 2 min, garantido pela chave primária da
  tabela já existente `native_push_rate_limits` (hash `web-push-test:<id>`, `on conflict do nothing`), antes do envio;
  cliques repetidos, duas abas ou reenvio do formulário não geram segundo envio.
- **Resultado coerente:** "aceito pelo serviço de push do navegador" (HTTP 201/202) — nunca afirma recebimento físico;
  inscrição expirada (404/410) desativa o dispositivo, como a rota já faz, e pede nova ativação; recusa mostra o HTTP;
  limite mostra os segundos restantes.
- Sem cron, serviço ou consulta periódica novos. Sem migration (tabela e grants de `service_role` já existem).

## Arquivos

- `apps/sistema/src/lib/notifications/notificationPreferenceDefaults.ts` (novo)
- `apps/sistema/src/lib/notifications/pushTestPolicy.ts` (novo)
- `apps/sistema/src/features/notificacoes/NotificationPreferences.tsx`
- `apps/sistema/src/features/notificacoes/PushDeviceRegistration.tsx`
- `apps/sistema/src/features/notificacoes/actions.ts`
- `apps/sistema/test/notification-preferences-initial.test.ts` (9 testes)

## Verificação

- `notification-preferences-initial` + `push-worker-condition-p0`: 15/15; `tsc --noEmit` do app limpo.
- Não testado em navegador real nem contra o banco (exige sessão/serviço de produção). Validar na publicação:
  confirmar sugestão sem linha → linha criada; com linha → inalterada; teste → só no aparelho que pediu; segundo
  clique em < 2 min → mensagem de limite.

## Teste real da P0 (já autorizado, um único evento)

Continua aguardando o proprietário salvar as preferências **no sistema publicado** (que ainda não tem esta branch):
em `/sistema/preferencias-notificacoes`, marcar **"Avisos administrativos"** (o roteiro `p0-04` usa `ordinary`) e
salvar, com a permissão de notificações concedida no aparelho registrado.

## Publicação

Só com autorização específica. Rollback: `vercel promote` do deployment anterior. Nada a desfazer no banco: as linhas
criadas são preferências confirmadas pelo próprio usuário; as linhas de limite do teste são do mesmo tipo das já
existentes em `native_push_rate_limits`.
