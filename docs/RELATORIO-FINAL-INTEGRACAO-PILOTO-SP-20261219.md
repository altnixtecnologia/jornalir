# Relatório final — integração Jornal IR ↔ Altnix Informativo, piloto SP Material de Construção (19/12/2026)

Complementa `HOMOLOGACAO-PILOTO-SP-PERMUTA-20261219.md` (diagnóstico). Nada foi aplicado em produção: nenhuma migration, flag, deploy, mensagem ou cobrança.

| Repositório | Branch | Commit local |
|---|---|---|
| Jornal IR | `feat/piloto-sp-permuta-20261219` (já enviada ao GitHub) | `812213ff` + este relatório |
| Informativo | `feat/piloto-sp-campanhas-portal-20261219` (worktree `C:/JornalIR-worktrees/informativo-piloto-sp-20261219`, **não enviada**) | `3087d6b2` |

## 1. O que foi construído

**1. Troca de material pelo portal — opção B (Informativo).** O portal e a aprovação deixaram de depender só de `ad_contract_screen_targets`.
A regra única fica no banco (`portal_authorized_screen_ids` / `portal_screen_is_authorized`) e vale para a listagem do portal **e** para a revalidação no momento da aprovação:
tela autorizada = (legado: contrato ativo + alvo de tela) **ou** (serviço do Jornal IR → campanha ativa do anunciante → item da playlist da tela, projeção `authorized`/`grace`, anunciante ativo, mídia ativa).
Não cria contrato financeiro. O legado continua valendo (clientes atuais inalterados; com a projeção vazia o resultado é idêntico ao de hoje). Suspensão/encerramento do serviço no Jornal remove a tela do portal e invalida a aprovação pendente.
Migration `20261219100000_portal_screens_from_campaign_projection.sql` (reescreve apenas o trecho de revalidação de `approve_media_replacement_request`; travas, clonagem, fila e auditoria preservadas, conferido por teste).

**2. Tela administrativa de campanhas (Informativo, menu "Campanhas", `/campaigns`).** Criar, editar (nome, situação, período, "exige pagamento"), vincular material do **mesmo anunciante** a um painel (entra na playlist do painel, sem copiar mídia) e remover o vínculo (o item permanece na playlist). Mostra o estado do serviço do Jornal IR (somente leitura). Permissão `clients.media.manage`, auditoria em `audit_logs`, janela do item acompanha a campanha (exigência da elegibilidade por item). Substitui o roteiro SQL `03-runbook` (mantido apenas como referência/rollback). Migration de leitura `20261219110000_admin_campaign_overview.sql`.
O vínculo **serviço ↔ campanha** continua no Jornal IR (Vendas → serviço → vincular campanha), que lista as campanhas criadas aqui.

**3. Permuta, comodato e cortesia sem cobrança (Jornal IR + Informativo).** Comprovado por cenário em Postgres descartável com a migration real: avaliação `review/non_monetary_or_undefined`, configuração da regra financeira recusada, rotina diária processa 0, nenhum título, suspensão só por decisão manual do proprietário. A campanha de permuta nasce com `payment_required=false`. O painel de dispensa agora deixa explícito que não há cobrança.

**4. Registro da parceria SP** — texto pronto abaixo (seção 4). Não foi gravado em produção.

## 2. Testes

| Suíte | Resultado |
|---|---|
| Informativo `tsc --noEmit` | limpo |
| Informativo `tests/*.test.mjs` (inclui troca de mídia, 28 existentes + 5 novos) | 89/89 |
| Informativo `scripts/test-jornalir-*.mjs` (8) | 8/8 |
| Postgres descartável, helpers + aprovação compilada + elegibilidade real do player (`docs/homologacao-sp/10..13`) | T1–T13 conforme esperado (abaixo) |
| Jornal IR `tsc` e testes de dispensa/permuta | 15/15 (suíte completa anterior 1373/1379, 4 falhas antigas e alheias) |

Cenário do Postgres (função real de elegibilidade do player, `playlist_item_eligibility`): sem autorização → 0 telas; autorizada → só o painel da SP; outro anunciante não vê o painel; suspensa → 0; tolerância → 1; campanha pausada → 0; item sem campanha → 0; legado continua autorizando; **após a clonagem da aprovação (nova playlist + nova mídia, `campaign_id` copiado, tela religada) o item clonado segue elegível para o player e o painel segue autorizado no portal; suspender no Jornal derruba player e portal**.

**Não testado, por falta de ambiente:** a RPC `approve_media_replacement_request` completa e o upload/compressão de vídeo (exigem a pilha local do Supabase e CloudConvert). A função foi compilada em Postgres e o trecho alterado coberto por teste de conteúdo + cenário; precisa de **um teste real com arquivo pequeno em homologação** antes do uso comercial. Android/APK não foi alterado.

## 3. Flags, permissões e dependências (cadastro → portal)

