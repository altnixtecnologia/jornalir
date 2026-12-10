<#
.SYNOPSIS
  Guarda contra publicação na conta Vercel errada (IR Controle, 08/12/2026). Executar ANTES de qualquer comando
  vercel (pull/build/deploy/promote/env). Somente leitura: não publica, não altera nada, não imprime credenciais.

.DESCRIPTION
  Falha (código 1) se qualquer item não estiver correto:
    1. VERCEL_TOKEN presente no processo. O CLI dá prioridade a essa variável sobre a sessão oficial; a variável de
       usuário do Windows (HKCU\Environment) aponta para a CONTA ANTIGA (conferido em 05/12: vê só o time antigo e
       recebe 403 no projeto oficial). Remover apenas da sessão: Remove-Item Env:VERCEL_TOKEN
    2. Sessão dedicada do CLI ausente, expirada ou sem acesso ao time jornal-ir.
    3. Projeto pedido não é o IR Controle novo ou não é acessível no time jornal-ir.
    4. Vínculo apps/sistema/.vercel/project.json aponta para outro time/projeto.
  Os pedidos à API usam o token da sessão do CLI apenas em memória.

.PARAMETER ProjectId
  prj_siNVSSDJgk6AFmaKYj3zIBKZLwyL (IR Controle na nova conta).

.EXAMPLE
  Remove-Item Env:VERCEL_TOKEN -ErrorAction SilentlyContinue
  pwsh scripts/vercel-guarda-conta.ps1 -ProjectId prj_siNVSSDJgk6AFmaKYj3zIBKZLwyL
#>
param([Parameter(Mandatory = $true)][string]$ProjectId)
$ErrorActionPreference = "Stop"

$OfficialTeam = "team_bpaPIfHb9HxbYrmPIpGlr9kx"
$OfficialScope = "jornal-ir"
$Projects = @{
  "prj_siNVSSDJgk6AFmaKYj3zIBKZLwyL" = @{ name = "jornalir-sistema"; root = "apps/sistema"; label = "IR Controle" }
}
$failures = New-Object System.Collections.Generic.List[string]

# 1. Token de ambiente
if ($env:VERCEL_TOKEN) { $failures.Add("VERCEL_TOKEN presente na sessão (conta antiga). Execute: Remove-Item Env:VERCEL_TOKEN") }
if ([Environment]::GetEnvironmentVariable("VERCEL_TOKEN", "User")) {
  Write-Host "Aviso: VERCEL_TOKEN continua definido nas variáveis de usuário do Windows (novas sessões o herdam)."
}

# 3. Projeto pedido
if (-not $Projects.ContainsKey($ProjectId)) { $failures.Add("Projeto $ProjectId não é o IR Controle autorizado na equipe jornal-ir.") }

# 4. Vínculo local do IR Controle
$repoRoot = Split-Path -Parent $PSScriptRoot
$link = if ($Projects.ContainsKey($ProjectId)) {
  Join-Path $repoRoot "$($Projects[$ProjectId].root)\.vercel\project.json"
} else { $null }
if ($link -and (Test-Path -LiteralPath $link)) {
  $j = Get-Content -LiteralPath $link -Raw | ConvertFrom-Json
  if ($j.orgId -ne $OfficialTeam -or $j.projectId -ne $ProjectId) {
    $failures.Add("Vínculo local $link aponta para $($j.projectId)/$($j.orgId), diferente do pedido.")
  }
} elseif ($link) {
  $failures.Add("Vínculo local ausente: $link")
}

# 2. Sessão dedicada da nova conta (não usar nem alterar os logins anteriores)
$globalConfig = Join-Path $env:USERPROFILE ".vercel-jornal-ir"
$auth = Join-Path $globalConfig "auth.json"
$token = $null
$expiresAt = 0
if (Test-Path -LiteralPath $auth) {
  $authJson = Get-Content -LiteralPath $auth -Raw | ConvertFrom-Json
  $token = $authJson.token
  if ($authJson.expiresAt) { $expiresAt = [long]$authJson.expiresAt }
  $authJson = $null
}
$nowEpoch = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
if (-not $token) {
  $failures.Add("Sessão do CLI ausente em $auth.")
} elseif ($expiresAt -gt 0 -and $expiresAt -le $nowEpoch) {
  $when = [DateTimeOffset]::FromUnixTimeSeconds($expiresAt).UtcDateTime.ToString("yyyy-MM-dd HH:mm 'UTC'")
  $failures.Add("Sessão do CLI expirada em $when. Renovar pelo procedimento documentado (CLI no contêiner com o auth.json copiado; copiar o auth.json renovado de volta) e executar a guarda de novo.")
  $token = $null
} else {
  $headers = @{ Authorization = "Bearer $token" }
  try {
    $teams = Invoke-RestMethod -Uri "https://api.vercel.com/v2/teams" -Headers $headers -TimeoutSec 15
    if (-not ($teams.teams | Where-Object { $_.id -eq $OfficialTeam })) { $failures.Add("A sessão do CLI não pertence ao time oficial ($OfficialScope).") }
    elseif ($Projects.ContainsKey($ProjectId)) {
      $p = Invoke-RestMethod -Uri "https://api.vercel.com/v9/projects/$($ProjectId)?teamId=$OfficialTeam" -Headers $headers -TimeoutSec 15
      $expected = $Projects[$ProjectId]
      if ($p.name -ne $expected.name -or $p.rootDirectory -ne $expected.root) {
        $failures.Add("Projeto $ProjectId responde como $($p.name)/$($p.rootDirectory), esperado $($expected.name)/$($expected.root).")
      }
    }
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    $failures.Add("Sessão do CLI recusada pela API (HTTP $code): expirada ou sem acesso. Renove pelo procedimento documentado.")
  }
  $token = $null
}

if ($failures.Count -gt 0) {
  Write-Host "BLOQUEADO — não executar comandos vercel:"
  $failures | ForEach-Object { Write-Host " - $_" }
  exit 1
}
Write-Host "OK — equipe $OfficialScope ($OfficialTeam), projeto $($Projects[$ProjectId].label) $ProjectId. Usar sempre --scope $OfficialScope --global-config $globalConfig."
exit 0
