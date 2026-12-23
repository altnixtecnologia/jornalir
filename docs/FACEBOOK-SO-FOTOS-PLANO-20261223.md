# Facebook "só fotos" (1 foto / várias fotos) — plano de 23/12/2026

Pedido do proprietário: artes de Natal publicadas no portal, no Instagram e no Facebook. No Facebook, publicar **só a imagem**, sem link e sem texto,
na hora ou programado, **sem apontar para o site novo** (DNS ainda não trocado).

## Modos no painel do Facebook (chave)
1. **Matéria normal** (padrão): como hoje (link com cartão; em homologação só "Compartilhar agora").
2. **1 foto**: publica a foto escolhida (capa por padrão) como post de foto na Página.
3. **Várias fotos**: publica as fotos selecionadas (na ordem da matéria) como um único post com várias fotos.
Legenda opcional (vazia por padrão). Sem link. Vale para "Compartilhar agora" e "Programar".

## Mudanças previstas (nada publicado/aplicado ainda)
- Banco (migration nova, só com autorização): `social_publications.preview.kind = 'photos'` + seleção de mídias; `request_social_publication`
  aceita esse tipo sem exigir endereço antigo (homologação) e permite programar; `claim_social_publications` entrega esses pedidos quando vencidos.
- Servidor: `SocialPublisher.publishPhotos` (Graph `/{page}/photos` com `url`; várias: fotos não publicadas + `/feed` com `attached_media`),
  mesmas proteções (incerto nunca reenvia; tentativas limitadas). Imagens por URL pública temporária (mesmo mecanismo do Instagram).
- Painel: chave de 3 modos, seleção de fotos, legenda opcional, mensagens claras. Modo normal continua bloqueado até o DNS.

## Decisões do proprietário necessárias antes de aplicar
- `facebook_enabled = true` e job `social-publications-worker` ativo (hoje desligados). O modo normal ficaria travado por código até a troca do DNS.
