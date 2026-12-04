# Permissões das redes sociais — diagnóstico e correção (04/12/2026)

Branch `fix/permissoes-redes-sociais-20261204` (base `a69bfe93`). **Somente local**: nada aplicado no Supabase, nenhum
deploy, nenhuma publicação real.

## 1. Sintoma

Silas Alves (operador) não consegue publicar nas redes sociais. Painel do Facebook aparece como "não instalado",
Instagram como desativado e o histórico vazio. Elizeu Cardoso (operador) está na mesma situação. Proprietário e
administradores publicam normalmente.

## 2. Causa (confirmada por leitura no banco oficial e reproduzida em banco descartável)

- Silas e Elizeu têm `staff_memberships`, o módulo Editorial visível (`staff_module_visibility`) e a ação
  `materias_publicar` permitida em `staff_module_action_permissions`, que é o modelo de permissões vigente.
- As políticas RLS de leitura de `social_publication_settings` e `social_publications`
  (migration `20261202200000`) usam `has_staff_module_access('editorial')`. Essa função lê a tabela **antiga**
  `staff_module_permissions`, na qual nenhum dos dois operadores tem linha.
- Resultado para operadores: 0 linhas nas duas tabelas. O painel conclui "integração não instalada" (Facebook),
  `instagram_enabled` ausente (Instagram) e histórico vazio. As RPCs e as Server Actions **autorizariam** o pedido, mas a
  interface bloqueia antes.
- Proprietário/administrador passam pela regra de papel da função antiga; por isso só o proprietário tinha pedidos.
- Apenas essas duas políticas do Editorial usam a função antiga.

## 3. Correção

Migration `supabase/migrations/20261208100000_social_network_publish_permissions.sql` (**não aplicada**):

1. Catálogo do banco (CHECK `staff_module_actions_known_pair`): Editorial ganha `facebook_publicar` e
   `instagram_publicar`; demais módulos copiados de `20261128090000`.
2. Preservação do acesso legítimo: quem **hoje** tem `materias_publicar` permitido recebe as duas permissões de rede
   (idempotente, `on conflict do nothing`). Ninguém mais recebe nada; owner/admin continuam liberados pelo papel.
3. As duas políticas de leitura passam a usar `staff_can_see_module('editorial')` (regra vigente do módulo).
4. RPCs (corpos copiados das migrations mais recentes; só a permissão mudou):
   - Facebook: `request_social_publication`, `cancel_social_publication`, `retry_social_publication` → `facebook_publicar`;
   - Instagram: `request_instagram_publication`, `retry_instagram_publication` → `instagram_publicar`.

Sistema:

- Catálogo `staffPermissionsCatalog.ts`: "Publicar e agendar matérias no portal" (rótulo de `materias_publicar`),
  "Publicar no Facebook", "Publicar no Instagram" (as duas novas **não** são padrão). A tela de Usuários lista o catálogo,
  então as novas caixas aparecem sem outra alteração.
- Server Actions: Facebook exige `facebook_publicar` (3 ações); Instagram exige `instagram_publicar` (2 ações).
- Painel: cada rede consulta a própria permissão; mensagem indica qual permissão pedir ao administrador.
- Modalidades preservadas: Facebook continua em homologação; Instagram habilitado. Nenhuma configuração alterada.

## 4. Testes (somente local)

- SQL em banco descartável com as **funções reais** de produção — `social-permissions-real-functions.sql`,
  `social-permissions-assertions.sql` e `social-permissions-rollback.sql`, numa mesma sessão: **41/41**.
  - A1–A4: reprodução do defeito antes da migration.
  - B, C e D: dono, administrador, operador autorizado, operador sem publicar, operador sem Editorial, permissão por
    rede e reaplicação idempotente.
  - E: a CHECK recusa ação desconhecida.
  - F (04/12): cancelar o programado, tentar de novo no Facebook (homologação manual) e no Instagram (incerto exige
    confirmação, 55000) e republicar. Cada uma é recusada sem a permissão da rede (42501) e funciona com ela.
  - R1–R4: reversão.
- Sistema (testes direcionados): 102/102.
- `tsc`: **0 erros** com as dependências corretas do sistema (Next 15.5.29). Os 2 erros vistos antes vinham do
  `node_modules` emprestado, que tem o Next 14.2.33 do portal: `after` e `UnsafeUnwrappedCookies` só existem no Next 15.

## 5. Roteiro de publicação (cada passo exige autorização expressa)

Independe do DNS e dos módulos de otimização. Só esta branch.

**Pré-checagens**
1. `git status`, `worktree list`, `stash list`, `fetch --prune` e `log`.
2. A branch parte de `a69bfe93`, ponta de `origin/solicitacoes-financeiro-contratos-irc-20261031`, a linha publicada.
   O `origin/main` é uma linha antiga e não serve de base.
