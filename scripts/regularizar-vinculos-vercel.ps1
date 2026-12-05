<#
.SYNOPSIS
  Regulariza os vínculos locais (.vercel/project.json) antigos do Jornal IR para os projetos oficiais (05/12/2026).

.DESCRIPTION
  Só altera arquivos .vercel/project.json locais (ignorados pelo Git). Não chama a Vercel, não cria projeto,
  não faz deploy, não lê nem move credenciais (auth.json do CLI e variáveis de ambiente ficam intactos).

  Projetos oficiais (time team_ZOEjrZL5CvliWPx1SWvMYykJ, escopo suportealtnix-5004), conferidos pela API em 05/12/2026:
    - IR Controle: jornalir-sistema  prj_feFmo15MHIg709l6QFW27LLnJhpU  (rootDirectory apps/sistema; controle.altnix.com.br)
    - Portal:      jornalir          prj_wtPXmg99fnQXUeu49HsPaBZZiKHV  (rootDirectory apps/site)
  Vínculos antigos (time team_ZeE622FeA1dvTu7aFLQwxpLF, conta anterior; a API oficial responde 404):
    - prj_5fwCT7UK5I1Jc9BO4pZWLoa4jD4h (jornalir-sistema antigo)
    - prj_517bQNYWAkMcy3sywHOy3Ua4jfcA (jornalir antigo)

  Regras:
    - apps/sistema com vínculo antigo -> IR Controle oficial;
    - apps/site com vínculo antigo    -> Portal oficial;
    - raiz do repositório com vínculo antigo -> vínculo REMOVIDO (renomeado para backup), porque na raiz o CLI
      não sabe a qual aplicação a pasta se refere; deploys oficiais usam o procedimento documentado (projectId explícito).
    - qualquer arquivo cujo conteúdo não seja exatamente um vínculo antigo conhecido é deixado como está.
  Cada arquivo alterado é preservado antes em project.json.time-antigo-20261205.bak na mesma pasta .vercel.

.PARAMETER Apply
  Sem -Apply apenas mostra o que faria (padrão).

.EXAMPLE
  pwsh scripts/regularizar-vinculos-vercel.ps1            # simulação
  pwsh scripts/regularizar-vinculos-vercel.ps1 -Apply     # aplica
#>
param(
  [switch]$Apply,
  [string[]]$Roots = @(
    "C:\Users\caber\OneDrive\Altnix\Projetos\Informativo Regional\Site-sistema",
    "C:\JornalIR-worktrees\captura-visual",
    "C:\JornalIR-worktrees\ir-controle",
    "C:\JornalIR-worktrees\ir-controle-release"
  )
)
$ErrorActionPreference = "Stop"

$OldTeam = "team_ZeE622FeA1dvTu7aFLQwxpLF"
$OfficialTeam = "team_ZOEjrZL5CvliWPx1SWvMYykJ"
$OldProjects = @("prj_5fwCT7UK5I1Jc9BO4pZWLoa4jD4h", "prj_517bQNYWAkMcy3sywHOy3Ua4jfcA")
$Official = @{
  "apps\sistema" = [ordered]@{ projectId = "prj_feFmo15MHIg709l6QFW27LLnJhpU"; orgId = $OfficialTeam; projectName = "jornalir-sistema" }
  "apps\site"    = [ordered]@{ projectId = "prj_wtPXmg99fnQXUeu49HsPaBZZiKHV"; orgId = $OfficialTeam; projectName = "jornalir" }
}
$Suffix = "time-antigo-20261205.bak"

foreach ($root in $Roots) {
  foreach ($rel in @(".", "apps\sistema", "apps\site")) {
    $dir = Join-Path (Join-Path $root $rel) ".vercel"
    $file = Join-Path $dir "project.json"
    if (-not (Test-Path -LiteralPath $file)) { continue }
    $raw = Get-Content -LiteralPath $file -Raw
    try { $json = $raw | ConvertFrom-Json } catch { Write-Host "IGNORADO (JSON inválido): $file"; continue }
    if ($json.orgId -ne $OldTeam -or $OldProjects -notcontains $json.projectId) {
      Write-Host "OK/inalterado: $file ($($json.projectId) / $($json.orgId))"
      continue
    }
    $backup = Join-Path $dir "project.json.$Suffix"
    if ($rel -eq ".") {
      Write-Host "REMOVER vínculo da raiz: $file ($($json.projectName) antigo) -> backup $backup"
      if ($Apply) { Move-Item -LiteralPath $file -Destination $backup }
      continue
    }
    $target = $Official[$rel]
    Write-Host "ATUALIZAR: $file  $($json.projectId) -> $($target.projectId) ($($target.projectName))"
    if ($Apply) {
      if (-not (Test-Path -LiteralPath $backup)) { Copy-Item -LiteralPath $file -Destination $backup }
      ($target | ConvertTo-Json -Compress) | Set-Content -LiteralPath $file -NoNewline -Encoding utf8NoBOM
    }
  }
}
if (-not $Apply) { Write-Host "`nSimulação. Nada foi alterado. Use -Apply para aplicar." }
