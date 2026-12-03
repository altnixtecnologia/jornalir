# Compartilhamento de matérias no Instagram — primeira versão (03/12/2026)

Situação: implementado **somente localmente**, na branch `fix/perfil-mostrar-senha-20261202`.
- Não houve push, deploy, migration em produção nem postagem real.
- O compartilhamento do Facebook, homologado, não foi alterado. As funções dele foram comparadas byte a byte antes e
  depois da migration do Instagram.
- O commit `913b6807` (alertas de credenciais) foi preservado.

## 1. O que o operador faz

Na seção **Redes sociais** do editor (aba Publicação), abaixo do Facebook, fica o bloco **Instagram**. O operador confere
e clica em **Compartilhar agora**. Não precisa baixar imagens, montar colagens, copiar textos nem abrir o Instagram.

- **Legenda automática:**
  - título em caixa alta, subtítulo (se houver) e texto da matéria, em texto simples (sem Markdown, HTML ou endereços);
  - editar é opcional; "Restaurar legenda automática" desfaz edições;
  - limite oficial de 2.200 caracteres; se passar, o texto é reduzido por **parágrafos inteiros** e, se preciso, por
    **frases inteiras**, terminando com "Continue lendo no portal Informativo Regional.";
  - nada é inventado.
- **Prévia dos quadros:** usa as próprias fotos, com o mesmo encaixe da geração. Mostra a numeração, as colagens e o
  resumo (por exemplo, "30 fotos · 10 individuais + 10 colagens duplas").
- **Seleção de fotografias** (atualizado em 03/12/2026, substitui a confirmação do excedente):
  - todas as fotos da matéria aparecem com marcação; a **capa é obrigatória** (marcada e travada);
  - inicialmente ficam marcadas as **40 primeiras** (todas, se houver até 40). Acima de 40, o operador troca
    desmarcando e marcando outras. Ao atingir 40, as demais ficam indisponíveis até que se desmarque alguma;
  - a seleção manual também vale para matérias com poucas fotos; há atalhos para "Selecionar as 40 primeiras" (ou
    "Selecionar todas") e "Só a capa";
  - a prévia e a quantidade de quadros acompanham a seleção, sempre na ordem da matéria (não na ordem do clique);
  - o servidor valida a seleção: só fotos da matéria, sem repetição, de 1 a 40 e com a capa. A seleção fica gravada no
    pedido (`preview.selectedMediaIds`), e o worker usa exatamente essas fotos em todas as etapas, nas retomadas após
    interrupção e em "Tentar novamente";
  - nada é descartado em silêncio e não se cria segunda publicação.
- **Controle:**
  - histórico próprio do Instagram;
  - "Tentar novamente" para falhas;
  - "Situação incerta" exige conferência antes de repetir;
  - republicar exige confirmação.

## 2. Fotografias

- **Origem:** só as fotos da matéria (as selecionadas). A **capa** vem sempre primeiro: quadro individual até 39 fotos;
  com 40, fica na parte superior da primeira colagem. A galeria vem na ordem cadastrada; a capa repetida na galeria
  não é duplicada.
- **Formato:** 1080 × 1350 (4:5), JPEG sRGB, qualidade 88.
- **Sem cortes:** cada foto é encaixada inteira sobre fundo branco liso, o que evita cortar pessoas.
- **Sem alterações de conteúdo:** nenhum texto, logotipo, filtro ou recurso de IA. Os arquivos originais do portal não
  são alterados.
- **Plano de quadros:** o carrossel oficial aceita até 20 itens.

  | Fotos | Quadros |
  | --- | --- |
  | 1 | foto única |
  | 2 a 20 | todas individuais |
  | 21 | 19 individuais + 1 colagem dupla |
  | 25 | 15 + 5 |
  | 30 | 10 + 10 |
  | 39 | capa + 19 colagens |
  | 40 | 20 colagens duplas; a capa fica na parte superior da primeira |
  | mais de 40 | seleção de até 40 (inicialmente as 40 primeiras), com o mesmo plano |

- **Colagem dupla:** uma foto acima da outra, com 1080 × 675 cada, inteiras.

## 3. Integração e consumo

- **API oficial** ("Instagram API with Facebook Login", `graph.facebook.com`), conferida na documentação da Meta em
  02/12/2026:
  - contêiner por imagem (`is_carousel_item`), depois `media_type=CAROUSEL` + `children` + `caption`;
  - em seguida, `media_publish`;
  - para uma foto só: um contêiner com `image_url` + `caption`.
