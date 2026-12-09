<#
Publicação CONTROLADA do Worker jornalir-edition-delivery.
Padrão (sem -Executar): só verificações e `wrangler deploy --dry-run`. NADA é criado na Cloudflare.
Com -Executar: cria/atualiza o Worker (flags de entrega continuam false) e grava os 2 secrets lidos do cofre DPAPI.
Pré-requisitos: `wrangler login` na conta suporte@altnix.com.br e subdomínio workers.dev já registrado (decisão do proprietário).
Os valores dos secrets nunca são impressos nem gravados em arquivo.
#>
param([switch]$Executar, [switch]$PularTestes)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$AccountId = '69b765fec3a313ee49dc3c9cd262c07c'
$Cofre = 'C:\Users\caber\AltnixSecrets\JornalIR\worker-edicoes.env.dpapi'
Set-Location (Split-Path $PSScriptRoot)

# 1) conta correta
$who = (npx --yes wrangler@4 whoami 2>&1 | Out-String) -replace '\x1b\[[0-9;]*m',''
if ($who -notmatch $AccountId) { throw "Sessão wrangler NÃO é a conta suporte@altnix.com.br ($AccountId). Abortado." }
'[ok] conta suporte@altnix.com.br'

# 2) cofre de secrets
$ent = [Text.Encoding]::UTF8.GetBytes('jornalir-env-backup')
$txt = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($Cofre), $ent, 'CurrentUser'))
$sec = @{}; foreach ($l in $txt -split "`n") { if ($l -match '^([^=]+)=(.*)$') { $sec[$Matches[1]] = $Matches[2].Trim() } }
if (($sec['ADMIN_DELIVERY_SECRET']).Length -lt 32) { throw 'ADMIN_DELIVERY_SECRET ausente/curto.' }
if ($sec['SUPABASE_ANON_KEY'] -notlike 'sb_publishable_*' -or $sec['SUPABASE_ANON_KEY'] -match 'service_role') { throw 'SUPABASE_ANON_KEY inválida (precisa ser a publishable, nunca service_role).' }
'[ok] secrets no cofre DPAPI (valores não exibidos)'

# 3) flags de segurança na configuração
$cfg = Get-Content wrangler.jsonc -Raw
foreach ($f in '"DELIVERY_ENABLED": "false"','"ADMIN_DELIVERY_ENABLED": "false"','"RATE_LIMITER_REQUIRED": "true"') { if ($cfg -notmatch [regex]::Escape($f)) { throw "Flag de segurança ausente: $f" } }
$ao = ($cfg -split "`n" | Where-Object { $_ -match '"ALLOWED_ORIGINS"' }) -join ''
if ($ao -match 'localhost|\*|127\.0\.0\.1|http://') { throw 'ALLOWED_ORIGINS não pode ter localhost, wildcard nem http.' }
'[ok] flags: entrega e admin desligadas, rate limit obrigatório, sem wildcard'

# 4) testes locais e dry-run (-PularTestes: reaproveita os já aprovados)
if (-not $PularTestes) {
node --test test/worker.test.mjs | Select-String -Pattern '^# (pass|fail)'
npx --yes wrangler@4 deploy --dry-run --outdir "$env:TEMP\jornalir-edition-dryrun" -c wrangler.jsonc 2>&1 | Select-String -Pattern 'Total Upload|EDITIONS|RATE_LIMITER|ERROR'
}

if (-not $Executar) { 'Modo verificação concluído. Nada foi publicado. Use -Executar somente após autorização.'; return }

# 5) publicação (somente com -Executar)
npx --yes wrangler@4 deploy -c wrangler.jsonc
$sec['ADMIN_DELIVERY_SECRET'] | npx --yes wrangler@4 secret put ADMIN_DELIVERY_SECRET -c wrangler.jsonc
$sec['SUPABASE_ANON_KEY']     | npx --yes wrangler@4 secret put SUPABASE_ANON_KEY -c wrangler.jsonc
npx --yes wrangler@4 secret list -c wrangler.jsonc
'Publicado com DELIVERY_ENABLED=false. Homologar por URL temporária antes de ativar.'
