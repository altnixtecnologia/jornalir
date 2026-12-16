# Jornal IR — relação única de pendências (atualizada em 14/12/2026; seções antigas abaixo mantidas como histórico quando não citadas aqui)

Fonte única para o que falta. O detalhe técnico fica nos documentos citados; o andamento fica em `STATUS-E-HANDOFF.md`.
Legenda: **[P]** depende do proprietário · **[A]** precisa de autorização de publicação · **[L]** trabalho local.

## Situação real em 14/12/2026 (prevalece sobre as seções abaixo)

| Funcionalidade | Situação |
|---|---|
| Brevo (SMTP Auth, API, webhook de entregas) | **Publicado e homologado** (e-mail aceito, `delivered`, webhook HTTP 200). Domínios/remetentes verificados. **[P]** suporte Brevo (ticket 5729471, rastreio de links): nada alterado enquanto aguarda. Entrega de NFS-e e do PDF final por e-mail **desligadas** (`NFSE_DELIVERY_ENABLED`, `SIGNATURE_DELIVERY_ENABLED` inexistentes) até o retorno |
| Pré-cadastro, envio por WhatsApp, máscara, CEP, avisos | **Publicado** (migrations `20261215100000/101000` aplicadas como `20261213225835/51`). Template `pre_cadastro_link_ir` aprovado e configurado. **[P]** teste manual de "Enviar cadastro" |
| Pacote pré-cadastro: CEP + familiares/pessoas vinculadas (**PUBLICADO em 16/12/2026**) | **Publicação:** migration `20261215130000` aplicada em produção (registrada no ledger) e deploy `dpl_2YSf9r33KMzUNt6HNXHCXcW8Up85` (commit `4056ac13`, promovido após smoke; retorno `vercel promote dpl_FTVX35veU4eqUww5egqxJweF17ns`; rollback SQL em `supabase/rollback/`). Mesmo deploy: tela de Dados da empresa (4 colunas, erros em vermelho, máscaras, CEP automático) e **Central de Ajuda** (`/sistema/ajuda`). Os 2 pré-cadastros existentes ficaram intactos. Texto abaixo descreve o pacote (escrito antes da publicação). **CEP**: consulta automática aos 8 dígitos, máscara sempre, não sobrescreve o que a pessoa editou. **Familiares/pessoas vinculadas (opcional)**: seção no formulário público e na conferência (adicionar/editar/remover, DD/MM/AAAA, vínculos distintos PF/PJ, finalidade, declaração de autorização). Migration `20261215130000_pre_registration_related_people.sql` (aplicada em 16/12; rollback em `supabase/rollback/`): **PF** → `birthday_entries` (origem `familiar`, consentimento **pendente**, `publish_in_print=false`, menor com responsável = titular); **PJ** → `client_related_persons` (ficha da empresa) **e**, se maior de 18 anos, `birthday_entries` do grupo da empresa (aparece em Aniversariantes, pendente, sem publicação); **menor vinculado a empresa fica só em pessoas vinculadas** (Aniversariantes exige responsável legal). Mesmo ID do cliente; duplicidades ignoradas nas duas tabelas (nome+dia/mês; nome+vínculo); vínculo existente sem data recebe dia/mês; lista removida do pré-cadastro concluído; ano de nascimento não é gravado (`birth_year` nulo já é suportado: Aniversariantes usa "ano desconhecido"). Pré-cadastros antigos (inclusive Jenifer) não mudam. **Testes (14/12)**: migration e funções em PostgreSQL isolado (container local descartável, 299 migrations do repositório; as 49 que falharam são de contratos/social/storage, alheias): validações, PF, PJ, menores, duplicidade pré-existente, reaprovação recusada e cadastro antigo OK; navegador desktop, Pixel 7 e iPhone 14 emulados, formulário público e conferência, 84 verificações OK (PF/PJ/antigo, máscara, autorização, data inválida, editar/remover, payload, sem rolagem horizontal, CEP preservado). Falhas em testes gerais (4: recebíveis, `window.confirm` em `PushDeviceRegistration`, diálogo, modal de usuários) estão em arquivos fora deste pacote. **Ordem seguida**: migration antes do deploy. **[P]** teste em aparelho físico; testar a migration também com `submit_client_pre_registration` ponta a ponta quando houver ambiente com autenticação real |
| Dez templates `_ir` (cobrança, vencimento, atraso, suspensão, restabelecimento, recibo, assinatura) | **Configurados** na Vercel; prévias com os textos aprovados. Rotinas automáticas **desligadas** (`WHATSAPP_AUTOMATIC_FINANCE_ENABLED` etc. inexistentes) |
| Contrato antigo | **Migration `20261215110000` aplicada em 14/12** (ledger `20261215110000`); constraint aceita `legacy`. Sem dados existentes (0 pacotes). Backup das definições anteriores no cofre local `ir-pre-migrations-20261215-defs-20261214.sql`; rollback em `supabase/rollback/` |
| Rotina financeira só com trabalho | **Aplicada em 14/12** (migration `20261215120000`) |
| Assinatura eletrônica (código por e-mail, PDF final, QR) | **Publicada em 14/12 (`dpl_FTVX35veU4eqUww5egqxJweF17ns`, commit `eaf78433`; rollback `dpl_bcATuC58UYg6k39K2f8cMXfWXLiQ`)**: SMTP Brevo + modelos Magic Link/Confirmação com `{{ .Token }}`; `SIGNATURE_VERIFICATION_SECRET/BASE_URL` criados (não trocar após o primeiro contrato assinado). Convite por WhatsApp: `convite_assinatura_ir`. **Desligados/ausentes:** entrega do PDF por e-mail, prova Google, Telegram de contratos (para depois) |
| Autorização operacional e liberação de publicidade | **Desligada** (`JORNALIR_SERVICE_AUTH_WRITE_ENABLED=false` nos dois lados; `OPERATIONAL_DELIVERY_RELEASED=false` no Informativo). Pendentes: igualdade de `JORNALIR_SERVICE_AUTH_WRITE_SECRET` (testar comunicação), campanha no Informativo (0), política de tolerância (`finance_policy` vazia). Ver `HOMOLOGACAO-FLUXO-COMERCIAL-20261214.md` |
| Cobranças | Nenhuma gerada. Avisos automáticos desligados. Asaas: dois webhooks preservados (Jornal IR e Informativo); **[P]** confirmar e-mail de alerta no painel do Asaas |
| Segurança | `SUPABASE_ACCESS_TOKEN`: **substituído e o antigo revogado em 14/12** (cofre `Shared`, ver `PROCEDIMENTO-TOKEN-SUPABASE.md`). **[P]** por decisão do proprietário, girar o `WHATSAPP_TOKEN` (fragmento exposto em diagnóstico); backup portátil refeito em 14/12 (copiar para fora do PC) |
| Migrations sem registro no ledger (por nome e versão) | Não aplicadas e fora deste pacote: `20261117224700`, `20261117224800`, `20261207100000`, `20261210100000`, `20261212100000`, `20261213100000`, `20261214100000`. Cada uma pertence a outro lote (ver tabela de Publicação) e exige autorização própria |
| `main` | Integração só após homologação completa, fast-forward |

