<#
Backup criptografado PORTÁTIL dos cofres de segredos do Jornal IR (não depende do usuário Windows atual).
Requer PowerShell 7+ (pwsh). Algoritmo: AES-256-GCM; chave = PBKDF2-SHA256 (600.000 iterações) da SENHA MESTRA que
só o proprietário conhece (mínimo 16 caracteres; use frase longa guardada num gerenciador de senhas).
Formato do arquivo: "JIRCOFRE1" | iterações(int32) | sal(16) | nonce(12) | tag(16) | texto cifrado.
Nunca imprime valores. NÃO apaga nem altera os cofres DPAPI existentes.

  pwsh scripts\cofre-portatil.ps1 -Exportar [-IncluirTodos] [-Saida <arquivo.enc>]
  pwsh scripts\cofre-portatil.ps1 -Verificar -Entrada <arquivo.enc>         # lista só nomes e tamanhos
  pwsh scripts\cofre-portatil.ps1 -Restaurar -Entrada <arquivo.enc>         # recria cofres DPAPI NESTE usuário
  pwsh scripts\cofre-portatil.ps1 -AutoTeste                                # ida e volta com dados fictícios

Por padrão exporta worker-edicoes (ADMIN_DELIVERY_SECRET e SUPABASE_ANON_KEY) e, se existirem, analyzer-coletores, analyzer-ingest (Analyzer) e informativo-brevo (Brevo do Informativo: API, SMTP do Supabase Auth). -IncluirTodos soma também
portal.env.dpapi e sistema.env.dpapi (IR Controle/Portal; sistema inclui BREVO_API_KEY e BREVO_WEBHOOK_SECRET do Jornal IR — use -IncluirTodos para cobrir o Brevo do IR).
O cofre do Supabase (supabase-access, slot ACTIVE) entra sempre que existir. Sessoes de CLI (Vercel/Cloudflare) nao sao exportadas: recuperam-se com novo login.
Guarde o .enc FORA do PC (pendrive/cofre de senhas) e a senha mestra SEPARADA do arquivo.
#>
param([switch]$Exportar, [switch]$IncluirTodos, [switch]$Verificar, [switch]$Restaurar, [switch]$AutoTeste, [string]$Saida, [string]$Entrada)
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -lt 7) { throw 'Use PowerShell 7+ (pwsh): AesGcm não existe no Windows PowerShell 5.1.' }
Add-Type -AssemblyName System.Security
$Dir = 'C:\Users\caber\AltnixSecrets\JornalIR'
$Entropia = [Text.Encoding]::UTF8.GetBytes('jornalir-env-backup')
# Cofre do token da Management API do Supabase (fora da pasta JornalIR; entropia propria). Exporta so o slot ACTIVE.
$SupabaseDir = 'C:\Users\caber\AltnixSecrets\Shared'; $SupabaseEntropia = [Text.Encoding]::UTF8.GetBytes('altnix-supabase-access-token')
$Magic = [Text.Encoding]::ASCII.GetBytes('JIRCOFRE1'); $Iter = 600000

