# Compartilhamento de matérias na Página do Facebook — 02/12/2026

Situação (atualizada em 02/12/2026, publicação autorizada pelo proprietário):

- **Publicado:** commits `fc0775b2`, `296b1547`, `c914229a` e `226f322e`, enviados sem force para
  `solicitacoes-financeiro-contratos-irc-20261031`. Sistema e portal estão em produção (seção 7A).
- **Migration aplicada:** `20261202200000_social_publications_facebook.sql`, em produção e registrada no ledger.
- **Modo de homologação LIGADO:** `facebook_homologation_enabled = true`.
  - Continuam desligados: `facebook_enabled = false` e o job `social-publications-worker`.
  - Não há compartilhamento automático nem programado.
- **Credenciais da Página:** configuradas na Vercel (seção 7A). Nenhuma postagem real foi feita.

## 1. O que a equipe passa a ter

### Editor da matéria (aba Publicação → seção "Redes sociais")

- **Texto da publicação:**
  - texto próprio, independente do conteúdo da matéria;
  - botão "Usar título e resumo" sugere o texto inicial, em texto simples, sem o endereço;
  - marcações Markdown (`**negrito**`, `# título`, `[texto](link)`) geram um aviso, com o botão "Remover marcações".
- **Quando compartilhar** (opções variam conforme a situação da matéria):
  - **Ainda não publicada:** "Ao publicar a matéria", "Em data e horário" ou "Depois, manualmente".
  - **Já publicada:** "Agora" ou "Em data e horário".
- **Prévia:** página "Informativo Regional", o texto e o cartão (capa, domínio, título e descrição), usando as mesmas regras de
  título, descrição e capa das tags Open Graph do portal.
- **Situação e ações:**
  - Compartilhada: "Abrir publicação no Facebook".
  - Falha: "Tentar novamente".
  - Situação incerta: "Conferir e tentar novamente", com confirmação explícita de que a Página foi conferida.
  - Compartilhamento programado: "Cancelar agendamento".
  - Já compartilhada: "Compartilhar novamente", com confirmação.
- **Histórico:** data, responsável, situação, tentativas, link da publicação e erro sanitizado.
- **Independência do formulário da matéria:** salvar a seção não altera a matéria, e salvar a matéria não cria postagem.

### Listagem de matérias

- **Indicação:** um ícone "f" de 18 px dentro da célula de Notificação, sem coluna nova. As cores seguem as cinco situações:
  - Não compartilhada: contorno cinza; aparece só para matérias publicadas.
  - Programada: azul.
  - Aguardando processamento: amarelo.
  - Compartilhada: verde.
  - Falha (inclui situação incerta): vermelho.
- **Painel de ações** (abre num clique, conforme a situação):
  - Compartilhar… (leva à seção do editor).
  - Abrir publicação no Facebook.
  - Consultar detalhes.
  - Tentar novamente: só em falhas conhecidas; a situação incerta só pelo editor.
  - Cancelar agendamento.
- **Medições** (1.920, 1.366, 1.280, 1.024 e 390 px):
  - largura da tabela inalterada (o excesso de 1.180 px em 1.024 px já existia);
  - altura da linha inalterada de 1.280 px para cima; em 1.024 px, +4 px quando o rótulo da notificação quebra linha;
  - nenhuma rolagem lateral;
  - o painel fica sempre dentro da tela e fecha com Esc, com clique fora ou ao rolar.

## 2. Regras de publicação garantidas

- **Matéria publicada e no ar:** a matéria precisa estar `published` com `published_at <= agora`. A reserva no banco exige isso, e o
  worker confere de novo antes do envio.
- **Matéria programada:**
  - não é compartilhada antes de entrar no ar;
  - um agendamento para antes da publicação dela é recusado;
  - se o horário do compartilhamento chegar antes da publicação, o compartilhamento espera.
- **"Ao publicar"** vale para os três caminhos que levam à publicação:
  - "Publicar agora" dispara uma rodada imediata com `after()`;
  - o pg_cron das matérias programadas é coberto pelo job de minuto;
  - na importação, a matéria entra no ar e o job a encontra.
