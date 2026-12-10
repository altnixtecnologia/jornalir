# Agendamento de Facebook e Instagram — 05/12/2026

Branch local **`feat/agendamento-redes-20261205`**, a partir de `integracao/consolidacao-20261206`.
- Não houve push, deploy, migration em produção nem publicação real nas redes.
- A homologação do Facebook foi preservada: nenhuma chave, job ou função do Facebook foi alterada.

## 1. O que já existia (reaproveitado)

**Facebook:**
- "Agora", "Ao publicar" e "Em data e horário";
- editar o programado (pedir de novo atualiza o mesmo pedido), cancelar, tentar de novo e situação incerta;
- job de minuto que só chama a Vercel com item vencido.

Produção em 05/12:
- `facebook_enabled = false`, `facebook_homologation_enabled = true`, job `social-publications-worker` **inativo**;
- em homologação o banco só aceita "Agora". Programar exige a ativação de produção, que é decisão do proprietário.

**Instagram:**
- apenas "Agora";
- etapas duráveis e acionamento por evento (gatilho → pg_net);
- vigia de pg_cron criado sob demanda e removido quando não há pedido ativo.

## 2. O que esta branch acrescenta

| Recurso | Facebook | Instagram |
|---|---|---|
| Publicar imediatamente | já existia | já existia |
| Programar data e horário por rede | já existia (bloqueado em homologação) | **novo** |
| Legenda e fotos preparadas antes | texto já existia | **novo**: legenda e seleção de fotos gravadas no pedido; a edição reabre com elas |
| Editar o programado | já existia | **novo** (mesmo pedido, nunca um segundo) |
| Antecipar ("Compartilhar/Publicar agora") | **novo** botão | **novo** |
| Cancelar o programado | já existia | **novo**, com a permissão do Instagram (antes exigia a do Facebook) |
| Estado e falhas | histórico, selo na listagem, erro sanitizado | idem, mais "Programada para …" |

**Banco:** migration `supabase/migrations/20261210100000_social_scheduling_instagram_advance.sql` (local, **não aplicada**):
- `request_instagram_publication` ganha `p_mode` e `p_scheduled_for` opcionais no fim. A chamada da versão publicada
  (5 argumentos) continua válida, e a assinatura antiga é removida na mesma transação (sem ambiguidade no PostgREST).
- `advance_social_publication(p_id)`: antecipa para "agora", com a permissão da rede; exige a matéria no ar.
- `cancel_social_publication`: passa a conferir a permissão da rede do pedido.
- Instagram: reserva, acionador e vigia só tratam pedidos **vencidos**.

**Regras:**
- o horário vai de 2 min a 60 dias à frente e nunca fica antes da publicação programada da matéria;
- se a hora chegar com a matéria fora do ar, o compartilhamento espera;
- editar, antecipar e cancelar só valem antes de o processamento começar (a etapa iniciada é conferida no banco).

## 3. Meta: validade de arquivos e identificadores temporários

- Os contêineres de mídia da Meta valem cerca de 24 h, e os quadros ficam no R2 temporário (`social-temp/`, ciclo de
  vida recomendado de 2 dias). Por isso **nada disso é criado ao programar**: tudo é gerado na hora da publicação
  (cerca de 3 s para 20 quadros), como no "Agora".
- O que fica pronto antes é a legenda, a seleção de fotos (ids) e a prévia, que usa as fotos originais.
- A cota de publicações (100 por 24 h medida em 03/12) continua sendo lida antes de gerar as imagens.

## 4. Consumo e duplicidade

- **Programar não chama a Vercel.** O gatilho existente só aciona quando há item vencido; o vigia (SQL por minuto)
  existe só enquanto houver pedido do Instagram ativo e dispara o programado no máximo 1 min depois do horário.
- **A tela não acompanha pedido programado para depois** (nenhuma leitura periódica). Ela só acompanha o que deve
  terminar em instantes: no máximo ~5 min, a cada 3 s.
- **Picos:** a reserva continua limitada a 2 pedidos por rodada (`SKIP LOCKED`). Vários programados no mesmo minuto
  são processados em sequência.
- **Duplicidade:**
  - um pedido ativo por matéria e rede (índice);
  - chave de requisição (duplo clique);
  - trava consultiva;
  - `publishAttemptedAt`: interrupção depois de pedir à Meta vira "situação incerta", nunca reenvio.

## 5. Testes (locais)

- **SQL, em banco descartável** (cadeia completa dos harnesses existentes + `tests/security/social-scheduling-assertions.sql`):
  **44/44 OK**. O arquivo cobre:
  - chamada antiga compatível;
  - programar sem chamar a Vercel;
  - validações;
  - edição do mesmo pedido;
  - antecipar e cancelar por permissão de rede;
  - espera da matéria fora do ar;
  - pedido iniciado protegido;
  - funções do Facebook idênticas;
  - rollback recusado com programado ativo, rollback exato das 5 funções e reaplicação.
- **TypeScript:** `social-scheduling` + suítes existentes das redes = **72/72**; `tsc` 0 erros.

## 6. Publicação (quando autorizada)

1. Aplicar a migration antes do deploy. O código "Agora" funciona com ou sem ela; programar mostra "migration
   pendente" sem ela.
2. Deploy do IR Controle.
3. Rollback: `supabase/rollback/20261210100000_social_scheduling_instagram_advance.rollback.sql`. Ele recusa enquanto
   houver Instagram programado ativo (cancelar antes) e restaura exatamente as funções anteriores.
4. Facebook programado: depende da decisão de sair da homologação (`facebook_enabled` e job), e não faz parte desta
   branch.
