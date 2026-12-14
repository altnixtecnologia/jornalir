# Homologação do fluxo comercial Jornal IR ↔ Altnix Informativo — levantamento de 14/12/2026

Somente leitura. Nada foi publicado, nenhuma flag foi alterada, nenhum dado de produção foi gravado e nenhuma cobrança foi gerada.

## 1. Cadeia e o que cada etapa exige

| Etapa | Onde | Exige | Estado |
|---|---|---|---|
| Cadastro completo e aprovado | Jornal IR | pré-cadastro (migrations `20261215100000/101000` já no ledger como `20261213225835/225851`), token WhatsApp válido | pronto; 1 pré-cadastro em `aguardando_conferencia` |
| Contratação (venda + serviços + parcelas) | Jornal IR | geração de parcelas é ação manual do operador (`generate_financeiro`); sem flag | pronto; 0 vendas, 0 serviços |
| Contrato + convite por WhatsApp | Jornal IR | template `convite_assinatura_ir` + `WHATSAPP_SIGNATURE_INVITE_TEMPLATE` | variável criada; vale a partir do próximo deploy |
| Assinatura com código | Jornal IR | código por e-mail via Supabase Auth (SMTP Brevo, 30/h) | pronto |
| PDF final + QR | Jornal IR | `SIGNATURE_VERIFICATION_SECRET/BASE_URL` | criados; valem no próximo deploy |
| Autorização operacional pelo proprietário | Jornal IR → Informativo | `JORNALIR_SERVICE_AUTH_WRITE_ENABLED=true` nos DOIS lados + `JORNALIR_SERVICE_AUTH_WRITE_SECRET` igual nos dois | flag false; segredo existe nos dois (não verificável por igualdade) |
| Vínculo serviço ↔ campanha | Informativo | campanha ativa/pausada do anunciante vinculado (`ad_clients.jornalir_client_id`) | **0 campanhas** no Informativo |
| Liberação da publicidade nos aparelhos | Informativo | constante `OPERATIONAL_DELIVERY_RELEASED` (hoje `false` no código) + `JORNALIR_OPERATIONAL_DELIVERY_ENABLED=true` | fechada |
| Cobranças | Jornal IR | operador gera parcelas; Pix Asaas sob demanda; avisos automáticos desligados | pronto; política de tolerância vazia |

## 2. Flags mínimas (nada foi ligado)

Para liberar a publicidade só são necessárias, em ordem:

1. `JORNALIR_SERVICE_AUTH_WRITE_ENABLED=true` no Informativo e no Jornal IR (mesma janela). Habilita vínculo, lista de campanhas e decisão do proprietário. As rotas do Informativo respondem 503 enquanto estiver false.
2. (depois da homologação do vínculo e sem aparelho) `JORNALIR_SERVICE_FINANCE_WORKER_ENABLED=true` — somente suspensão/restabelecimento financeiro automático.
3. (por último) constante `OPERATIONAL_DELIVERY_RELEASED=true` no código do Informativo + deploy + `JORNALIR_OPERATIONAL_DELIVERY_ENABLED=true`.

Não são necessárias para este fluxo e permanecem false: `ALTNIX_CLIENT_SYNC_ENABLED`, `ALTNIX_CLIENT_WRITE_ENABLED`, `ALTNIX_CLIENT_CREATE_ENABLED`, `JORNALIR_FINANCE_BRIDGE_READ_ENABLED`, entrega de PDF por e-mail (`SIGNATURE_DELIVERY_ENABLED`, `NFSE_DELIVERY_ENABLED`), Google e Telegram de contratos.

A autorização exige sessão de usuário com papel `owner` e permissão `contratos_revisar`; isso não foi alterado.

## 3. Verificado no banco (somente leitura)