- **Edição de matéria publicada:** salvar ou editar uma matéria já publicada não aciona nada. O disparo só existe na transição para
  publicada, e um teste confere isso.
- **Domínio oficial obrigatório:**
  - sem `JORNALIR_SOCIAL_PUBLIC_SITE_URL` com `https://www.informativoregional.net` (ou o domínio sem `www`), nada é enviado;
  - antes de cada envio, o worker baixa a matéria como o robô da Meta (`facebookexternalhit`) e exige:
    - resposta 200, sem redirecionamento;
    - `og:url` idêntico ao link;
    - imagem do cartão acessível.
  - Enquanto o domínio levar ao site antigo (404 hoje), ou o portal informar o endereço provisório, o compartilhamento não acontece.
  - O endereço `*.vercel.app` nunca é usado.

## 3. Segurança, histórico e duplicidade

- **Tabela `social_publications`:**
  - registra: matéria, rede, modalidade, situação, texto, horário, quem pediu e quem cancelou;
  - registra também: tentativas, ID e URL da Meta, link enviado, data do envio e erro sanitizado (até 300 caracteres);
  - não guarda token.
- **Auditoria:** cada passo vai para `audit_events`.
- **Duplicidade:**
  - chave de requisição única: duplo clique ou reenvio do navegador devolvem o mesmo pedido;
  - trava consultiva por matéria e rede;
  - índice único com um só pedido ativo (programado, em processamento ou incerto) por matéria e rede;
  - índice único com um só compartilhamento "original" por matéria e rede;
  - republicar exige confirmação do operador e fica vinculado ao anterior (`republish_of`);
  - reserva com `FOR UPDATE SKIP LOCKED`: o pg_cron e o disparo imediato nunca enviam o mesmo item;
  - a conclusão só vale para um item em processamento.
- **Situação incerta:** acontece quando a Meta não responde, há tempo esgotado ou HTTP 5xx, há erro 1/2 transitório na publicação,
  ou a resposta 2xx vem sem ID.
  - Também acontece quando o processamento é interrompido por mais de 10 minutos.
  - Esse item **nunca** é reenviado sozinho. Só volta para a fila com a confirmação "Conferi: não foi publicada".
- **Falhas antes da publicação** (domínio, prévia da Meta, limite de chamadas):
  - nova tentativa automática depois de 5, 15 e 60 minutos;
  - com 4 tentativas, vira Falha.
- **Falhas definitivas:**
  - autenticação (190/102) e permissão (10/200–299) viram Falha, sem nova tentativa automática;
  - recusa (ex.: 506, mensagem duplicada) também vira Falha.
- **Permissões:**
  - usa a permissão existente "Publicar e agendar matérias" (`editorial/materias_publicar`);
  - ela é conferida na server action e de novo dentro das RPCs `SECURITY DEFINER`.
  - O navegador só lê (RLS por acesso ao módulo editorial).
  - As funções do worker (`claim`, `finish`) são exclusivas de `service_role`.
- **Segredos:**
  - o token da Página fica só em variável server-side da Vercel, enviado no corpo da requisição à Meta (nunca na URL);
  - o token é removido das mensagens de erro;
  - os componentes do navegador não importam nada da Meta (há teste).

## 4. Consumo e infraestrutura reaproveitada

- **Acionador:** mesmo padrão de `invoke_edition_materias_cron`.
  - O job `social-publications-worker` (pg_cron, a cada minuto) roda `invoke_social_publications_cron()`.
  - A função **só chama a Vercel** quando a chave está ligada **e** existe item vencido de matéria no ar.
  - Com a fila vazia, a chave desligada ou um item em espera de nova tentativa, faz zero invocações.
  - O Vault reaproveita o segredo `edition_materias_cron_secret`, o mesmo `CRON_SECRET` da Vercel já usado pelas outras rotas.
- **Sem polling da Meta:** por item, são duas chamadas (re-scrape e publicação), e nenhuma consulta periódica.
- **Sem cópia de imagens:** o cartão usa a capa já hospedada no R2, pelas tags Open Graph.
- **Sem serviço externo novo:** só a Graph API oficial (v27.0, a versão vigente em 02/12/2026).
- **Listagem:** uma consulta a mais por página, restrita às matérias exibidas. O editor faz três leituras pequenas.

