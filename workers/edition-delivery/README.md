# Entrega direta do Jornal Online

Preparação local; não é autorização para criar Worker, domínio, DNS ou deploy.

## Bindings e variáveis

- `EDITIONS`: binding do bucket R2 privado já existente.
- `SUPABASE_URL`: URL do projeto Jornal IR.
- `SUPABASE_ANON_KEY`: segredo/publishable key com somente a leitura pública já permitida por RLS; cadastrar como secret,
  nunca no arquivo versionado.
- `ALLOWED_ORIGINS`: origens exatas separadas por vírgula.
- `DELIVERY_ENABLED`: começar em `false`; kill switch independente.
- `ADMIN_DELIVERY_ENABLED`: captura visual administrativa direta, também começa em `false` e é independente do portal.
- `ADMIN_DELIVERY_SECRET`: segredo de pelo menos 32 caracteres, igual em Worker e IR Controle; deriva a chave AES-GCM
  da capacidade administrativa autenticada/criptografada. Cadastrar como secret.
- `ADMIN_TOKEN_MAX_TTL_SECONDS`: teto aceito para a URL administrativa (padrão e máximo operacional: 3600 s).
- `MAX_RANGE_BYTES`: padrão 2 MiB.
- `RATE_LIMITER`: binding obrigatório em produção; o exemplo usa 120 unidades/minuto/IP por localidade, com PDF valendo
  2 e capa 1. O limite nativo é aproximado e por localidade, portanto complementa — não substitui — regras WAF/analytics.
- `RATE_LIMITER_REQUIRED=true`: falha fechado se o binding não estiver disponível; manter `false` apenas nos mocks locais.

O IR Controle precisa de `EDITION_ASSET_BASE_URL`, `EDITION_ADMIN_DELIVERY_SECRET` e, normalmente,
`EDITION_ADMIN_VERCEL_PROXY_ENABLED=false`. A rota autenticada emite apenas uma capacidade temporária; o PDF.js fala
com o Worker/R2. O proxy pesado só volta com a flag explícita, nunca por falha do Worker.

## Ordem de homologação futura

1. conferir plano/cotas existentes e o bucket correto; não criar conta nem habilitar cobrança automaticamente;
2. copiar `wrangler.example.jsonc` para configuração local não sensível e preencher apenas identificadores;
3. cadastrar `SUPABASE_ANON_KEY` por secret e manter `DELIVERY_ENABLED=false`;
4. executar os testes com R2/Supabase simulados; depois smoke por URL temporária com uma edição liberada e uma retirada;
5. configurar CORS para portal e IR Controle, rate limit, regras de abuso e domínio; medir Range, 304 e retirada antes
   de apontar `EDITION_ASSET_BASE_URL`;
6. ativar Worker e portal em janela controlada; manter `EDITION_VERCEL_PROXY_ENABLED=false`;
7. observar requisições, operações R2, 429 e bytes; rollback = `DELIVERY_ENABLED=false` e
   `JORNAL_ONLINE_ENABLED=false`, sem afetar o restante do portal.

O handler transmite `ReadableStream`; não carrega o PDF inteiro na memória. A autorização pública é consultada antes
de cada leitura e não é cacheada, para que `active=false` interrompa o arquivo sem aguardar TTL. GET/Range comum usa
uma única operação R2; HEAD adicional ocorre apenas em HEAD, validação condicional ou Range inválido.

O acervo histórico ainda no Google Drive não passa pelo Worker nem pela Vercel: a página de leitura incorpora o preview
oficial do Drive somente após o clique do leitor. A rota Vercel antiga permanece como contingência manual, com
`JORNAL_ONLINE_LEGACY_DRIVE_PROXY_ENABLED=false` por padrão, streaming e sem retry automático.
