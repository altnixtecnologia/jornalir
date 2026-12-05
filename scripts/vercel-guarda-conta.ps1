<#
.SYNOPSIS
  Guarda contra publicação na conta Vercel errada (Jornal IR, 05/12/2026). Executar ANTES de qualquer comando
  vercel (pull/build/deploy/promote/env). Somente leitura: não publica, não altera nada, não imprime credenciais.

.DESCRIPTION
  Falha (código 1) se qualquer item não estiver correto:
    1. VERCEL_TOKEN presente no processo. O CLI dá prioridade a essa variável sobre a sessão oficial; a variável de
       usuário do Windows (HKCU\Environment) aponta para a CONTA ANTIGA (conferido em 05/12: vê só o time antigo e
       recebe 403 no projeto oficial). Remover apenas da sessão: Remove-Item Env:VERCEL_TOKEN
    2. Sessão do CLI (auth.json do host) ausente, expirada ou sem acesso ao time oficial.
    3. Projeto pedido não é um dos dois oficiais ou não é acessível no time oficial.
    4. Vínculo .vercel/project.json da pasta atual (se existir) aponta para outro time/projeto.
  Os pedidos à API usam o token da sessão do CLI apenas em memória.

.PARAMETER ProjectId
  prj_feFmo15MHIg709l6QFW27LLnJhpU (IR Controle) ou prj_wtPXmg99fnQXUeu49HsPaBZZiKHV (Portal).

.EXAMPLE
  Remove-Item Env:VERCEL_TOKEN -ErrorAction SilentlyContinue
  pwsh scripts/vercel-guarda-conta.ps1 -ProjectId prj_feFmo15MHIg709l6QFW27LLnJhpU
#>
param([Parameter(Mandatory = $true)][string]$ProjectId)
$ErrorActionPreference = "Stop"

$OfficialTeam = "team_ZOEjrZL5CvliWPx1SWvMYykJ"
$OfficialScope = "suportealtnix-5004"
$Projects = @{
  "prj_feFmo15MHIg709l6QFW27LLnJhpU" = @{ name = "jornalir-sistema"; root = "apps/sistema"; label = "IR Controle (controle.altnix.com.br)" }
  "prj_wtPXmg99fnQXUeu49HsPaBZZiKHV" = @{ name = "jornalir"; root = "apps/site"; label = "Portal" }
}
$failures = New-Object System.Collections.Generic.List[string]

# 1. Token de ambiente
if ($env:VERCEL_TOKEN) { $failures.Add("VERCEL_TOKEN presente na sessão (conta antiga). Execute: Remove-Item Env:VERCEL_TOKEN") }
if ([Environment]::GetEnvironmentVariable("VERCEL_TOKEN", "User")) {
  Write-Host "Aviso: VERCEL_TOKEN continua definido nas variáveis de usuário do Windows (novas sessões o herdam)."
}

# 3. Projeto pedido
if (-not $Projects.ContainsKey($ProjectId)) { $failures.Add("Projeto $ProjectId não é um dos projetos oficiais do Jornal IR.") }

# 4. Vínculo local da pasta atual
$link = Join-Path (Get-Location) ".vercel\project.json"
if (Test-Path -LiteralPath $link) {
  $j = Get-Content -LiteralPath $link -Raw | ConvertFrom-Json
  if ($j.orgId -ne $OfficialTeam -or $j.projectId -ne $ProjectId) {
    $failures.Add("Vínculo local $link aponta para $($j.projectId)/$($j.orgId), diferente do pedido.")
  }
}

# 2. Sessão oficial do CLI
$auth = Join-Path $env:APPDATA "com.vercel.cli\Data\auth.json"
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
Write-Host "OK — conta oficial ($OfficialScope), projeto $($Projects[$ProjectId].label) $ProjectId. Usar sempre --scope $OfficialScope."
exit 0
