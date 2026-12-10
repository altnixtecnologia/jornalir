# Jornal IR + Altnix Informativo — finalização da integração (06/12/2026)

> Trabalho **somente local**. Sem commit, push, merge remoto, deploy, migration em produção, cobrança, pagamento,
> envio de WhatsApp, exclusão de registros, ativação de automação ou alteração de credenciais.
> **A publicação não foi iniciada e aguarda autorização específica do proprietário.**

## 1. Onde está cada coisa

| Módulo | Repositório | Worktree / branch (sem commit) | Base |
|---|---|---|---|
| Pré-cadastro + "Contrato já existente (antigo)" | Jornal IR | `C:/JornalIR-worktrees/precadastro-contrato-antigo-20261206` · `feat/precadastro-contrato-antigo-20261206` | `5964493a` (= linha de produção `origin/solicitacoes-financeiro-contratos-irc-20261031`) |
| Rotina financeira só com trabalho | Jornal IR | `C:/JornalIR-worktrees/financeiro-cron-gate-20261206` · `fix/financeiro-cron-somente-com-trabalho-20261206` | `5964493a` |
| Cadastro único na janela do Informativo + aceite de `legacy` | Informativo | `C:/JornalIR-worktrees/informativo-cadastro-unico-20261206` · `feat/cadastro-unico-integracao-20261206` | `9a8427f5` (= `origin/main`) |

O lote local (portal, notificações, redes, D5, Broadcast) continua intacto em `lote-local-20261206`. Nenhum arquivo
dele foi alterado. Os módulos acima não tocam nos mesmos arquivos do lote, exceto `docs/STATUS-E-HANDOFF.md` e
`docs/PENDENCIAS-UNICAS.md` (só texto, junção simples). Todas as branches, worktrees e stashes foram preservados.

`origin/main` do Jornal IR é uma linha antiga, só de documentação (146 arquivos). A linha de produção continua sendo
`solicitacoes-financeiro-contratos-irc-20261031` (STATUS 82/83). Não houve reescrita de histórico.

## 2. Funcionalidades reaproveitadas (nenhuma estrutura paralela)

- **Cadastro mestre `public.clients`**: o pré-cadastro é uma linha comum de `clients` (mesmo ID do começo ao fim), sem CPF/CNPJ fictício.
  As restrições atuais foram conferidas no catálogo de produção: cpf/cnpj podem ser nulos, os índices únicos são parciais e `clients_identity_by_kind` continua valendo.
- **Link de complemento cadastral** (`client_completion_tokens`): o pré-cadastro usa a mesma tabela, com a coluna `purpose`.
  Token de 256 bits, guardado só como hash SHA-256, vale 72 h, é de uso único e pode ser revogado. Um link de complemento não serve para o pré-cadastro, e vice-versa.
- **Sininho interno** (`admin_notifications`, tipo `system`, `event_key` único): um aviso por envio, sem dados pessoais na mensagem.
- **Auditoria** (`audit_events`) e permissões por módulo (`clientes_criar`, `clientes_editar`, `contratos_revisar`); RLS sem mudanças.
- **Formalização da contratação**: as colunas e o histórico da dispensa de contrato (`formalization`, `waived_*`, `commercial_contract_waiver_events`) receberam o valor `legacy`.
  O anexo do documento antigo usa o bloco existente de **contratos externos** (`#contrato-externo`).
- **Informativo**: ficha do anunciante, `saveCanonicalCadastro` (versão otimista), `createCanonicalCadastro` (intenção idempotente) e descoberta do que o Jornal IR já liberou (`discoverCadastroRows`).
  O botão usa o ícone `ExternalLink` do lucide.
- **Rotina financeira diária**: mesma função, job e rota. Foi acrescentada só a verificação de trabalho.

## 3. Alterações

### 3.1 Informativo — janela de cadastro (`app/clients/page.tsx`)

- Os botões **Vincular cliente existente** e **Cancelar** foram removidos. O **X** superior continua fechando a janela.
- **Salvar** grava sem fechar a janela. Fica desabilitado quando nada mudou: o formulário é comparado com a referência gravada.
  Depois de salvar, a ficha é relida e passa a ser a nova referência.
