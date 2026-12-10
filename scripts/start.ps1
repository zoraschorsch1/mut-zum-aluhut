param([int]$Port = 18770, [switch]$Lan)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$bundledPhp = Join-Path $projectRoot '.runtime/php/php.exe'
$phpCommand = if (Test-Path -LiteralPath $bundledPhp) { $bundledPhp } else { (Get-Command php -ErrorAction Stop).Source }
$phpOptions = @()
if ($phpCommand -eq $bundledPhp) {
    $phpOptions = @('-d', ('extension_dir=' + (Join-Path $projectRoot '.runtime/php/ext')), '-d', 'extension=pdo_sqlite', '-d', 'extension=mbstring', '-d', 'extension=pdo_mysql')
}
$dataRoot = if ($env:VSTA_STORAGE) { $env:VSTA_STORAGE } else { Join-Path $projectRoot 'storage' }
$tempRoot = Join-Path $dataRoot 'tmp'
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
$phpOptions += @('-d', ('sys_temp_dir=' + $tempRoot), '-d', 'display_errors=0', '-d', 'display_startup_errors=0', '-d', 'zend.exception_ignore_args=1', '-d', 'expose_php=0')
$env:VSTA_LOCAL = '1'
$listenHost = if ($Lan) { '0.0.0.0' } else { '127.0.0.1' }
Write-Host "Mut zum Aluhut: http://localhost:$Port"
Write-Host 'Beim ersten Aufruf deinen eigenen Admin-Zugang anlegen. Beenden mit Strg+C.'
if ($Lan) { Write-Host 'Handy im selben WLAN: http://<IPv4-Adresse-dieses-PCs>:'$Port }
& $phpCommand @phpOptions -S "${listenHost}:$Port" -t (Join-Path $projectRoot 'public')
if ($LASTEXITCODE -ne 0) { throw "Der PHP-Server konnte nicht gestartet werden (Exitcode $LASTEXITCODE). Versuche einen anderen Port mit -Port 18771." }