## Medição e consumo

| Item | Situação |
|---|---|
| Medição B (05/12 03:37 → 06/12 03:37 UTC) | **Concluída** (STATUS 78): banco 55,5 s/h, 86% na leitura do WAL, mantida por 1 aba do painel. **[A]** fase da campainha para cortar esse custo |
| CPU, memória, Realtime, invocações e transferências da Vercel | **[P]** painéis do Supabase e da Vercel, na mesma janela |
| Comparar as requisições do Jornal Online antes e depois | Publicado: rolagem completa = 715 req. (desktop) / 1.259 (celular). A diferença do celular não foi explicada. Medir de novo depois de publicar o portal |
| Retenção de logs operacionais | **[L]** definir prazo (auditoria, `net._http_response`, `cron.job_run_details`) sem apagar nada antes de auditoria e autorização |
| Disco local | C: com 11 GB livres (05/12); a pasta temporária desta sessão tem 1,27 GB |

## Publicação (cada uma com autorização própria)

| Item | Situação |
|---|---|
| IR Controle (consolidação) | **[A]** pronto (`integracao/consolidacao-20261206`); sequência e rollback em `CONSOLIDACAO-EXECUCAO-20261206.md` §6 |
| Portal (cache, galerias, publicidades, Jornal Online) | **[A]** no lote; variáveis `PORTAL_REVALIDATE_*` (configuração) e Vault + `20261207100000` (opcional) em `PRONTIDAO-PORTAL-20261206.md` |
| **Lote local consolidado (84)** | **[A]** `integracao/lote-local-20261206` (sem commit): dispositivos, agendamento, D5, campainha + Agenda/TV, ajustes de cache do portal. Ordem e rollback em `CONSOLIDACAO-LOCAL-LOTE-20261206.md` §4 e §7 |
| Dispositivos de notificação | **[A]** no lote (sem migration) |
| Agendamento das redes | **[A]** no lote + migration `20261210100000` (aplicar antes do deploy) |
| Login, inatividade 15 min, continuar de onde parou | **Publicado (83)** com a TV 24 h `20261211100000`. Pendente: homologação autenticada H1–H14 **[P]**; encerramento geral das sessões **[A]** (opcional) |
| Conflito de versão `20261210100000` | **Resolvido localmente (81):** campainha renumerada para `20261212100000` (worktree da campainha, sem commit). Reservadas: 11 TV 24 h, 13 D5, 14 Agenda/TV Broadcast |
| D5 retenção do pg_cron | **[A]** branch `feat/d5-retencao-cron-20261206`, migration `20261213100000` (job desativado; simulação antes de ativar) |
| Agenda/Pauta TV por Broadcast | **[A]** no lote, migration `20261214100000` (nasce **desligada**, como a `20261212100000`); piloto = variável + `update agenda_signal_control set enabled = true` |
| Pré-cadastro, envio oficial, contrato antigo, páginas públicas | **[A]** integração `integracao-final-20261206` (sem commit); migrations `20261215100000` → `101000` → `110000`; Informativo antes. Ver `FINALIZACAO-WHATSAPP-CONTRATOS-ASSINATURAS-20261206.md` |
| Cadastro único no Informativo | **[A]** worktree `informativo-cadastro-unico-20261206` (sem commit); migration `20261215140000`; publicar antes do Jornal IR |
| Rotina financeira só com trabalho | **Aplicada em 14/12** (migration `20261215120000`) |
| Facebook fora da homologação (programar/ao publicar) | **[P]** decisão de ativar `facebook_enabled` e o job; depende do domínio definitivo |