- Jornal IR: existem `altnix_queue_service_authorization`/claim/finish, `altnix_assess_service_finance`, `altnix_run_daily_service_finance`, `altnix_allocate_sale_receivables`, `restructure_receivables`, `altnix_operational.service_binding/outbox/finance_policy`; todas vazias (0 vínculos, 0 eventos, 0 política).
- Informativo: existem `jornalir_apply_service_projection`, `jornalir_service_event_received`, `jornalir_list_binding_campaigns`, `jornalir_provision_service_binding`, `jornalir_resolve_service_projection`, `jornalir_operational.playlist_item_eligibility`; `service_projection` e `accepted_service_events` com 0 linhas; 4 anunciantes ativos, todos com `jornalir_client_id`; 0 campanhas; contratos legados: 1 permanente ativo, 1 ativo, 2 `past_due`.
- Cron `altnix-service-finance-daily` ativo (05 11 * * *); com as flags false a rota não age.

## 4. Pendências reais

1. **Migration `20261215110000_commercial_legacy_contract` não aplicada.** O código publicado chama `commercial_mark_legacy_contract`, que não existe: "Contrato já existente (antigo)" falha até aplicar. É o caminho para clientes que já têm contrato assinado, sem novo documento e sem isenção financeira. Rollback em `supabase/rollback/`. Aplicar só com autorização, por `supabase db query`/ledger (nunca `db push`).
2. **Migration `20261215120000_altnix_service_finance_cron_work_gate` não aplicada.** Não impede o fluxo; só evita chamada diária ociosa à Vercel.
3. **Igualdade do `JORNALIR_SERVICE_AUTH_WRITE_SECRET` entre os dois projetos não comprovada.** Ambos sensitive (08/12) e fora de qualquer cofre DPAPI. Prova sem efeito colateral: Configurações → Cobranças → "Testar comunicação" (GET sem flag, não envia dado de cliente). 401 ⇒ gerar novo segredo (≥ 32 caracteres, diferente dos demais segredos), gravar nos dois projetos e no cofre, e republicar os dois.
4. **Campanha no Informativo inexistente.** Sem campanha do anunciante do cliente não há opção de vínculo.
5. **Política de tolerância financeira vazia** (`finance_policy` = 0): sem ela não há suspensão por atraso. Configurar via `altnix_configure_finance_default` (0–30 dias) antes do worker.
6. **Entrega aos aparelhos fechada no código** (`OPERATIONAL_DELIVERY_RELEASED=false`): exige alteração, deploy do Informativo e teste em aparelho.
7. **Deploy do Jornal IR** com `d804ac73` + `01b4360a` (templates, `SIGNATURE_*`) ainda pendente.

## 5. Sequência de homologação (cada passo exige autorização própria)

1. Autorizar o deploy do Jornal IR (`01b4360a`) pelo fluxo prebuilt.
2. Owner: "Testar comunicação" (item 3.3). Se 401, regenerar o segredo.
3. Aplicar `20261215110000` (e `20261215120000`) após backup/ponto de restauração; verificar a função e o CHECK.
4. Informativo: criar uma campanha de teste para o anunciante do cliente piloto (sem mídia nova, sem tela real).
5. Cadastro piloto: concluir pré-cadastro → venda com um serviço LED → gerar contrato e enviar convite por WhatsApp ao número do próprio proprietário → assinar com o código por e-mail → conferir PDF e QR em `/verificar-contrato/<código>`.
6. Ligar `JORNALIR_SERVICE_AUTH_WRITE_ENABLED=true` nos dois lados e republicar; vincular serviço ↔ campanha; proprietário autoriza; confirmar `applied` no Informativo, 1 evento em `accepted_service_events`, 1 linha em `service_projection`, e `delivered_at` no outbox.
7. Teste de suspensão/restabelecimento pelo proprietário (sem worker), conferir idempotência do reenvio.
8. Gerar parcelas da venda piloto, uma cobrança Pix de baixo valor, conferir recibo; manter avisos automáticos desligados.
9. Só depois: política de tolerância, worker, e entrega aos aparelhos (item 6).

## 6. Segurança

Durante este levantamento uma consulta com erro imprimiu o token da API de gerenciamento do Supabase (`SUPABASE_ACCESS_TOKEN`) na saída do terminal. Registrar como pendência de rotação preventiva (decisão do proprietário). Nenhum outro segredo foi exibido.