- **Limites oficiais:** só JPEG, até 8 MB, proporção de 4:5 a 1,91:1, carrossel até 20, legenda até 2.200 caracteres.
  O limite diário de publicações pela API é de 50 por 24 h segundo as páginas de referência; o guia ainda cita 100.
- **Situação do contêiner:** espera curta e limitada (até 6 consultas, a cada 3 s) antes de publicar. Não há consulta
  permanente.
- **Imagens geradas só ao compartilhar:** nada é processado ao navegar, e a prévia usa as fotos originais.
  - **Armazenamento:** prefixo temporário `social-temp/instagram/<pedido>/` no bucket público das mídias (R2), porque a
    Meta baixa a imagem do endereço.
  - **Reaproveitamento:** cada arquivo é nomeado pelo hash das fotos do quadro, então uma nova tentativa reaproveita o
    que já foi gerado.
  - **Limpeza:** os arquivos são apagados após a publicação.
  - **Recomendação** (proprietário, no painel da Cloudflare): regra de ciclo de vida do R2 para expirar
    `social-temp/` após 2 dias, cobrindo pedidos que falharam e não foram repetidos.
- **Reaproveitado:** tabela `social_publications` (histórico, duplicidade por matéria + rede, finalização, auditoria,
  estado incerto), permissão "Publicar e agendar matérias", tratamento de erros da Meta, sanitização de tokens e aviso
  de credencial recusada.
- **Separado do Facebook:** RPCs próprias (`request_instagram_publication`, `retry_instagram_publication`,
  `claim_instagram_publications`), worker e runner próprios, e chave `instagram_enabled` (padrão desligada). Sem pg_cron:
  só "Compartilhar agora".
- **Desempenho:** a geração de 20 quadros leva cerca de 3 s. O envio roda dentro da própria ação, com limite de 60 s na
  página do editor.

## 4. Canal de transmissão

Não há API oficial para canais de transmissão do Instagram (nada consta no índice da documentação da Meta em
02/12/2026). Fica só como possibilidade futura, sem automação de navegador nem API não oficial.

## 5. Ação do proprietário (Meta)

> **Atualização de 03/12/2026 — autorização concluída e validada (só leituras, nada publicado):**
>
> - **Conta:** `17841416342007455` = **@jornal.informativoregional** ("Jornal Informativo Regional"), com o aplicativo
>   Painel IR (configuração `1495943622510664`).
> - **Token:** usuário do sistema do Meta ("Painel IR System User", prefixo `EA`).
>   - Aceito em `graph.facebook.com`, que é a API usada pela implementação. Não é aceito em `graph.instagram.com`.
>   - Nenhuma troca de API foi necessária.
>   - Variável própria `JORNALIR_INSTAGRAM_ACCESS_TOKEN`; o token do Facebook não foi alterado.
> - **Permissões efetivas:** `instagram_basic` e `instagram_content_publish`.
>   - Também concedidas, sem uso: `instagram_manage_comments` e `instagram_manage_messages`. Recomenda-se retirá-las do
>     usuário do sistema (menor privilégio).
> - **Cota medida** (`content_publishing_limit`): 0 de **100** publicações por 24 h.
>   - O sistema passa a ler a cota no momento de compartilhar, antes de gerar as imagens. Cota esgotada ou credencial
>     recusada param cedo, sem gerar arquivos.
> - **Validade:** informada como sem expiração. O `debug_token` da Meta exige o token do aplicativo, então não foi
>   possível confirmar.
>   - Registrada nos alertas de credenciais sem datas (nada inventado): sem aviso de vencimento.
>   - A recusa antecipada (autenticação ou permissão) gera aviso imediato pelo Telegram: "🚫 INSTAGRAM — AUTORIZAÇÃO
>     RECUSADA … ao perfil @jornal.informativoregional".
>   - Se a Meta indicar datas, preencher em Configurações › Validade das credenciais.
> - **Código do sistema com o token real:** leitura da configuração e da cota com resultado `ok`.
>
> O texto abaixo era a orientação anterior, mantida para referência.


