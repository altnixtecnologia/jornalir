# Jornal IR — relação única de pendências (atualizada em 06/12/2026)

Fonte única para o que falta. O detalhe técnico fica nos documentos citados; o andamento fica em `STATUS-E-HANDOFF.md`.
Legenda: **[P]** depende do proprietário · **[A]** precisa de autorização de publicação · **[L]** trabalho local.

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
| Portal (cache, galerias, publicidades, Jornal Online) | **[A]** depois do IR Controle; obrigatório × opcional em §9 do mesmo documento |
| Dispositivos de notificação | **[A]** branch `feat/dispositivos-push-20261205` (sem migration) |
| Agendamento das redes | **[A]** branch `feat/agendamento-redes-20261205` + migration local `20261210100000` (aplicar antes do deploy) |
| Login, inatividade 15 min, continuar de onde parou | **[A]** branch `feat/login-sessoes-consumo-20261206` (sem commit) + migration local da TV `20261211100000`; depois, encerramento geral das sessões (roteiro pronto) |
| Conflito de versão `20261210100000` | **Resolvido localmente (81):** campainha renumerada para `20261212100000` (worktree da campainha, sem commit). Reservadas: 11 TV 24 h, 13 D5, 14 Agenda/TV Broadcast |
| D5 retenção do pg_cron | **[A]** branch `feat/d5-retencao-cron-20261206`, migration `20261213100000` (job desativado; simulação antes de ativar) |
| Agenda/Pauta TV por Broadcast | **[A]** worktree da campainha, migration `20261214100000`; piloto separado do login, variável `NEXT_PUBLIC_AGENDA_SIGNAL_MODE` |
| Facebook fora da homologação (programar/ao publicar) | **[P]** decisão de ativar `facebook_enabled` e o job; depende do domínio definitivo |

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
| PDFs retirados e invalidação de cache | **[L]** definir: rota `/api/revalidar` (evento `editions`) e cabeçalhos dos PDFs (`max-age=3600`). Retirada = invalidar a lista e o PDF |
| Domínio definitivo do portal e R2 | **[P]** DNS/domínio oficial (`NEXT_PUBLIC_SITE_URL`, Open Graph do Facebook, `PORTAL_REVALIDATE_URL`); domínio público do R2. Sem alterações até a decisão |
| Ciclo de vida do R2 `social-temp/` (2 dias) | **[P]** regra no painel da Cloudflare (recomendação de 03/12) |
| Token antigo da Vercel (`VERCEL_TOKEN`, variável do usuário) | Mantido, conforme pedido. Nada depende dele. **[P]** decidir se revoga; a guarda bloqueia o uso no projeto oficial |
| Postgres na porta 5432 (serviço de outra conta) | Não iniciado por esta sessão; apenas registrado |

## Trabalhos independentes (preservados, fora da consolidação)

- NFS-e: alterações não commitadas no checkout principal (`feature/nfse-entrega-email-whatsapp-r2-20261113`, 35 commits atrás da origem) e as worktrees `nfse-*`.
- Campainha (`feat/campainha-eventos-20261204`): isolada até o piloto; F2 e C só com autorização.
- Importador de matérias: só dry-run até autorização.
- D5: não.
