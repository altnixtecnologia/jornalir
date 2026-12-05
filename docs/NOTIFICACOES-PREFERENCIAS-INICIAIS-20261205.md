# Notificações push do IR Controle — por que ninguém tinha preferências e configuração inicial (05/12/2026)

Branch local `feat/preferencias-notificacao-inicial-20261205` (base `f88e4a93`, linha publicada). **Não publicado.**
Sem migration, sem mudança no servidor/rota de envio, sem consulta periódica.

## Diagnóstico (medido em 05/12, leitura única)

- 5 funcionários ativos; 1 com aparelho registrado (o proprietário); **0 linhas** em `notification_preferences`;
  0 entregas da equipe em 30 dias.
- Sem linha de preferência, nada é enviado: a rota `/api/cron/push` descarta o aparelho
  (`if (!pref || !optedIn(...)) continue`) e a condição `push_work_pending` (migration 20261209100000) nem acorda o
  envio. Isso **não** muda nesta proposta.

Causas na interface (código publicado):

1. **Dois passos independentes:** "Ativar notificações neste dispositivo" grava só `notification_devices`; as
   preferências exigem outro clique em "Salvar preferências". Nada avisava que o primeiro passo sozinho não basta.
2. **Texto desatualizado desencorajava salvar:** "o envio de push e os alarmes nativos ainda serão ativados em uma
   etapa posterior" e, após ativar, "O envio das notificações depende da ativação do serviço push". O envio está
   ativo desde a P0.
3. **Sem linha = tela idêntica a "tudo desligado":** todas as caixas desmarcadas; não dava para saber que nada foi
   salvo.
4. **Teste do dispositivo silencioso:** "Enviar teste" usa o tipo `ordinary` (Avisos administrativos). Com essa opção
   desligada ou sem linha, o teste nunca chega e a tela dizia "Teste agendado".

## Proposta implementada (local)

- **Configuração inicial simples**, gravada só quando a pessoa **ativa o push neste dispositivo** e ainda não tem
  preferências: **somente Avisos da Agenda** (hoje o único tipo enviado pelo sistema à equipe: lembretes e convites
  dirigidos à própria pessoa), som e vibração permitidos. Administrativos e importantes ficam **desligados** até a
  pessoa marcar.
  - `insert ... on conflict do nothing` (`upsert` com `ignoreDuplicates`) sob o RLS existente
    (`profile_id = auth.uid()`): **preferências já salvas nunca são alteradas**.
  - A permissão do navegador continua sendo pedida só no clique de ativar; recusada, nada é gravado.
- **Aviso claro na tela** quando não há preferência salva ("nenhuma notificação push é enviada a você até salvar"),
  quando nenhum tipo está marcado e, na seção do dispositivo, quando o teste depende de "Avisos administrativos".
  Sem linha, a tela mostra a sugestão (só Agenda) marcada, ainda não gravada.
- **Sininho independente:** o texto passa a dizer que os avisos do sininho aparecem sempre, independentemente das
  preferências e da permissão do navegador (comportamento já existente, inalterado).
- As duas seções da mesma página trocam o estado por um evento de janela (`ir:notification-preferences-changed`);
  nenhuma consulta nova além da leitura única que a página já fazia.

Não feito (decisão do proprietário): tratar ausência de linha como "ligado" no servidor. Recomendação: **não** — manter
o consentimento explícito; a configuração inicial na ativação resolve os novos registros. Aparelhos já registrados
sem preferência (hoje só o do proprietário) continuam sem push até a pessoa salvar; a tela agora avisa isso.

Observação: `sound_enabled`/`vibration_enabled` são gravados mas o envio não os consulta (o som/vibração vêm do
navegador/sistema e da regra de lembrete silencioso da Agenda). Mantido como estava.

## Arquivos

- `apps/sistema/src/lib/notifications/notificationPreferenceDefaults.ts` (novo: configuração inicial, avisos)
- `apps/sistema/src/features/notificacoes/NotificationPreferences.tsx`
- `apps/sistema/src/features/notificacoes/PushDeviceRegistration.tsx`
- `apps/sistema/test/notification-preferences-initial.test.ts` (6 testes)

## Verificação

- `notification-preferences-initial` + `push-worker-condition-p0`: 12/12; `tsc --noEmit` do app limpo.
- Não testado em navegador real (exige sessão de produção). Validar no piloto/publicação: ativar em um aparelho sem
  preferência → linha criada só com Agenda; com preferência salva → inalterada.

## Teste real da P0 (já autorizado, um único evento)

Continua aguardando o proprietário. O roteiro `tests/push/p0-04-teste-real-proprietario.sql` usa o tipo `ordinary`, então
o proprietário deve **marcar "Avisos administrativos"** (além do que desejar) e **salvar** em
`/sistema/preferencias-notificacoes`, com a permissão de notificações do navegador concedida no aparelho registrado.
Isso funciona com o código já publicado; não depende desta branch.

## Publicação

Só com autorização específica. Rollback: `vercel promote` do deployment anterior; nada a desfazer no banco (as linhas
criadas são preferências legítimas do próprio usuário, editáveis na tela).