## 5. Prévia e cache do Facebook ("Atualizar anexo compartilhado")

- **O que a Meta oferece:**
  - a Meta guarda o cartão (título, descrição, imagem) por URL e o atualiza a cada 24 horas aproximadamente;
  - a forma oficial de atualizar antes disso, sem o Sharing Debugger, é `POST /?id={url}&scrape=true`.
- **O que o sistema faz:** antes de cada publicação, o worker chama `POST /?id={url}&scrape=true` com o token da Página.
  - Isso equivale ao "Atualizar anexo compartilhado", sem automação de navegador.
  - A resposta é apenas `{"success": true}`.
- **Novas tags no portal:** `og:image:width` e `og:image:height`, a partir das dimensões que a mídia já tem.
  - A documentação da Meta indica as dimensões para a imagem aparecer já no primeiro compartilhamento.
  - Todas as capas dos últimos 60 dias têm dimensões.
  - Para isso, a view `public_article_media` ganhou `width` e `height` no fim, como extensão compatível.
  - O portal funciona com ou sem a migration, porque volta à consulta antiga se as colunas não existirem.
- **Tags conferidas numa matéria real do portal novo:**
  - `og:title`, `og:description`, `og:type=article`, `og:url`, `og:image` (WebP 1024×576, pública, 200) e canonical;
  - `og:url` e canonical apontam hoje para `https://jornalir.vercel.app`, porque `NEXT_PUBLIC_SITE_URL` não está definida no projeto
    `jornalir`.
  - **Na troca do DNS**, definir `NEXT_PUBLIC_SITE_URL=https://www.informativoregional.net`. Sem isso, o worker bloqueia o
    compartilhamento, porque `og:url` não corresponde ao domínio oficial.
- **Limitações reais da API:**
  - **Personalizar o cartão** (outra imagem, título ou descrição por post) só é possível para links do domínio verificado como da
    Página (`ownership_permissions.can_customize_link_posts`, verificação de domínio no Business Manager). Não foi implementado.
    O cartão é sempre o da matéria: para trocar a imagem, troca-se a capa.
  - A aparência final do cartão é decidida pela Meta.
  - O endereço não aparece no texto: o link fica clicável no cartão.
- **Recomendações a avaliar na homologação, sem alterar nada agora:**
  - imagens servidas por `pub-….r2.dev`, que a Cloudflare indica para uso não produtivo, com limitação de taxa: considerar um domínio
    próprio para as mídias;
  - conferir no Sharing Debugger (só leitura) se o robô lê bem a capa em WebP.

## 6. Configuração da Meta efetivamente necessária