## Assinatura eletrônica e WhatsApp (06/12/2026)

| Item | Situação |
|---|---|
| Código por e-mail do assinante | **Resolvido em 14/12:** SMTP Brevo e modelos com `{{ .Token }}` (30 e-mails/h) |
| Verificação do documento | **Resolvido em 14/12:** variáveis criadas na Vercel, `.env.local` e cofre DPAPI |
| Templates Meta | **[P]** tabela única em `operacao/whatsapp-templates-meta-pacote-submissao-20261128.md` §8 (inclui `pre_cadastro_link_ir`) |
| Documento antigo sem âncora | **[P]** aceitar folha complementar quando o contratante não assina primeiro, ou planejar marcação futura |

## Notificações

| Item | Situação |
|---|---|
| P0 real | Aprovado no servidor (05/12 17:41 UTC, entrega em 1,9 s). **[P]** confirmar recebimento, som e vibração |
| Firefox de 10/11 com HTTP 401 | Inscrição de outra chave VAPID, sem nenhuma entrega bem-sucedida. **[P]** desativar ou recadastrar no próprio Firefox (tela nova na branch de dispositivos). Nada foi excluído |
| Eventos gravados com `service_role` esperam o cron (até 60 s) | Conhecido. O teste direto da branch consolidada resolve o caso do botão |

## Testes físicos (Android e iPhone)

- Envio de fotos (orientação, HEIC, lote, memória), preferências, teste do dispositivo, lista de dispositivos.
- Portal no celular: atualização após publicar, app instalado/SW, deslizar a galeria, anúncios, PDF.
- Login, duas abas, sininho e Pauta TV com sessão real.
- Instagram/Facebook programados: só depois da publicação e com autorização de postagem real.

## Infraestrutura

- WAL de 11,5 GB/dia = arquivamento do Supabase (`archive_timeout` 120 s), não escrita da aplicação: sem ação.
- Biometria (passkeys): futuro, quando a integração oficial estiver estável. Turnstile: não agora (decisão de 06/12/2026).

| Item | Situação |
|---|---|
| PDFs retirados e invalidação de cache | **Resolvido no lote (84):** PDF `private, max-age=300, must-revalidate`; retirada = 404 `no-store` sem chamada ao R2; arquivos históricos preservados; 304 mantido |
| Domínio definitivo do portal e R2 | **[P]** DNS/domínio oficial (`NEXT_PUBLIC_SITE_URL`, Open Graph do Facebook, `PORTAL_REVALIDATE_URL`); domínio público do R2. Sem alterações até a decisão |
| Ciclo de vida do R2 `social-temp/` (2 dias) | **[P]** regra no painel da Cloudflare (recomendação de 03/12) |
| Token antigo da Vercel (`VERCEL_TOKEN`, variável do usuário) | Mantido, conforme pedido. Nada depende dele. **[P]** decidir se revoga; a guarda bloqueia o uso no projeto oficial |
| Postgres na porta 5432 (serviço de outra conta) | Não iniciado por esta sessão; apenas registrado |

## Trabalhos independentes (preservados, fora da consolidação)

- NFS-e: alterações não commitadas no checkout principal (`feature/nfse-entrega-email-whatsapp-r2-20261113`, 35 commits atrás da origem) e as worktrees `nfse-*`.
- Campainha (`feat/campainha-eventos-20261204`): isolada até o piloto; F2 e C só com autorização.
- Importador de matérias: só dry-run até autorização.
- D5: não.