- **Cadastro completo** (com ícone de link externo):
  - sem alterações, só abre `controle.altnix.com.br/sistema/clientes/<id>`;
  - com alterações, salva antes e então abre a ficha;
  - sem cadastro criado, abre `/sistema/clientes/novo`;
  - se salvar falhar, não redireciona e fecha a aba pré-aberta;
  - aceita apenas UUID como destino; qualquer outro valor leva ao novo cadastro.
- **Identificação por CPF/CNPJ** antes de criar:
  - procura primeiro na lista local; para administradores, depois da descoberta, procura também pelo documento nas duas formas gravadas (só dígitos ou formatado);
  - se encontrar, abre a ficha existente e avisa que os dados digitados **não** foram gravados;
  - não cria vínculo, não chama `link_existing` e não amplia o acesso: só aparece o que o Jornal IR liberou para o Informativo;
  - se o documento existir no Jornal IR sem liberação, a criação devolve o conflito de sempre e a equipe usa **Cadastro completo**.
- Novo helper: `lib/jornalir-cadastro-full-link.ts`.
- O Financeiro do Informativo aceita `formalization: "legacy"` e o exibe como "Contrato já existente (antigo) · cobranças normais".
  Arquivos: `lib/jornalir-finance-readonly.ts`, `lib/jornalir-finance-overview.ts`, `components/FinanceOverviewView.tsx`.

### 3.2 Jornal IR — pré-cadastro (somente no Jornal IR)

- **Lista de clientes**: novo botão **+ Pré-cadastro**, ao lado de **+ Novo cadastro**, que continua igual. Os pré-cadastros aparecem com um selo.
- **`/sistema/clientes/pre-cadastro`**: nome ou identificação provisória, WhatsApp e observações internas opcionais.
  Ações: **Salvar pré-cadastro** e **Salvar e enviar pelo WhatsApp**.
- **Painel na ficha**:
  - estágios: Pré-cadastro → Aguardando preenchimento → Aguardando conferência → Cadastro completo;
  - ações: **Enviar cadastro pelo WhatsApp**, **Reenviar link** (revoga o anterior), **Revogar link** e **Completar manualmente**;
  - **conferência interna obrigatória**, com confirmação explícita, antes de concluir.
- **WhatsApp**: abre o `wa.me` da própria equipe com o texto pronto. **O servidor nunca envia mensagens.**
- **Página pública `/pre-cadastro/<token>`**:
  - responsiva (1 coluna, 2 a partir de 640 px), `noindex`, `no-referrer` e campo-isca;
  - só campos cadastrais. Empresa responsável, planos, serviços, valores, descontos, vencimentos e condições comerciais não existem nela; o servidor recusa qualquer outra chave.
- **Duplicidade**: se o CPF/CNPJ enviado já existir, o pré-cadastro vai para conferência com o aviso e o link para a ficha oficial.
  A aprovação com documento duplicado é recusada (23505). Nada é mesclado e as duas fichas, com referências e histórico, ficam preservadas.
- **Bloqueios no banco enquanto o pré-cadastro estiver aberto**:
  - vendas, pacotes, assinaturas, títulos, cobranças, créditos, contratos externos e institucionais, NFS-e, liberação ao Informativo e vínculo de serviço;
  - CPF/CNPJ e tipo só mudam pela conferência;
  - nada é criado automaticamente.
- A ficha esconde atalhos comerciais, liberação digital e link de complemento enquanto o pré-cadastro estiver aberto.
- Migration `20261215100000_client_pre_registration.sql`, com rollback.

### 3.3 Jornal IR — "Contrato já existente (antigo)"

- Fica no bloco de formalização da contratação, junto com a dispensa, que continua igual. Inclui:
  - observações internas opcionais (até 1000 caracteres);
  - confirmação explícita;
  - anexo opcional pelo bloco de contratos externos.
- **Sem novo contrato e sem nova assinatura**:
  - o banco recusa emitir documento ou aditivo para pacotes `legacy`;
  - o painel de preparação esconde revisão e emissão e mostra "Contrato já existente (antigo) — sem novo contrato".
- **Não é** comodato, cortesia, permuta nem isenção:
  - nenhuma linha financeira é lida ou alterada;
  - contratação, serviços, títulos, cobranças e WhatsApp financeiro seguem normalmente.
- Só vale para pacote formal sem aprovação jurídica, sem documento emitido e com condições preenchidas. Exige `contratos_revisar`.
  **Restaurar contrato formal** volta ao estado anterior, com histórico.