- **Hoje:** não existe no código nenhuma integração com Página do Facebook nem token de Página.
- **WhatsApp separado:** a única integração com a Meta é a do WhatsApp (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`). Ela não
  foi alterada nem é reaproveitada como credencial: o token de WhatsApp não publica em Página.
- **Itens necessários** (oficial, conferido em 02/12/2026):
  1. **Aplicativo da Meta:**
     - de preferência, o mesmo aplicativo empresarial já usado, se o mesmo portfólio empresarial administrar a Página; acrescentar o
       caso de uso de gerenciamento de Páginas;
     - não foi criado aplicativo nem solicitada credencial nesta etapa.
  2. **Permissões:** `pages_manage_posts`, `pages_read_engagement` e `pages_show_list`.
     - A pessoa que gerar o token precisa ter, na Página, a tarefa de criar conteúdo (`CREATE_CONTENT`).
  3. **Acesso e revisão:**
     - com o aplicativo em modo de desenvolvimento, quem tem função no aplicativo pode conceder essas permissões;
     - o acesso avançado (e a verificação da empresa) é exigido para usuários sem função no aplicativo ou empresa;
     - ao colocar o aplicativo em produção, as permissões passam pela Revisão do App;
     - como só a equipe do jornal gera o token, **confirmar na homologação** se basta o acesso padrão.
  4. **Token de Página:**
     - obtido com `GET /me/accounts`, a partir de um token de usuário de longa duração; os tokens de usuário de longa duração duram
       cerca de 60 dias;
     - conferir a expiração do token de Página no depurador de tokens da Meta;
     - avaliar um usuário do sistema do Business Manager para um token estável (não verificado nesta rodada).
  5. **Limites:** chamadas de Página com token de Página ficam em 4.800 × usuários engajados por 24 h. Os códigos de limite
     (4/17/32/613/80001) viram nova tentativa automática.

### Variáveis (projeto `jornalir-sistema`, Production; as duas primeiras configuradas em 02/12/2026)

| Variável | Valor | Observação |
| --- | --- | --- |
| `JORNALIR_FACEBOOK_PAGE_ID` | ID numérico da Página | |
| `JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN` | token de Página | marcar como **sensível** |
| `JORNALIR_SOCIAL_PUBLIC_SITE_URL` | `https://www.informativoregional.net` | **somente depois** da troca do DNS |
| `JORNALIR_META_GRAPH_VERSION` | opcional | padrão `v27.0` |

Projeto `jornalir` (portal): `NEXT_PUBLIC_SITE_URL=https://www.informativoregional.net` na troca do DNS.

## 7. Ativação (somente com autorização)

1. Aplicar `supabase/migrations/20261202200000_social_publications_facebook.sql`. A migration:
   - cria as tabelas, as RPCs e o job do pg_cron **desativado**;
   - estende a view.
   - Ela é reaplicável sem erro. Se for reaplicada depois da ativação, o job volta a ficar desativado.
2. Publicar o sistema e o portal com estes commits.
3. Configurar as variáveis da seção 6.
4. Trocar o DNS para o portal novo e definir `NEXT_PUBLIC_SITE_URL`.
5. Ligar a integração:

   ```sql
   update public.social_publication_settings set facebook_enabled = true;
   select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'social-publications-worker'), active := true);
   ```

6. Homologar com uma única matéria e "Compartilhar agora".
7. Conferir:
   - a postagem com o cartão;
   - o ID e o link no histórico;
   - a auditoria;
   - que salvar a matéria de novo não repete a postagem.
8. **Desligar a qualquer momento:** `facebook_enabled = false`. O worker para de reservar e o pg_cron para de chamar a Vercel. Os
   pedidos ficam guardados.

## 7A. Homologação antes da troca do DNS (publicada em 02/12/2026)

Enquanto o domínio oficial ainda aponta para o site atual, a matéria nova não tem endereço oficial próprio. A homologação usa o
endereço **da mesma matéria no site atual**, comprovado pelo sistema. Não se constroem endereços presumidos, e o endereço da
Vercel nunca é aceito.

- **Interface:** no editor, seção "Redes sociais", aparece só a opção "Agora (homologação)".
  - Campo "Endereço público desta matéria" com o botão "Conferir endereço".
  - "Compartilhar agora" só é liberado depois de o endereço ser conferido.
  - Há confirmação antes da postagem real.
- **Conferência (no servidor, antes de gravar e de novo antes de postar):**
  - endereço `https` num host da lista `homologation_hosts` (padrão: `www.informativoregional.net` e
    `informativoregional.net`);
  - resposta 200 sem redirecionamento;
  - `og:url` idêntico ao endereço;
  - `og:title` igual ao título da matéria;
  - nas matérias importadas, o número no fim do endereço igual ao do slug;
  - imagem acessível.
- **Proteções mantidas:**
  - a RPC recusa "ao publicar" e "programado" em homologação;
  - o endereço avulso só é aceito em homologação e em host autorizado;
  - a reserva do worker só pega pedidos manuais de homologação;
  - o pg_cron continua desligado;
  - permanecem a permissão `materias_publicar`, a idempotência, a proteção contra duplicidade, o estado incerto sem reenvio
    automático e a auditoria.
- **Limite conhecido:** o cartão será o do site atual (imagem 400×300 e descrição vazia). O Facebook pode exibi-lo como miniatura
  pequena. É esperado; o cartão definitivo vem com o portal novo após o DNS.
- **Desligar:**

  ```sql
  update public.social_publication_settings set facebook_homologation_enabled = false;
  ```

### Publicação de 02/12/2026

| Projeto | Novo deployment (produção) | Anterior (rollback) |
| --- | --- | --- |
| `jornalir-sistema` | `dpl_GFEPBRrNUW8GwNAAFVvQd7K5q1Ms` | `dpl_9NwunPpC1CNiYHvg3Qwoy5qmAeg8` |
| `jornalir` (portal) | `dpl_9FqS98j4yNQgSCogyg2HFwDVMY7J` | `dpl_F2mQ1ameMvEp8jo3XVn5EZ9vSBAG` |

- **Como foi publicado:** build local em Linux (contêiner `node:22-bookworm-slim`, commit `226f322e`) e `vercel deploy
  --prebuilt --prod --skip-domain`. Depois do teste, `vercel promote`.
  - Sem GitHub Actions, sem build remoto e sem deploy duplicado.
  - Os builds automáticos continuam ignorados.
- **Conferido:**
  - `controle.altnix.com.br/login` devolve 200;
  - `/api/cron/social-publications` sem autenticação devolve 401;
  - o portal devolve 200 e a matéria publica `og:image:width`/`og:image:height`.
- Informativo e Platform não foram tocados.

### Credenciais configuradas (02/12/2026)

- **Meta:**
  - aplicativo **Painel IR** (`2263500877749485`);
  - Página **Informativo Regional** (`266542863464089`);
  - token do tipo Página.
- **Conferido por leitura na Graph API, sem postar:**
  - o token pertence à Página e ao aplicativo acima;
  - `can_post = true`;
  - leitura de `published_posts` funciona (`pages_read_engagement`).
  - `pages_manage_posts` só se comprova na primeira postagem. O `debug_token` exige token de aplicativo, que não é guardado.
- **Vercel:** projeto `jornalir-sistema`, Production, equipe `suportealtnix-5004`:
  - `JORNALIR_FACEBOOK_PAGE_ID`;
  - `JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN` (sensível).
  - O valor não aparece em nenhum documento.
- **Cópia local:** `apps/sistema/.env.local` do checkout principal, ignorado pelo git.
- **Republicação (só o sistema):** `dpl_2bSw2ykg3xZ5LvUBCpbxi72RM6A2`, mesmo commit `226f322e`.
  - Rollback: `dpl_GFEPBRrNUW8GwNAAFVvQd7K5q1Ms`.
  - O portal não foi republicado.
- **Confirmação:** a rota do worker em produção respondeu `{"status":"ok","mode":"homologation"}`, com 0 pedidos e nenhuma postagem.
- **Expiração (ACOMPANHAR):** o token não tem expiração definida, mas o depurador da Meta indica que o **acesso aos dados expira em
  cerca de três meses** (por volta de 02/03/2027).
  - Antes disso, renovar o consentimento: gerar de novo o token pelo mesmo aplicativo e atualizar a variável na Vercel, com nova
    republicação do sistema.
  - Se o acesso expirar, as postagens falham com erro de autorização (`auth`), registrado no histórico, sem reenvio automático.

### Passos do proprietário para concluir a homologação

1. Gerar o token da Página no painel da Meta: aplicativo do portfólio, caso de uso "Gerenciar tudo na sua Página", permissões
   `pages_show_list`, `pages_read_engagement` e `pages_manage_posts`, token estendido e `me/accounts`.
2. Na Vercel, projeto `jornalir-sistema`, Settings → Environment Variables, somente Production:
   - `JORNALIR_FACEBOOK_PAGE_ID`;
   - `JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN`, marcada como **Sensitive**.
   - Não colar o token em conversas nem em arquivos.
3. Avisar. O sistema é republicado com o mesmo build, porque variáveis novas só valem em deploy novo.
4. O proprietário escolhe uma matéria publicada que exista no site atual e cola o endereço dela. Depois clica em "Conferir
   endereço" e em "Compartilhar agora".
5. Conferir:
   - a postagem na Página;
   - o ID e o link no histórico;
   - que um segundo envio pede confirmação de republicação.

## 7B. Texto opcional e endereço automático (03/12/2026 — SOMENTE LOCAL)

- **Texto:**
  - opcional e vazio por padrão;
  - vazio publica só o link com o cartão nativo (a Graph API recebe só `link`);
  - "Usar título e resumo" continua disponível;
  - limite de 5.000 caracteres.
- **Endereço:** nunca é digitado nem vem do navegador.
  - **Homologação:** a RPC usa `article_external_sources.source_url` (provider `informativo_regional_legacy`, gravado na
    importação), exige `https` e host em `homologation_hosts`. O painel mostra o endereço só para conferência visual.
    Antes de postar, o worker comprova a correspondência: 200 sem redirecionamento, `og:url` idêntico, título igual e
    número igual ao do slug.
  - **Após a troca do domínio:** o worker usa o endereço oficial do portal novo (`JORNALIR_SOCIAL_PUBLIC_SITE_URL` +
    slug).
  - **Matéria sem origem importada:** não pode ser compartilhada na homologação; o painel avisa.
  - **Título alterado no sistema novo:** se ficar diferente do título no site atual, a comprovação falha e o histórico
    mostra o motivo, sem postar.
- **Migration:** `20261203100000_social_publications_optional_text_auto_link.sql`.
  - Reaplicável; mesma assinatura e permissões da RPC; `p_link_override` ignorado.
  - **Aplicar ANTES do deploy do sistema** que contém este ajuste.
- **Testes:** `tests/security/social-publications-v2-assertions.sql` (15/15) e suítes de código (25/25).

## 8. Instagram (preparado, não implementado)

- **Estrutura pronta para outras redes:**
  - `SocialNetwork`, `SocialPublisher` e a coluna `network` (hoje com `CHECK network in ('facebook')`);
  - as RPCs, a reserva, o histórico e os estados da interface valem para qualquer rede.
- **Para acrescentar o Instagram:**
  - implementar outro `SocialPublisher`;
  - ampliar o `CHECK`;
  - reaproveitar a mesma fila e o mesmo worker.
- **Ficam para definição com a equipe:** carrossel, Stories, respostas privadas, página de link na bio e geração de artes.

## 9. Testes

- **`apps/sistema/test/social-publications.test.ts` (18/18), com respostas simuladas da Meta:**
  - publicação imediata;
  - re-scrape antes de publicar;
  - duplicidade (duas rodadas simultâneas publicam uma vez);
  - matéria não publicada ou com publicação futura;
  - domínio indisponível, com espera crescente e esgotamento;
  - autenticação, permissão, limite e falha temporária;
  - resposta incerta, incluindo tempo esgotado, 5xx e 2xx sem ID;
  - sanitização do token;
  - domínio oficial × Vercel × HTTP;
  - conferência pública (404, 301, `og:url` errado, imagem inacessível);
  - texto e Markdown;
  - as cinco situações;
  - disparo só na transição para publicada;
  - permissões e ausência de segredos nos componentes do navegador.
- **`tests/security/social-publications-assertions.sql` (37 verificações), num Postgres 18 descartável:**
  - o harness `tests/security/social-publications-harness.sql` simula Auth, Vault, pg_net e pg_cron;
  - cobre permissão, idempotência, concorrência, matéria não publicada, programada e arquivada;
  - cobre a chave desligada, o acionamento só com trabalho, a reserva atômica e a conclusão guardada;
  - cobre a republicação confirmada, o processamento interrompido que vira incerto, a nova tentativa com confirmação e a espera;
  - cobre a falha de autenticação, o cancelamento, a view com dimensões e os privilégios;
  - a migration foi reaplicada sem erro.
- **Suítes relacionadas:**
  - sistema: 83/83, com `tsc` limpo;
  - portal: 60/60, com `tsc` limpo.
- **Responsividade:**
  - preview local nas seis situações × 1.920, 1.366, 1.280, 1.024 e 390 px;
  - interações: aviso e remoção de Markdown, sugestão do texto, campo de data e hora, e a prévia acompanhando o texto.
  - O editor completo não abre no preview local, por um motivo anterior a esta mudança: editorias e mídias consultam o Supabase
    fictício. A seção foi validada numa rota temporária com a mesma estrutura de colunas da aba Publicação, removida depois.
