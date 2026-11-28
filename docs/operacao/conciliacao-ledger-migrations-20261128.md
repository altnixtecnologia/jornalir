# Conciliação somente leitura do ledger de migrations (28/11/2026)

Método: leitura de `supabase_migrations.schema_migrations` (colunas `version`, `name` e `statements`) nos dois bancos de produção e comparação do SQL normalizado (sem comentários, espaços e caixa) com os arquivos locais. **Nada foi executado, reparado ou aplicado.** Não usar `supabase db push` enquanto os nomes divergirem: ele tentaria reaplicar arquivos cujo conteúdo já está em produção.

## Jornal IR (`iqnzrpdccecgalqboeyf`) — 13 arquivos locais sem a mesma versão no ledger
| Arquivo local | Situação | Versão no ledger |
|---|---|---|
| `20261117221000_articles_admin_edition_order` | já aplicado (SQL idêntico) | `20261117221532` |
| `20261117223000_articles_edition_sort_cache` | já aplicado (SQL idêntico) | `20261117221703` |
| `20261117224000_remove_unneeded_edition_sort_view` | já aplicado (SQL idêntico; a view não existe) | `20261117221814` |
| `20261117224800_editorial_related_select_rls_initplan` | já aplicado (SQL idêntico) | `20261117225015` |
| `20261122340400` … `20261122341000` (7 arquivos NFS-e) | já aplicados (SQL idêntico; trigger `nfse_queue_delivery_on_authorization` ativo) | `20261114195153`, `…159`, `…206`, `…227`, `…233`, `…240`, `20261116011525` |
| `20261117193000_article_original_source_url` | aplicado sob o mesmo nome; **o SQL local difere** (o arquivo local tem `do $ begin`, sintaxe inválida; a versão do ledger é a corrigida) | `20261117192126` |
| `20261117224700_articles_select_rls_initplan` | efeito presente (política com initplan); o ledger registra com outro nome | `20261117224922` (`articles_select_staff_initplan_20261117`), conferir o SQL |

**Nenhuma migration do Jornal está genuinamente faltando.** As 6 aplicadas em 28/11 (`20261127150000`, `…170000`, `…190000`, `…200000`, `20261128090000`, `20261128100000`) constam no ledger.

Versões só no ledger sem arquivo local: `20261020220000`, `20261020230000`, `20261020231500`, `20261020232000` (push/agenda/releases do staff) e `20261110235900` (security postdeploy) — vieram de outra linha de trabalho e não têm arquivo neste repositório.

## Informativo (`vzrywxsslnrusiucshva`) — 14 arquivos locais sem a mesma versão
| Situação | Arquivos (versão local → versão no ledger) |
|---|---|
| já aplicados (SQL idêntico) | `20261011193000→20261011205509`, `20261012034012→20261012104848`, `20261012150000→20261013001738`, `20261026130000→20261026124940`, `20261116164000→20261116163737`, `20261120230349→20261121121407`, `20261121125325→20261121125450`, `20261122230928→20261122231110`, `20261125120000→20261126155357`, `20261125130000→20261126155415`, `20261125140000→20261126155443`, `20261125150000→20261126155406` |
| aplicado sob o mesmo nome, SQL difere | `20261122232201_add_authorize_adb_host_command` → `20261122232355` (objeto presente; comparar o texto antes de reparar) |
| **genuinamente ausente** | `20261012150100_schedule_presentation_readings_monitor` |

## Defeitos que impedem reaplicar a história do zero (não afetam a produção)
`20261117193000` (sintaxe), `20261122340300` (exige dados reais de produção) e uma política histórica que referencia `staff_can_module_action` antes da função existir (Jornal); `20261124130635` exige o contrato real do Informativo Regional (Informativo). Migrations aplicadas não foram editadas.

## Como conciliar (NÃO executado; exige aprovação)
Preferível, sem escrita em produção: renomear no repositório os arquivos locais para as versões que constam no ledger (tabelas acima), mantendo o conteúdo; para `20261117193000` e `20261122232201`, trazer do ledger o SQL aplicado. Alternativa: `supabase migration repair --status applied <versão-local>` por versão, escrevendo linhas no ledger (só com aprovação e conferência de cada uma). Nunca `db push` antes disso.

## Avaliação de `20261012150100_schedule_presentation_readings_monitor` (não aplicada)
- Estado real: a fundação existe (`screen_presentation_readings`, `presentation_monitor_activation` ativada em 13/10/2026 00:17 UTC, 12 leituras em 13/10 e nenhuma desde então); a Vault já tem `presentation_readings_monitor_url` e `_secret`; o job **nunca existiu** no histórico do `cron.job`. Portanto **não** tem relação com o silêncio do Telegram do monitor de telas (esse job é outro, `screen-connectivity-monitor`).
- O que ativaria: um cron de 5 min (288 chamadas/dia à Vercel) que, a cada execução, gera as leituras diárias (`ensure_screen_presentation_readings`) e **envia alertas Telegram de apresentação não apurada** — comportamento de produto novo, usando o mesmo bot.
- Recomendação: **não aplicar agora.** Se o proprietário quiser a funcionalidade, aplicar com proteção de consumo no SQL (só chamar a rota quando houver leitura pendente vencida) e frequência de 15 min, depois de decidir se quer esses alertas.