| Etapa | Depende de | Estado em produção (19/12) |
|---|---|---|
| Pré-cadastro PJ, conferência, cadastro completo | migrations de pré-cadastro e pessoas; contador no CNPJ | aplicadas; PJ nunca exercida |
| Exportação ao Informativo | `client_digital_export_permissions` habilitada por cliente | 5 habilitadas (SP não existe) |
| Leitura cadastral Jornal → Informativo | `ALTNIX_CLIENT_SYNC_ENABLED=true` + `ALTNIX_CLIENT_SYNC_SECRET` **idêntico** nos dois projetos | **desligada** (503) |
| Criar/editar cliente a partir do Informativo | `ALTNIX_CLIENT_CREATE_ENABLED`, `ALTNIX_CLIENT_WRITE_*` | desligadas — **manter** |
| Vínculo do anunciante ao cliente | índice único `(client_id, jornalir_client_id)`; descoberta por CPF/CNPJ, nunca por nome | pronto |
| Portal do anunciante | `ad_client_portals` + membro ativo; acesso por WhatsApp (OTP). Independe de contrato ou fatura | funcionando (16 portais) |
| Serviço ↔ campanha | `JORNALIR_SERVICE_AUTH_WRITE_ENABLED=true` + `JORNALIR_SERVICE_AUTH_WRITE_SECRET` idêntico (+ `VERCEL_ENV=production`) | **desligada** (503 `disabled`) |
| Decisão do proprietário | papel `owner` + permissão `contratos_revisar` no Jornal | pronto |
| Entrega ao player pela autorização | `OPERATIONAL_DELIVERY_RELEASED` (constante) + `JORNALIR_OPERATIONAL_DELIVERY_ENABLED` | **fechado** — regra legada ativa |
| Rotinas financeiras / `SIGNATURE_DELIVERY_ENABLED` | — | **manter desligadas** |

Antes de ligar a autorização: usar "Testar comunicação" (GET autenticado de `service-binding-options`) para provar que o segredo é o mesmo. Pendência de segurança herdada: rotação do token Supabase exposto em 14/12 (decisão do proprietário).

## 4. Registro da parceria SP (a executar só com sua autorização)

- **Cliente:** SP Material de Construção (pré-cadastro PJ → cadastro completo).
- **Venda:** condição **permuta** (`trade`), valor 0, serviço **Painel LED** no local da SP; sem título, sem cobrança.
- **Formalização:** **dispensada temporariamente** ("contrato será formalizado posteriormente"). Motivo (490 caracteres, dentro de 20–1000):

> Parceria de permuta, sem pagamento de aluguel em dinheiro. A SP Material de Construção cede o espaço para a instalação do painel LED. Como contrapartida, o Jornal IR veicula as publicidades da SP no painel e assume as despesas de energia elétrica. Não há cobrança, mensalidade, aluguel ou título entre as partes. A formalização contratual será realizada posteriormente; esta dispensa é temporária e deve ser restaurada quando o contrato for emitido ou registrado como contrato já existente.

- A dispensa preserva o registro da venda, dos serviços e o evento imutável; ao formalizar, restaurar a dispensa e emitir (ou "contrato já existente"). Atenção: o modelo LED v4 é monetário e está inativo; para a SP o instrumento futuro deve ser de permuta (jurídico).
- Energia elétrica e cessão do espaço não têm campo estruturado: ficam no motivo e na descrição da venda.
- Encerramento: permuta não encerra sozinha; definir período da campanha e decidir manualmente `ended`.

## 5. Sequência de publicação (cada passo exige sua autorização)

**Atenção:** a branch do Jornal `feat/piloto-sp-permuta-20261219` nasce de `3fd53727` e **inclui o trabalho de contratos LED v4** (4 migrations pendentes). Ou se publica a linha de contratos primeiro (migrations `20261216100000` → `20261216110000` → `20261217100000` → `20261217110000`, depois deploy), ou se isola a correção do painel de dispensa (1 arquivo + 1 linha) em branch própria.

1. Decisões abertas: ordem acima no Jornal; revisão desta entrega; teste real da troca de arquivo.
2. **Informativo, banco:** `20261219100000` e depois `20261219110000` (aditivas; rollbacks em `supabase/rollback/`). Conferir: funções criadas; `portal_authorized_screen_ids` devolve 0 linhas para quem não tem alvo/serviço (comportamento atual).
3. **Informativo, deploy** (contêiner descartável → smoke → `vercel promote`, projeto `altnix-informativo`, conta oficial): publica `/campaigns` e a nova rota do portal. Efeito para clientes atuais: nenhum.
4. **Jornal IR:** migrations de contratos (se for publicar essa linha), depois deploy de `jornalir-sistema`.
5. Ligar `ALTNIX_CLIENT_SYNC_ENABLED` nos dois projetos (mesmo segredo) — só leitura.
6. Jornal: pré-cadastro PJ da SP (WhatsApp de teste do proprietário, nunca do cliente), conferência, cadastro completo, liberar exportação. Informativo: descobrir/vincular o anunciante.
7. Jornal: venda `trade` + serviço LED + dispensa (texto acima). Informativo `/campaigns`: criar campanha da SP (sem pagamento obrigatório, período), vincular materiais ao painel.
8. Ligar `JORNALIR_SERVICE_AUTH_WRITE_ENABLED` nos dois lados; "Testar comunicação"; Jornal vincula serviço↔campanha; proprietário autoriza; conferir 1 evento aceito e projeção `authorized`.
9. Portal da SP: solicitar troca de arquivo pequeno em 1 painel; equipe aprova; conferir no aparelho e no histórico de exibições (ledger).
10. Só por último, abrir o portão de entrega integrado (constante + deploy + variável), com a campanha da SP já vinculada.

**Reversão:** flags voltam a desligar sem perda de dados; migrations têm rollback (o do Informativo restaura a função anterior e remove os auxiliares); campanhas e vínculos são preservados (o vínculo se remove pela tela, mantendo o item na playlist).

## 6. Riscos e limites conhecidos
- O portão de entrega fechado significa que, até o passo 10, a SP é exibida pela regra legada (anunciante ativo e não inadimplente). Não há controle de suspensão do Jornal sobre o player antes disso.
- Itens adicionados pelo editor de playlist continuam entrando sem campanha; use a tela de campanhas para vincular antes de abrir o portão.
- A aprovação ainda clona playlist/mídia por pedido (desenho existente, diverge da regra "mídia única"); não alterado.
- Vínculo de campanha afeta todos os painéis que compartilham a playlist.
- Nenhuma automação, cron, polling ou serviço pago foi criado; nenhum dado de produção foi gravado nesta rodada.