function Protect-Texto([string]$texto, [string]$senha) {
  $sal = [byte[]]::new(16); $nonce = [byte[]]::new(12); $tag = [byte[]]::new(16)
  [Security.Cryptography.RandomNumberGenerator]::Fill($sal); [Security.Cryptography.RandomNumberGenerator]::Fill($nonce)
  $chave = [Security.Cryptography.Rfc2898DeriveBytes]::Pbkdf2($senha, $sal, $Iter, 'SHA256', 32)
  $claro = [Text.Encoding]::UTF8.GetBytes($texto); $cifrado = [byte[]]::new($claro.Length)
  $aes = [Security.Cryptography.AesGcm]::new($chave, 16); $aes.Encrypt($nonce, $claro, $cifrado, $tag, $Magic); $aes.Dispose()
  $ms = [IO.MemoryStream]::new(); $ms.Write($Magic, 0, $Magic.Length); $ms.Write([BitConverter]::GetBytes([int32]$Iter), 0, 4)
  foreach ($p in $sal, $nonce, $tag, $cifrado) { $ms.Write($p, 0, $p.Length) }
  $ms.ToArray()
}
function Unprotect-Texto([byte[]]$dados, [string]$senha) {
  for ($i = 0; $i -lt $Magic.Length; $i++) { if ($dados[$i] -ne $Magic[$i]) { throw 'Arquivo não é um cofre portátil válido.' } }
  $o = $Magic.Length; $it = [BitConverter]::ToInt32($dados, $o); $o += 4
  if ($it -lt 100000 -or $it -gt 5000000) { throw 'Parâmetros do arquivo inválidos.' }
  $sal = $dados[$o..($o + 15)]; $o += 16; $nonce = $dados[$o..($o + 11)]; $o += 12; $tag = $dados[$o..($o + 15)]; $o += 16
  $cifrado = $dados[$o..($dados.Length - 1)]; $claro = [byte[]]::new($cifrado.Length)
  $chave = [Security.Cryptography.Rfc2898DeriveBytes]::Pbkdf2($senha, [byte[]]$sal, $it, 'SHA256', 32)
  $aes = [Security.Cryptography.AesGcm]::new($chave, 16)
  try { $aes.Decrypt([byte[]]$nonce, [byte[]]$cifrado, [byte[]]$tag, $claro, $Magic) } catch { throw 'Senha mestra incorreta ou arquivo adulterado.' } finally { $aes.Dispose() }
  [Text.Encoding]::UTF8.GetString($claro)
}
function Ler-Senha([string]$rotulo, [switch]$Confirmar) {
  $s1 = Read-Host $rotulo -AsSecureString; $p1 = [Net.NetworkCredential]::new('', $s1).Password
  if ($Confirmar) { $p2 = [Net.NetworkCredential]::new('', (Read-Host 'Repita a senha mestra' -AsSecureString)).Password; if ($p1 -ne $p2) { throw 'As senhas não conferem.' }; if ($p1.Length -lt 16) { throw 'Senha mestra com menos de 16 caracteres.' } }
  $p1
}
function Ler-CofreDpapi([string]$arquivo, [byte[]]$entropia = $Entropia) { [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($arquivo), $entropia, 'CurrentUser')) }
# Pacote texto: "### nome" seguido das linhas CHAVE=valor de cada cofre.
function Montar-Pacote($cofres) { ($cofres.GetEnumerator() | ForEach-Object { "### $($_.Key)`n$($_.Value.TrimEnd())" }) -join "`n" }
function Abrir-Pacote([string]$texto) { $m = [ordered]@{}; $atual = $null; $buf = @(); foreach ($l in $texto -split "`n") { if ($l -match '^### (.+)$') { if ($atual) { $m[$atual] = ($buf -join "`n") }; $atual = $Matches[1].Trim(); $buf = @() } else { $buf += $l.TrimEnd("`r") } }; if ($atual) { $m[$atual] = ($buf -join "`n") }; $m }
function Resumo-Cofre([string]$texto) { ($texto -split "`n" | Where-Object { $_ -match '^([^=]+)=(.*)$' } | ForEach-Object { $k, $v = $_ -split '=', 2; "$k (len $($v.Length))" }) -join '; ' }

