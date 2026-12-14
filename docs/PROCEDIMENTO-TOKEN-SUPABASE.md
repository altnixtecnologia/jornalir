# Procedimento: SUPABASE_ACCESS_TOKEN no cofre DPAPI (14/12/2026)

Objetivo: substituir o token exposto em 14/12 por um novo, guardado só no cofre DPAPI local, sem exibir o valor. Ferramentas ficam fora do Git e do OneDrive, em `C:\Users\caber\AltnixSecrets\Tools\`. Nada vai para a Vercel nem para o GitHub.

## Onde o token antigo estava
- Variável de ambiente do **usuário Windows** `SUPABASE_ACCESS_TOKEN` (herdada por VS Code, Claude e Codex).
- Não está em `settings.json` do Claude, `config.toml`/`auth.json` do Codex, perfis do PowerShell nem em arquivo dos repositórios (busca por nome e pelo padrão `sbp_…` sem ocorrência).
- O Analyzer usa outra variável (`ANALYZER_SUPABASE_ACCESS_TOKEN`, Scoped PAT, só na Vercel do Informativo) e não é afetado.

## Quem usa o nome `SUPABASE_ACCESS_TOKEN`
| Uso | Como obtém o token |
|---|---|
| `scripts/aplicar-migrations-pacote.ps1` (Informativo) | `$env:SUPABASE_ACCESS_TOKEN`; carregar antes com `. Use-SupabaseToken.ps1` |
| `dashboard-next/scripts/pacote-estabilidade-verificar.mjs` (Informativo) | idem (variável de ambiente do processo) |
| Consultas e migrations feitas por Claude/Codex | usar `sb-sql.ps1` (sem variável de ambiente) |
| `.github/workflows/validate-media-replacement.yml` | só um comentário: o workflow não usa o token |

## Ferramentas (`C:\Users\caber\AltnixSecrets\Tools\`)
- `sb-sql.ps1 -Ref JornalIR|Informativo|Platform -Sql "..."` — consulta pela Management API com o token do cofre; erros saem sanitizados.
- `sb-token.ps1 -Action Status|ImportOldFromEnv|ImportNextFromClipboard|Validate|Promote|RemoveOld|RemoveWindowsEnv`.
- `. Use-SupabaseToken.ps1` — carrega o token ATIVO só no processo atual (para scripts que leem a variável).
- `SupabaseToken.psm1` — implementação. Cofre: `AltnixSecrets\Shared\supabase-access.env.dpapi` (DPAPI, usuário `caber`, entropia própria). Slots: `ACTIVE`, `NEXT`, `OLD`.

Proteção contra vazamento: o módulo nunca lê o `ErrorRecord` da requisição (ele carrega o cabeçalho `Authorization`, causa do vazamento de 14/12); só usa código HTTP e mensagem, passados por `Hide-SupabaseSecrets` (remove `sbp_…` e os valores do cofre/ambiente). Não use `Invoke-RestMethod` direto com o token, `ConvertTo-Json` de exceção, `-Verbose` nem `Write-Host $env:…`.

## Estado atual (preparado em 14/12; nenhum token gerado ou revogado)
- O token antigo foi copiado para o cofre (slots `OLD` e `ACTIVE`) e validado em somente leitura nos três projetos. Continua também na variável do usuário Windows, para não quebrar nada até a troca.

## Sequência da troca (cada passo é uma ação sua ou um comando local)
1. **Você:** no painel do Supabase (Account → Access Tokens) gere o novo token e **copie** (Ctrl+C). Não cole em chat, arquivo nem terminal.
2. `sb-token.ps1 -Action ImportNextFromClipboard` — valida o formato (prefixo `sbp_` + 20 a 512 caracteres alfanuméricos, `_` ou `-`: aceita o legado e os tokens com escopo restrito `sbp_fc…`), recusa se for igual ao antigo, grava no slot `NEXT` e limpa a área de transferência. Se o histórico do Windows (Win+V) estiver ativo, limpe-o.
3. `sb-token.ps1 -Action Validate -Slot NEXT` — por projeto, relata separadamente a leitura do projeto e `select 1` (token de escopo restrito sem permissão de banco é reprovado) (Informativo, Jornal IR, Platform).
4. `sb-token.ps1 -Action Promote` — só promove se o `NEXT` for aprovado de novo; o antigo fica em `OLD`.
5. `sb-token.ps1 -Action RemoveWindowsEnv` — remove a cópia em texto puro do ambiente do usuário; reinicie VS Code, Claude e Codex.
6. **Você:** revogue o token antigo no painel.
7. `sb-token.ps1 -Action RemoveOld` — só apaga o slot `OLD` se a API já rejeitar o antigo.

## Claude e Codex
- Ambos devem chamar `sb-sql.ps1`/`sb-token.ps1` pelo caminho completo; nenhum guarda o token.
- DPAPI só abre com o mesmo usuário Windows. A pasta `Shared` também concede leitura à conta `CodexSandboxUsers`, mas o arquivo é criptografado para `caber`: se o Codex rodar sandbox com outra conta, a decriptação falha e o comando precisa ser executado fora do sandbox (com aprovação do usuário). Não copie o token para contornar isso.

## Pendências
- Backup portátil criptografado (`Portatil\*.enc`) não inclui o cofre do Supabase; incluir quando o token novo estiver promovido (exige sua senha).
- `gh secret list` não retornou nada nesta máquina; confirme no GitHub (Settings → Secrets) que não há `SUPABASE_ACCESS_TOKEN` cadastrado.

## Execução em 14/12/2026
- Novo token com escopo restrito importado da área de transferência (slot `NEXT`), validado nos três projetos (leitura do projeto + `select 1`) e promovido a `ACTIVE`; o token anterior permanece em `OLD`. O novo token não lista projetos (403 `projects_read`), coerente com o escopo restrito.
- Variável permanente `SUPABASE_ACCESS_TOKEN` removida do usuário Windows (inclusive o valor vazio que restou no registro). Sessões já abertas (VS Code, Claude, Codex) ainda herdam o valor antigo até serem reiniciadas; reinicie-as.
- Conferido com o token do cofre: `sb-sql.ps1` nos três projetos; `pacote-estabilidade-verificar.mjs` (somente leitura) e o modo dry-run de `aplicar-migrations-pacote.ps1` via `Use-SupabaseToken.ps1`.
- Regras permanentes gravadas em `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` e `AGENTS.md`/`CLAUDE.md` dos repositórios Jornal IR e Informativo.
- Pendente: o proprietário revoga o token antigo no painel; depois `sb-token.ps1 -Action RemoveOld`.

## Substituição concluída (14/12/2026)
- O token antigo ("Codex Legacy") foi excluído no painel; a API passou a responder `401 Invalid access token` nos três projetos. Slot `OLD` removido do cofre (`RemoveOld`).
- `ACTIVE` revalidado nos três projetos (leitura do projeto + `select 1`): aprovado. Não há mais token antigo no cofre nem variável permanente no Windows.
- Tokens antigos expostos ficaram inutilizados; nenhuma outra credencial foi alterada.
- **Backup portátil refeito em 14/12/2026 10:30:** `C:\Users\caber\AltnixSecrets\Portatil\jornalir-cofre-portatil-20261214.enc` (AES-256-GCM, senha mestra digitada só pelo proprietário), com `worker-edicoes`, `portal`, `sistema` (50 chaves, incluindo WhatsApp, `SIGNATURE_*` e Brevo), `analyzer-coletores`, `analyzer-ingest` (vazio), `informativo-brevo` e `supabase-access` (somente `ACTIVE`). O script `cofre-portatil.ps1` passou a incluir o cofre do Supabase (exporta/restaura com entropia própria). O arquivo de 13/12 ficou obsoleto; apague-o depois de copiar o novo para fora do PC. Sessões de CLI (Vercel/Cloudflare) não são exportadas.