3. Conferir no Supabase oficial, só leitura, que `20261208100000` ainda não consta em `schema_migrations` e que as
   funções vigentes são as de `20261205100000`.

**Passo 1 — migration, antes do código**
1. Aplicar `20261208100000` numa única transação, junto com o registro em `schema_migrations`.
2. Conferências:
   - Silas e Elizeu com `facebook_publicar` e `instagram_publicar` permitidos;
   - nenhum outro perfil alterado (contar as linhas antes e depois);
   - as 2 políticas com `staff_can_see_module`;
   - as 5 RPCs com a permissão por rede;
   - a CHECK validada.
3. Chaves inalteradas: Facebook em homologação e `instagram_enabled=true`.
4. Compatibilidade: o código publicado hoje continua funcionando depois da migration.
   - As Server Actions antigas exigem `materias_publicar`.
   - As RPCs passam a exigir a permissão da rede, que os operadores atuais recebem no preenchimento.

**Passo 2 — deploy isolado do IR Controle (`jornalir-sistema`)**
1. Commit desta branch, com push sem force, só quando autorizado.
2. Build local em contêiner descartável e `vercel deploy --prebuilt` apenas no projeto `jornalir-sistema`. O portal não
   é publicado. Anotar o deployment anterior para o rollback.
3. Verificações em `controle.altnix.com.br`:
   - `/login` responde 200 e `/sistema/editorial/materias` responde 307;
   - na tela de Usuários, aparecem as caixas "Publicar no Facebook" e "Publicar no Instagram";
   - com Silas ou Elizeu, o painel das redes abre, mostra o histórico e habilita os botões. Não clicar em publicar sem
     combinar.

**Rollback**
- **Código:** `vercel promote <deployment anterior>` no projeto `jornalir-sistema`. O código antigo funciona com a
  migration aplicada (ver passo 1, compatibilidade).
- **Banco**, só se a permissão por rede causar problema:
  `supabase/rollback/20261208100000_social_network_publish_permissions.rollback.sql`, já testado.
  - As RPCs voltam a exigir `materias_publicar`.
  - As políticas de leitura **continuam corrigidas**, para não reintroduzir o bloqueio.
  - A CHECK e as linhas concedidas ficam, sem efeito.
  - Nenhum pedido, publicação ou auditoria é alterado.
- Nunca reverter para `has_staff_module_access` nas políticas.

## 6. Publicação realizada (04/12/2026, autorizada pelo proprietário)

Escopo: só esta correção. Os módulos de otimização (portal, importação, fotos e Jornal Online) continuam locais.

- **Compatibilidade:** antes de aplicar, a produção estava assim:
  - ledger até `20261205100000`, alvo ausente;
  - políticas ainda em `has_staff_module_access`;
  - CHECK com 40 pares (a migration acrescenta só os 2 novos);
  - 67 linhas de permissão;
  - Facebook desligado e em homologação, Instagram ligado;
  - nenhuma publicação em andamento.

  As RPCs da produção eram idênticas às da base `a69bfe93` (diferença só de quebras de linha).
- **Migration `20261208100000`:** aplicada sozinha, em transação, com registro no ledger (HTTP 201). Depois disso:
  - políticas em `staff_can_see_module`;
  - as 5 RPCs usando permissão por rede;
  - CHECK validado;
  - linhas antigas inalteradas (mesmo md5);
  - 6 concessões novas: Silas, Elizeu e Marcelo (admin), cada um com Facebook e Instagram;
  - configurações das redes inalteradas.
- **Sessões simuladas** (transação desfeita), para Silas e Elizeu: painel visível, Facebook, Instagram e portal liberados;
  configuração e histórico legíveis.
- **Deploy:**
  - só o IR Controle (`jornalir-sistema`), a partir do commit local `d8b16254` (`git archive` + build pré-gerado na CLI);
  - `dpl_DzhvGkVru3gvrxY4KsJuGZwJdvh4`, promovido;
  - o build contém as opções "Publicar no Facebook/Instagram" da tela de usuários;
  - `controle.altnix.com.br`: `/login` 200, telas internas 307 sem sessão, crons 401.
- **Sem postagens reais.** Os modos do Facebook (homologação) e do Instagram foram preservados.
- **Rollback pronto:**
  - código: `vercel promote dpl_9UF3YxwHFz4cFPHmHEs7bGcRXTsc`;
  - banco: `supabase/rollback/20261208100000_social_network_publish_permissions.rollback.sql`, testado (R1–R4).
- **Pendente:** push do commit `d8b16254` para a linha de produção no GitHub. Foi bloqueado nesta sessão e precisa de
  confirmação do proprietário; o deploy não depende dele. Falta também a conferência visual pelo proprietário com
  Silas/Elizeu logados.