if ($AutoTeste) {
  $senha = 'frase-de-teste-descartavel-0123456789'
  $pacote = Montar-Pacote ([ordered]@{ 'worker-edicoes' = "A=aaaa`nB=bbbbbbbb"; 'teste' = "C=ccc" })
  $arq = Protect-Texto $pacote $senha
  $volta = Unprotect-Texto $arq $senha
  $ok1 = ($volta -eq $pacote); $abre = Abrir-Pacote $volta
  $adulterado = $arq.Clone(); $adulterado[$adulterado.Length - 1] = $adulterado[$adulterado.Length - 1] -bxor 1
  $r2 = try { Unprotect-Texto $adulterado $senha; $false } catch { $true }
  $r3 = try { Unprotect-Texto $arq 'senha-errada-qualquer-0000'; $false } catch { $true }
  "ida e volta idêntica: $ok1 | cofres lidos: $($abre.Keys -join ',') | adulteração detectada: $r2 | senha errada rejeitada: $r3"
  if (-not ($ok1 -and $r2 -and $r3)) { throw 'AutoTeste falhou.' }; return
}
if ($Exportar) {
  $cofres = [ordered]@{ 'worker-edicoes' = (Ler-CofreDpapi "$Dir\worker-edicoes.env.dpapi") }
  if ($IncluirTodos) { foreach ($n in 'portal', 'sistema') { $cofres[$n] = Ler-CofreDpapi "$Dir\$n.env.dpapi" } }
  # Cofres do Analyzer (coletores e ingestao) e do Brevo do Informativo: entram sempre que existirem; nao dependem de -IncluirTodos.
  foreach ($n in 'analyzer-coletores', 'analyzer-ingest', 'informativo-brevo') { if (Test-Path "$Dir\$n.env.dpapi") { $cofres[$n] = Ler-CofreDpapi "$Dir\$n.env.dpapi" } }
  if (Test-Path "$SupabaseDir\supabase-access.env.dpapi") { $linhas = (Ler-CofreDpapi "$SupabaseDir\supabase-access.env.dpapi" $SupabaseEntropia) -split "`n" | Where-Object { $_ -match '^ACTIVE=' }; if (@($linhas).Count -eq 1) { $cofres['supabase-access'] = (@($linhas)[0]).TrimEnd("`r") } }
  $senha = Ler-Senha 'Senha mestra (mín. 16 caracteres)' -Confirmar
  if (-not $Saida) { $Saida = Join-Path ([Environment]::GetFolderPath('Desktop')) ("jornalir-cofre-portatil-{0}.enc" -f (Get-Date -Format 'yyyyMMdd')) }
  if (Test-Path $Saida) { throw "Já existe $Saida; escolha outro nome (nada é sobrescrito)." }
  [IO.File]::WriteAllBytes($Saida, (Protect-Texto (Montar-Pacote $cofres) $senha))
  # confere que o arquivo gerado abre com a mesma senha
  $chk = Abrir-Pacote (Unprotect-Texto ([IO.File]::ReadAllBytes($Saida)) $senha)
  "Exportado: $Saida"; foreach ($k in $chk.Keys) { "  $k -> $(Resumo-Cofre $chk[$k])" }
  'Guarde o arquivo FORA do PC e a senha mestra em local separado. Os cofres DPAPI originais foram preservados.'; return
}
if ($Verificar -or $Restaurar) {
  if (-not $Entrada -or -not (Test-Path $Entrada)) { throw 'Informe -Entrada <arquivo.enc> existente.' }
  $pac = Abrir-Pacote (Unprotect-Texto ([IO.File]::ReadAllBytes($Entrada)) (Ler-Senha 'Senha mestra'))
  foreach ($k in $pac.Keys) { "  $k -> $(Resumo-Cofre $pac[$k])" }
  if ($Restaurar) {
    New-Item -ItemType Directory -Force -Path $Dir | Out-Null
    foreach ($k in $pac.Keys) {
      if ($k -eq 'supabase-access') { New-Item -ItemType Directory -Force -Path $SupabaseDir | Out-Null; $alvo = "$SupabaseDir\supabase-access.env.dpapi"; $ent = $SupabaseEntropia } else { $alvo = "$Dir\$k.env.dpapi"; $ent = $Entropia }
      if (Test-Path $alvo) { Copy-Item $alvo ("$alvo.antes-restauracao-{0}" -f (Get-Date -Format 'yyyyMMddHHmmss')) }
      [IO.File]::WriteAllBytes($alvo, [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($pac[$k]), $ent, 'CurrentUser'))
      "restaurado: $alvo (existente foi preservado em cópia .antes-restauracao-*)"
    }
  }
  return
}
'Use -Exportar, -Verificar, -Restaurar ou -AutoTeste (ver o cabeçalho do script).'
