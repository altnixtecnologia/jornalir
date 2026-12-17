# Homologação — contratos e assinaturas eletrônicas (modelo de painel LED v4)

Data: 16/12/2026 · Branch `feat/brevo-migracao-20261212` · **Tudo local: sem push, deploy ou alteração do banco de produção** (as duas migrations abaixo estão preparadas, NÃO aplicadas).
Referência de teste: contratação do Maiquiu Cardoso (proposta `IR-PROP-2026-000006`, ainda em rascunho; nada enviado, cobrado ou ativado).

## 1. O que foi feito

| Item | Resultado |
|---|---|
| Modelo v4 (arquivo do proprietário, `docs/modelos-contrato/Modelo_Contrato_Publicidade_Painel_LED_v4.txt`) | Migration `20261216100000_contract_template_led_v4.sql`: nova versão (4) na **mesma família** (v1/v2/v3 intactas), **inativa**, sem aprovação jurídica, sem modo de teste. Texto idêntico ao arquivo, **18 variáveis** declaradas e resolvidas pelo sistema. Reversão em `supabase/rollback/`. |
| Renovação automática por prazo indeterminado + aviso de 0 dia | Migration `20261216110000_contract_terms_auto_renewal_indefinite.sql`: retira `not auto_renewal` da política dos **padrões** (multa ≤ 2% e juros ≤ 1% a.m. continuam) e ajusta o padrão futuro (renovação ligada, aviso 0). Código: a trava deixou de existir, `renewalRuleText` passou a dizer "por prazo indeterminado… na data solicitada". Snapshots e contratos existentes não mudam. Atenção: o padrão vale para **toda** nova contratação (qualquer canal); por contratação ainda dá para escolher "Desativada". |
| Assinaturas | Dois blocos **verticais em largura total**: CONTRATADA e, abaixo, CONTRATANTE, cada um com assinatura, carimbo eletrônico (nome, CPF, condição, e-mail, ID de autenticação, data/hora, IP quando autorizado, código) e QR. Sem testemunhas, sem linha manuscrita, sem carimbos lado a lado. Âncora do PDF ganhou `layout: "stacked"`; **documentos anteriores (âncora sem layout) continuam no layout antigo**. |
| Defeito corrigido | Negrito **no meio da linha** (`**9.5 Direito de arrependimento:** …`) saía com os asteriscos impressos; o gerador agora entende `**…**` em qualquer ponto. |
| Fonte | Corpo em 12 pt (mínimo); carimbos técnicos continuam em 8 pt (padrão anterior). |

## 2. Fluxo de homologação (10 etapas)

| # | Etapa | Situação |
|---|---|---|
| 1 | Geração com preenchimento automático | **Funciona** (testado com dados fictícios: sem pendência, 7 páginas). |
| 2 | Identidade visual, paginação, código | **Funciona**: logotipo, "Página X de Y" e código em todas as páginas. A **marca d'água** só entra no documento **concluído** (decisão de 03/12/2026), não na emissão. |
| 3 | Assinatura autenticada do representante | **Funciona** (nome digitado + declaração + senha reconfirmada; testes). Em produção já existe 1 representante ativo com PNG. |
| 4 | Link para o cliente | **Funciona** (convite por WhatsApp, válido 7 dias; modelo `convite_assinatura_ir` aprovado). Não enviado nesta homologação. |
| 5 | Código por e-mail | Código implementado (validade 20 min, bloqueio de 5). O e-mail depende do SMTP Brevo no Supabase Auth, **ainda em análise do suporte** (ticket 5729471): não foi enviado nada. |
| 6 | Assinaturas, rubricas e carimbos com evidências | **Funciona** (testado: dados reais de identificação, data/hora Brasília, IP só quando autorizado). Nada é inventado; campo ausente não é impresso. |
| 7 | PDF definitivo com QR e hash | **Funciona**; só é "concluído" quando **todas** as vagas assinam (registro de conclusão e marca d'água aparecem apenas nesse momento). |
| 8 | Envio do PDF assinado por e-mail, sem duplicidade | Código pronto (fila `contract_signature_delivery_outbox`, estados sent/failed/uncertain, sem reenvio automático de incerto), mas **DESLIGADO**: falta `SIGNATURE_DELIVERY_ENABLED=true` e **não existe job pg_cron** que chame `/api/cron/contract-signatures`. Sem isso o PDF fica só no sistema (cópia pode ser reenviada manualmente). Não foi ligado (exige decisão e cron novo). |
| 9 | Armazenamento protegido | Bucket privado; hash SHA-256 conferido antes de qualquer envio; sem link público ao PDF. |
| 10 | Verificação pública | **Funciona** sem dados pessoais: mostra só hash, data e se a rodada está **completa** ou ainda tem assinaturas pendentes (nunca apresenta parcial como completo). |

## 3. Cláusula 2 (parâmetros operacionais e comerciais)
Recebe automaticamente: serviço e modalidade, **descrição/escopo**, quantidade, valores unitário e total (com desconto/acréscimo quando houver), periodicidade, **vigência**, **local**, **condições adicionais**, renovação e encerramento. **Lacuna:** duração da inserção, frequência (inserções por hora/dia), faixa de horário e formato do material **não são campos estruturados**; só entram se o operador os escrever em "Descrição" ou "Condições adicionais" (a cláusula 1.1 e a 6.1 do modelo remetem à cláusula 2 para isso). Sugestão: campos próprios no serviço de painel LED (decisão do proprietário).

## 4. Situação para o teste do Maiquiu (consulta somente leitura)
Representante legal ativo com assinatura PNG: **sim**. Modelos ativos: **0** (v4 ainda não existe em produção). Proposta: **rascunho**. Para seguir, após autorização: aplicar as 2 migrations, aprovar juridicamente e ativar/liberar a v4 pelo fluxo oficial, aprovar a proposta, converter em venda, emitir, assinar a empresa e enviar o convite (primeiro teste com e-mail/WhatsApp do próprio proprietário).

## 5. Testes
`tsc` limpo; testes novos (modelo v4: 5; layout empilhado/compatibilidade: 2; condições: atualizados); suíte completa 1.362 testes, 1.356 aprovados; as 4 falhas são anteriores e alheias (recebíveis, `window.confirm`, diálogo, modal de usuários). Conferência visual do PDF (emitido e concluído) feita nas páginas 1, 4 e 7.

## 6. Pendências de decisão
Revisão e aprovação jurídica da v4 · aceite expresso da renovação automática (a cláusula 8.1 é condicional: avaliar se o contrato precisa de destaque/aceite próprio) · campos estruturados do painel LED · ligar entrega final por e-mail (variável + cron) · aplicar as migrations e publicar.
