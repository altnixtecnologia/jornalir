# Registros financeiros candidatos a "teste" — lista para aprovação (28/11/2026)

Levantamento **somente leitura**. Nada foi alterado, cancelado, baixado ou excluído. A classificação (marcação, nunca exclusão) só ocorre após aprovação expressa desta lista. Sem dados pessoais: só identificadores e atributos financeiros.

## Jornal IR (`site-system-ir`) — mecanismo disponível
Colunas `receivables.report_excluded_at/_by/_reason` (migration `20261127150000`): marcam o título fora de relatórios, preservando o histórico.

| Tipo | ID | Situação | Valor | Data | Observação |
|---|---|---|---|---|---|
| Recebível | `adc14e35-8c5c-4fc7-8151-033ec3966582` | paid, 1 recibo | R$ 5,00 | venc. 14/10/2026 | cobrança real de teste (Asaas produção); não classificado |
| Cobrança Pix | `0b582dbe-c8b9-422b-b34e-25bac1fc9445` | cancelled | R$ 5,00 | 13/10/2026 | mesmo recebível |
| Cobrança Pix | `a1a7c6ba-1bc7-41c9-aba8-5b1482b5d9c8` | paid | R$ 5,00 | 13/10/2026 | mesmo recebível |

## Informativo (`altnix-informativo`) — tenant principal, **financeiro legado congelado**
13 faturas e 4 pagamentos. Todos no tenant `00000000-0000-0000-0000-000000000001`. Esta base não tem coluna de classificação; a marcação só pode ocorrer por mecanismo aprovado (o congelamento bloqueia alteração direta).

| Faturas | Status | Observação |
|---|---|---|
| `7f8c472d-ee34-4e11-a38d-9848209bb871` (MAN-…910) | paid, ajuste manual R$ 111,00 | confirmar se é ajuste real ou de teste |
| `b736f266-0a54-402b-bb14-665369060019` (MAN-…719) | paid, Pix R$ 5,00 | teste (valor simbólico) |
| `cf94e297-59bc-4f14-868a-129cdcf2d5fd` (REC-202608-1E258B) | paid, cartão R$ 5,00 | teste |
| `7e109b71-beae-4c24-b2c5-25aab44d1ed2` (REC-202607-D2E482) | void, Pix cancelado R$ 5,00 | teste |
| `48d37f7e-…` (REC-202607-782560), `83243bd0-…` (REC-202608-782560) | void, sem pagamento | assinatura de teste encerrada |
| `fd76b156-…` (202608), `eb43da7b-…` (202609), `b222c286-…` (202610), `9512e366-…` (202611) — todas REC-…-D2E482 | overdue, sem pagamento | série mensal da assinatura de teste D2E482 |
| `61d165b5-…` (202609), `f8ed4ce6-…` (202610), `ef74461e-…` (202611) — todas REC-…-1E258B | overdue, sem pagamento | série mensal da assinatura de teste 1E258B |

**Decisão do proprietário:** confirmar que as séries D2E482 e 1E258B (7 faturas vencidas) são de teste e se devem sair de relatórios/inadimplência; confirmar o ajuste manual de R$ 111,00; escolher o mecanismo de marcação no Informativo.