A Página respondeu à consulta `instagram_business_account` sem conta vinculada. Isso indica uma de duas situações:
- o Instagram profissional ainda não está ligado à Página Informativo Regional; ou
- o token atual (só permissões de Página) não tem `instagram_basic`.

Para ativar:
1. **Instagram profissional:** no aplicativo Instagram, conferir que a conta é profissional (Empresa ou Criador). No Meta
   Business Suite, ir em Configurações › Contas › Contas do Instagram e ligar a conta à Página Informativo Regional.
2. **Aplicativo Painel IR:** em developers.facebook.com, acrescentar o caso de uso de Instagram (API com Login do
   Facebook), com as permissões `instagram_basic` e `instagram_content_publish`. As de Página já existentes continuam:
   `pages_show_list`, `pages_read_engagement` e `pages_manage_posts`.
3. **Novo token:** gerar no Explorer, com todas as permissões acima, estender e obter o token da Página em
   `me/accounts`, como da primeira vez. O mesmo token serve ao Facebook e ao Instagram. Ao trocá-lo, atualizar
   `JORNALIR_FACEBOOK_PAGE_ACCESS_TOKEN` e registrar a renovação em Configurações › Credenciais.
4. **ID da conta:** consultar `GET /266542863464089?fields=instagram_business_account` (eu posso fazer essa leitura). O
   `id` devolvido vira `JORNALIR_INSTAGRAM_USER_ID` (Production) no `jornalir-sistema`.
   - Opcional: `JORNALIR_INSTAGRAM_ACCESS_TOKEN`, se preferir um token separado (Sensitive).

## 6. Ativação (somente com autorização)

1. Aplicar `supabase/migrations/20261204100000_social_publications_instagram.sql`. Ela é reaplicável e não altera nenhuma
   função do Facebook.
2. Configurar as variáveis da seção 5 e publicar o sistema.
3. Ligar a chave:

   ```sql
   update public.social_publication_settings set instagram_enabled = true;
   ```

4. Homologar a lista abaixo. Desligar a qualquer momento com `instagram_enabled = false`.

## 7. Homologação

| Cenário | Local (sem Meta) | Real (proprietário) |
| --- | --- | --- |
| 1 foto | foto única 1080 × 1350 JPEG; foto inteira, sem corte | pendente |
| Várias fotos (6) | 6 quadros individuais; proporções 16:9, 3:4, 1:1, 4:3, 3:1 sem corte | pendente |
| 20 fotos | 20 quadros individuais (limite do carrossel); cerca de 3 s | pendente |
| 30 fotos | 10 individuais + 10 colagens duplas; ordem preservada; sem corte | pendente |
| 40 fotos | 20 colagens duplas, capa em cima na primeira (simulação em etapas) | pendente |
| Mais de 40 (seleção) | 45 fotos com seleção trocada: exatamente as escolhidas, na ordem da matéria, inclusive após queda e nova tentativa | pendente |
| Texto acima do limite | legenda reduzida a 2.131–2.187 caracteres, parágrafos e frases inteiros e continuação | pendente |

- **Verificação local:** a conferência automática de corte mede, em cada quadro, a área ocupada por cada foto e compara
  com o encaixe inteiro esperado (±3 px). Resultado: 0 problemas em todos os cenários.
- **Interface:** conferida com 30 e 42 fotos, em computador e celular.

## 8. Testes

- `apps/sistema/test/instagram-share.test.ts` (14), cobrindo:
  - ordem das fotos e plano de quadros;
  - legenda;
  - API simulada: foto única, carrossel, falhas e incerto, limite de 20, token fora das mensagens;
  - worker: publica e limpa, reaproveita, excedente, falha de imagem, incerto, sem fotos;
  - estrutura.
- `tests/security/social-publications-instagram-assertions.sql` (21, banco descartável), cobrindo:
  - funções do Facebook idênticas;
  - chave desligada;
  - pedido manual, idempotência, ativo duplicado, legenda acima de 2.200, matéria não publicada, permissão;
  - reservas separadas por rede;
  - publicado com link, republicação confirmada, incerto exige confirmação;
  - privilégios.
- Regressão do Facebook: suítes de código 25/25 e suíte SQL v2 15/15, com a migration do Instagram aplicada; `tsc` limpo.

## 9. Fora do escopo

Chatbot, Direct, comentário automático, página na bio, publicação programada ou "ao publicar" no Instagram, Reels/vídeo
e Stories.
