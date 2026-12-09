<#
Sequência de registro do subdomínio, publicação controlada, secrets e smoke test do Worker jornalir-edition-delivery.
Conta: suporte@altnix.com.br (Workers Free; sem contratação). NADA remoto acontece sem -Executar; sem ele, cada etapa
só descreve o que faria. Execute UMA etapa por vez, somente com autorização do proprietário.

  pwsh scripts\sequencia-homologacao.ps1 -Etapa 1            # descreve (simulação)
  pwsh scripts\sequencia-homologacao.ps1 -Etapa 1 -Executar  # executa de fato

Etapas
  1 subdominio     registra o subdomínio workers.dev da conta (preferido "altnix"; com -UsarAlternativa "altnix-servicos")
  2 publicar       deploy com flags de entrega DESLIGADAS + secrets ADMIN_DELIVERY_SECRET e SUPABASE_ANON_KEY (cofre DPAPI)
  3 smoke-fechado  verifica falha fechada (entrega desligada), CORS, rate limiter presente
  4 abrir          liga DELIVERY_ENABLED=true SÓ para a janela de homologação (admin continua desligada)
  5 smoke-aberto   capa, PDF em Range de 512 KiB, HEAD, 304, 416, 404 e retirada
  6 ir-controle    imprime o que configurar no IR Controle (nome das variáveis; não altera nada)
  9 rollback       volta DELIVERY_ENABLED=false e ADMIN_DELIVERY_ENABLED=false
Nenhum valor de segredo é impresso. Nenhuma etapa altera DNS, domínio próprio ou plano.
#>
param(
  [Parameter(Mandatory)][ValidateSet(1, 2, 3, 4, 5, 6, 9)][int]$Etapa,
  [switch]$Executar, [switch]$UsarAlternativa,
  [string]$EdicaoLiberada, [string]$EdicaoRetirada
)
$ErrorActionPreference = 'Stop'
$AccountId = '69b765fec3a313ee49dc3c9cd262c07c'
$Worker = 'jornalir-edition-delivery'
$Raiz = Split-Path $PSScriptRoot
Set-Location $Raiz
$Simula = -not $Executar
function Passo($t) { Write-Host ("[{0}] {1}" -f $(if ($Simula) { 'SIMULAÇÃO' } else { 'EXECUTANDO' }), $t) }

function Exigir-Conta {
  $who = (npx --yes wrangler@4 whoami 2>&1 | Out-String) -replace '\x1b\[[0-9;]*m', ''
  if ($who -notmatch $AccountId) { throw "Sessão wrangler NÃO é suporte@altnix.com.br ($AccountId). Abortado." }
}
function Token-Wrangler {
  $cfg = Get-Content (Join-Path $env:APPDATA 'xdg.config\.wrangler\config\default.toml') -Raw
  if ($cfg -notmatch 'oauth_token\s*=\s*"([^"]+)"') { throw 'Sem sessão wrangler. Rode wrangler login.' }
  $Matches[1]
}
function Api($metodo, $caminho, $corpo) {
  $p = @{ Method = $metodo; Uri = "https://api.cloudflare.com/client/v4$caminho"; Headers = @{ Authorization = "Bearer $(Token-Wrangler)" }; SkipHttpErrorCheck = $true; ContentType = 'application/json' }
  if ($corpo) { $p.Body = ($corpo | ConvertTo-Json -Compress) }
  Invoke-RestMethod @p
}
function Subdominio-Atual { $r = Api GET "/accounts/$AccountId/workers/subdomain"; if ($r.success) { $r.result.subdomain } else { $null } }
function Url-Worker {
  $s = Subdominio-Atual
  if (-not $s) { if ($Simula) { $s = '<subdominio>' } else { throw 'Subdomínio workers.dev ainda não registrado (etapa 1).' } }
  "https://$Worker.$s.workers.dev"
}

