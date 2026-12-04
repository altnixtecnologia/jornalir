# Plano: domínio próprio para o bucket público de imagens (R2) — 04/12/2026

**Somente planejamento.** Nenhuma alteração de DNS, R2, Vercel ou variáveis foi feita.

## 1. Situação atual (verificada)

- Imagens, PDFs das edições e APKs são servidos pelo endereço de desenvolvimento `pub-3d61ff8f….r2.dev`. Pela
  documentação da Cloudflare, esse endereço:
  - tem limite de taxa;
  - não passa pelo cache da CDN;
  - não é recomendado para produção.

  A medição do módulo 2 mostrou que o legado não tinha Cache-Control e que cada visita repetia as consultas ao R2.
- O DNS de `informativoregional.net` está na **name-services.com (eNom)**, não na Cloudflare (consulta NS pública,
  04/12/2026).
- Um domínio próprio no R2 (Custom Domain) exige que a zona esteja **na mesma conta Cloudflare**. A configuração parcial
  por CNAME só existe em planos pagos (Business ou superior). Zona só de subdomínio também é recurso pago.
- `R2_PUBLIC_BASE_URL` é usado em:
  - `mediaStorage.r2.ts`: grava `public_url` no banco;
  - `media-proxy` (trava por **prefixo exato**);
  - Instagram (render e runner);
  - `editionArchive.r2.ts` (PDF, com `R2_EDITIONS_PUBLIC_BASE_URL` opcional);
  - importador do legado e scripts `r2-webp-optimize`.
- Link fixo do APK no portal: `NotificationEnvironmentSettings.tsx`.

## 2. Opções de domínio

| Opção | Requisito | Impacto |
|---|---|---|
| A. Mover o DNS de `informativoregional.net` para a Cloudflare (plano gratuito) e usar `img.informativoregional.net` | Trocar nameservers na eNom e recriar **todos** os registros antes (site na Vercel, e-mail/MX, SPF/DKIM/DMARC, verificações Meta/Google) | Maior: mexe no domínio principal. Exige inventário completo e janela combinada. |
| B. Usar outro domínio do proprietário que **já** esteja na Cloudflare | Confirmar na conta Cloudflare (não verificado daqui) | Menor: não mexe no domínio do portal. Imagens sairiam em outro domínio (aceitável para CDN). |
| C. Manter `r2.dev` | Nenhum | Sem cache de CDN; limite de taxa permanece. |

Recomendação: **B** se houver domínio adequado já na Cloudflare; senão **A**, em etapa própria e com inventário de DNS
aprovado.

## 3. Cache da CDN

- Com domínio próprio, o cache da Cloudflare atende as imagens: extensões como webp, jpg, png e pdf entram em cache por
  padrão.
- Respeita o `Cache-Control` do objeto:
  - objetos novos já gravam `public, max-age=31536000, immutable`, porque as chaves são únicas (UUID);
  - o legado sem cabeçalho receberia o TTL padrão da borda. Uma Cache Rule pode definir o TTL do hostname inteiro.
- Acerto no cache **não** consulta o R2, o que reduz as operações classe B (leitura).

## 4. Custos e limites (documentação pública; reconferir na implantação)

- R2: saída (egress) gratuita.
- Armazenamento: 10 GB grátis e US$ 0,015/GB-mês depois.
- Classe A (gravação): 1 milhão/mês grátis.
- Classe B (leitura): 10 milhões/mês grátis.
- O cache da CDN é gratuito no plano Free. Custom Domain no R2 não tem custo adicional.
- Medição real do módulo 2: na segunda visita à matéria do PROERD, as consultas ao R2 caíram de 127 para 19. Com CDN,
  as restantes tendem a ser acertos de cache (**estimativa**).

## 5. Compatibilidade com URLs existentes

- As URLs `r2.dev` gravadas em `media_assets.public_url`, `articles`, edições e publicações sociais **continuam
  funcionando**: o mesmo bucket responde nos dois endereços. Nada precisa ser reescrito para o domínio entrar no ar.
- Pontos que precisam aceitar **os dois** hosts durante a migração:
  - `media-proxy`: hoje aceita só o prefixo atual. Trocar a variável sem lista de hosts quebraria a edição de fotos
    antigas;
  - qualquer validação de host no portal e no Instagram.
- Regravar URLs antigas no banco é opcional e fica para depois, por lotes auditáveis. A alternativa é reescrever o host
  na exibição (função única no portal), o que dispensa alterar dados.

## 6. PDFs das edições

- Mesmo bucket e mesmas chaves. O PDF passa a ter cache de CDN e suporte a `Range`, já que o R2 atende requisições
  parciais.
- `R2_EDITIONS_PUBLIC_BASE_URL` permite migrar os PDFs separadamente, como primeira ou última etapa.
- Não mover nem apagar objetos.

## 7. Instagram e Facebook

- A Meta busca as imagens por URL pública. Um domínio próprio com HTTPS da Cloudflare é aceito.
- O compartilhamento de link do Facebook usa a `og:image` do portal.
- Antes de virar a chave:
  - testar com o depurador de compartilhamento da Meta;
  - testar com uma publicação de homologação, que exige autorização;
  - garantir que a borda não bloqueie robôs: o Bot Fight Mode da Cloudflare pode barrar o `facebookexternalhit`, então
    deve ficar desligado ou com exceção para esse hostname.

## 8. Migração gradual

1. Configurar o domínio no bucket, com o `r2.dev` ainda ativo, e conferir HTTPS e cache (HIT/MISS) com um objeto de teste.
2. Fazer o código aceitar os dois hosts no `media-proxy`, nas validações e no Instagram. Publicar o sistema.
3. Trocar `R2_PUBLIC_BASE_URL` (sistema) para o novo host: **só novos uploads** passam a usar o domínio.
4. Portal: reescrever na exibição o host `r2.dev` para o domínio próprio, atrás de uma variável liga/desliga.
5. Observar 1 a 2 semanas. Medir taxa de acerto de cache, operações classe B e erros.
6. Opcional e separado: regravar URLs antigas no banco por lotes, com backup. Atualizar o link fixo do APK.
7. Só no fim, e com aprovação, avaliar desativar o `r2.dev`. Clientes antigos e APKs em campo podem depender dele, então
   o endereço deve continuar ligado indefinidamente se houver dúvida.

## 9. Rollback

- Passos 3 e 4: voltar a variável e desligar a reescrita. Os objetos são os mesmos e as URLs `r2.dev` continuam válidas.
- URLs novas gravadas com o domínio próprio continuam funcionando enquanto o domínio existir. Por isso o domínio
  **não** deve ser removido depois de usado, e o `r2.dev` permanece ativo durante toda a migração.

## 10. Decisão do proprietário (04/12/2026)

- **Adiado** até a preparação da entrada definitiva do portal em `informativoregional.net`. Até lá:
  - `r2.dev` preservado;
  - sem DNS;
  - sem subdomínio provisório;
  - sem mudança no bucket;
  - sem reprocessar o acervo.
- Domínio a avaliar na entrada definitiva: **`midias.informativoregional.net`** (opção A, que exige a zona na Cloudflare).
- Já preparado no código, sem efeito hoje: `R2_PUBLIC_BASE_URL_ALIASES` e verificação por origem exata no `media-proxy`
  (`lib/editorial/r2PublicBases.ts`). Na virada:
  - `R2_PUBLIC_BASE_URL` passa a ser o novo domínio;
  - o `r2.dev` entra em `R2_PUBLIC_BASE_URL_ALIASES`;
  - nada é regravado.