- Correção feita durante a revisão: `commercial_waive_contract` passou a recusar um pacote `legacy`, para que a dispensa não o sobrescreva.
- A migration `20261215110000_commercial_legacy_contract.sql` tem rollback, que recusa rodar se existir pacote `legacy`.

### 3.4 Rotina financeira automática (§5)

- Situação em produção (consulta somente leitura, 06/12):
  - o job `altnix-service-finance-daily` está **ativo** (11:05 UTC);
  - a função **não** verifica se há trabalho: chama a Vercel todo dia;
  - hoje existem 0 vínculos de serviço, 1 título (o de teste) e fila de saída vazia.
- Proposta, migration `20261215120000_altnix_service_finance_cron_work_gate.sql`:
  - a nova `altnix_service_finance_has_work()` só deixa chamar a rota se houver vínculo de serviço habilitado, título `open`/`partially_paid` ou evento na fila sem entrega;
  - sem nada disso, a rotina retorna sem requisição HTTP;
  - não altera agenda, estado do job, Vault, URL ou chaves de envio.
- Rollback pronto.

## 4. Testes e resultados (dados fictícios, ambientes descartáveis)

| Teste | Resultado |
|---|---|
| SQL pré-cadastro + contrato antigo (PG 18 descartável, migrations reais, 17 grupos de cenários P1–P9/L1–L8) | **84/84** |
| Rollbacks do pré-cadastro e do contrato antigo (clientes preservados; reaplicação) | OK; rollback do antigo recusa quando existe `legacy` |
| SQL da rotina financeira só com trabalho (10 cenários + rollback) | **10/10** |
| `tsc` Jornal IR `apps/sistema` | 0 erros |
| `tsc` Informativo `dashboard-next` | 0 erros |
| Testes novos `client-pre-registration.test.ts` | 6/6 |
| `commercial-contract-waiver.test.ts` (1 caso novo de contrato antigo) | 11/11 |
| Suíte completa Jornal IR `apps/sistema/test` (174 arquivos) | 1261 de 1265 passam; 2 falhas **pré-existentes**, iguais na base `5964493a` (modelos de contrato v3, notificações 02/12) |
| Informativo `scripts/test-jornalir-*` (8) | 8/8 |
| Informativo, todos os scripts de teste | 88 passam; 4 falhas sem relação com a mudança: 3 sem ferramenta local (pglite/playwright) e 1 pré-existente em `clients/[clientId]` |

Pontos verificados:

- **Duplicidade cadastral**: identificação por CPF/CNPJ no Informativo; recusa da aprovação duplicada; nada é mesclado.
- **Permissões e isolamento**: funções exigem a permissão do módulo; o envio público só roda como `service_role`; tenant e RLS sem mudanças.
- **Segurança do link**: hash, 72 h, uso único, revogação no reenvio, propósitos separados, sem leitura de dados existentes.
- **Preservação do ID**: o cenário P6 confirma o mesmo `clients.id` do pré-cadastro até a conclusão.
- **Contrato antigo sem isenção**: teste estrutural garante que a migration não escreve em tabelas financeiras; cenários L1–L8.
- **Responsividade**: conferida pelas regras de CSS. A conferência visual em celular fica no roteiro de homologação, porque a página precisa do Supabase com o token.
- **Consumo**: seção 9.

## 5. Pendências reais

1. **[A]** Publicar os três módulos (seção 8). Nada foi publicado.
2. **[L]** Conferência visual da página pública em celular real, na homologação.
3. Duas falhas pré-existentes na suíte do Jornal IR (modelos v3 e frase de atraso das notificações) e uma no Informativo (`test-client-media-filters`). Ficam registradas e não foram corrigidas aqui, porque estão fora do escopo.

## 6. Migrations necessárias (Jornal IR; nenhuma no Informativo)

Ordem, depois das migrations do lote (`20261210`, `20261212`, `20261213`, `20261214`), que são independentes destas:

1. `20261215100000_client_pre_registration.sql`: precisa existir **antes** do deploy das telas do pré-cadastro. Sem ela, as telas mostram "migration pendente" e a ficha continua funcionando.
2. `20261215110000_commercial_legacy_contract.sql`: precisa existir antes de alguém usar o botão. Sem ela, a ação devolve "migration pendente".
3. `20261215120000_altnix_service_finance_cron_work_gate.sql`: independente, pode ir sozinha. Não liga nada.