Exigir-Conta
switch ($Etapa) {
  1 {
    $atual = Subdominio-Atual
    if ($atual) { "Subdomínio já registrado: $atual (nada a fazer; não é alterado)."; return }
    $nome = if ($UsarAlternativa) { 'altnix-servicos' } else { 'altnix' }
    Passo "registrar subdomínio '$nome.workers.dev' na conta suporte@ (fica fixo para TODOS os Workers da conta)"
    if ($Simula) { 'Use -Executar para registrar. Se "altnix" estiver ocupado, repita com -UsarAlternativa.'; return }
    $r = Api PUT "/accounts/$AccountId/workers/subdomain" @{ subdomain = $nome }
    if ($r.success) { "Registrado: $($r.result.subdomain).workers.dev" } else { throw ("Falha: " + (($r.errors | ForEach-Object { "$($_.code) $($_.message)" }) -join '; ') + ' — se ocupado, use -UsarAlternativa.') }
  }
  2 {
    $null = Url-Worker
    Passo "deploy de $Worker (flags false) + 2 secrets do cofre DPAPI; sem repetir testes já aprovados"
    if ($Simula) { & "$PSScriptRoot\publicar-controlado.ps1" -PularTestes; return }
    & "$PSScriptRoot\publicar-controlado.ps1" -Executar -PularTestes
    "Próximo: etapa 3 (smoke fechado) em $(Url-Worker)"
  }
  3 { $u = Url-Worker; Passo "node scripts/smoke-test.mjs --url $u --modo fechado (≈7 requisições)"; if (-not $Simula) { node scripts/smoke-test.mjs --url $u --modo fechado } }
  4 {
    Passo "deploy com --var DELIVERY_ENABLED:true (janela de homologação; ADMIN_DELIVERY_ENABLED permanece false)"
    if (-not $Simula) { npx --yes wrangler@4 deploy -c wrangler.jsonc --var DELIVERY_ENABLED:true }
    'Lembrete: o portal só entra em uso depois da etapa 6; encerre a janela com a etapa 9 (rollback).'
  }
  5 {
    $u = Url-Worker
    Passo "node scripts/smoke-test.mjs --url $u --modo aberto (≈12 requisições; 1 capa + 1 bloco PDF de 512 KiB; sem carga)"
    if ($Simula) { return }
    $ent = [Text.Encoding]::UTF8.GetBytes('jornalir-env-backup'); Add-Type -AssemblyName System.Security
    $txt = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes('C:\Users\caber\AltnixSecrets\JornalIR\worker-edicoes.env.dpapi'), $ent, 'CurrentUser'))
    $anon = ($txt -split "`n" | Where-Object { $_ -match '^SUPABASE_ANON_KEY=' }) -replace '^SUPABASE_ANON_KEY=', '' | ForEach-Object { $_.Trim() }
    $a = @('scripts/smoke-test.mjs', '--url', $u, '--modo', 'aberto', '--supabase-url', 'https://iqnzrpdccecgalqboeyf.supabase.co', '--anon-key', $anon)
    if ($EdicaoLiberada) { $a += @('--edicao-liberada', $EdicaoLiberada) }
    if ($EdicaoRetirada) { $a += @('--edicao-retirada', $EdicaoRetirada) }
    node @a
  }
  6 {
    $u = Url-Worker
    "Configurar DEPOIS do smoke aprovado (ação remota na Vercel, só com autorização; este script não altera nada):"
    "  IR Controle (jornalir-sistema, Production):"
    "    EDITION_ASSET_BASE_URL            = $u"
    "    EDITION_ADMIN_DELIVERY_SECRET     = <mesmo valor de ADMIN_DELIVERY_SECRET no cofre worker-edicoes; copiar sem exibir>"
    "    EDITION_ADMIN_VERCEL_PROXY_ENABLED = false"
    "  Portal (jornalir, Production):"
    "    EDITION_ASSET_BASE_URL            = $u"
    "    JORNAL_ONLINE_ENABLED             = permanece false até a decisão de ativação"
    "    EDITION_VERCEL_PROXY_ENABLED      = false ; JORNAL_ONLINE_LEGACY_DRIVE_PROXY_ENABLED = false"
    "  Worker: ADMIN_DELIVERY_ENABLED=true só depois que o IR Controle tiver o segredo e passar no teste administrativo."
  }
  9 {
    Passo "deploy a partir do wrangler.jsonc (DELIVERY_ENABLED=false, ADMIN_DELIVERY_ENABLED=false)"
    if (-not $Simula) { npx --yes wrangler@4 deploy -c wrangler.jsonc --var DELIVERY_ENABLED:false --var ADMIN_DELIVERY_ENABLED:false }
  }
}