Cada uma tem rollback em `supabase/rollback/`.

## 7. Dependências externas

- Supabase (migrations acima), e Vercel apenas no momento do deploy autorizado.
- WhatsApp: usa o aplicativo da própria equipe (`wa.me`). Não precisa de provedor, de modelo aprovado nem de crédito, e o servidor não envia nada.
- Não há SMS, OTP, novo segredo, variável de ambiente nova ou serviço novo.

## 8. Estratégia de publicação agrupada (quando autorizada)

1. **Informativo primeiro** (ou no mesmo momento): o validador antigo do Financeiro do Informativo rejeita `formalization: "legacy"` e marcaria a resposta como inválida.
   Publicar o Informativo antes do Jornal IR evita isso. Ele é compatível com o Jornal IR atual.
2. Jornal IR: migrations 1 e 2 (seção 6), conferidas no catálogo, e depois o deploy do IR Controle com o lote e estas telas. Siga a sequência de `CONSOLIDACAO-LOCAL-LOTE-20261206.md`.
3. Migration 3 (rotina só com trabalho) a qualquer momento. Ela só reduz chamadas.
4. Homologar (seção 10). Rollback: reverter o deploy; os rollbacks SQL só se necessário (o do contrato antigo exige 0 pacotes `legacy`).

## 9. Impacto esperado no consumo

- **Pré-cadastro**: nenhuma consulta periódica nem polling. A página pública faz 1 leitura por abertura e 1 RPC no envio. Cada envio gera 1 aviso no sininho.
- **Contrato antigo**: 1 RPC por uso.
- **Informativo**: "Salvar" passa a reler 1 ficha (e a sua projeção) depois de gravar. A identificação por CPF/CNPJ só consulta ao criar um cadastro novo.
  Não há consulta ao digitar nem descoberta extra em segundo plano.
- **Rotina financeira**: de 30 chamadas por mês à Vercel para **0** enquanto não houver vínculo de serviço, título aberto ou fila pendente.
  Com operação real, volta a 1 por dia.

## 10. Roteiro único de homologação (depois da publicação autorizada; dados fictícios)

1. Informativo, Clientes, Novo cliente:
   - abra a janela e confira que não há Vincular nem Cancelar e que o X fecha;
   - com o formulário vazio, Salvar está desabilitado;
   - **Cadastro completo** abre `controle…/sistema/clientes/novo` em nova aba.
2. Digite o CPF de um cliente já liberado e clique em Salvar: a ficha existente abre, com o aviso de que nada foi gravado.
3. Edite o telefone de uma ficha integrada:
   - Salvar grava, a janela continua aberta e o botão volta a ficar desabilitado;
   - altere outro campo e clique em **Cadastro completo**: o Informativo salva e abre a ficha no Jornal IR já com o dado novo.
4. Jornal IR, Clientes, **+ Pré-cadastro**:
   - nome provisório e WhatsApp de teste da equipe, depois "Salvar e enviar pelo WhatsApp";
   - o WhatsApp abre com o texto e o link. **Não envie a cliente real.**
5. Abra o link no celular:
   - layout em 1 coluna; envie dados fictícios válidos;
   - o sininho mostra "Pré-cadastro preenchido pelo cliente";
   - abrir o link de novo mostra "Cadastro enviado".
6. Na ficha, confira que contratação, liberação e cobranças estão ocultas. Faça a conferência, marque a confirmação e conclua:
   - o mesmo ID passa a ser "Cadastro completo";
   - nada comercial ou financeiro foi criado.
7. Repita os passos 4 e 5 com o CPF de um cliente existente: aparece o aviso de duplicidade e a conclusão é recusada.
8. Em uma contratação de teste ainda formal e sem documento emitido, use "Contrato já existente (antigo)" e confirme:
   - a situação aparece como antigo e a emissão de contrato fica oculta;
   - os títulos, cobranças e PIX da venda continuam iguais;
   - "Restaurar contrato formal" funciona.
9. No Informativo, Financeiro da ficha, a contratação aparece como "Contrato já existente (antigo) · cobranças normais".
10. No SQL Editor (somente leitura), `select public.altnix_service_finance_has_work();` devolve `false` sem operação real, e `cron.job` continua com o mesmo estado.
