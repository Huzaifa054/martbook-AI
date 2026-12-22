# Creates a CLEAN submission ZIP excluding .env, server/.env, node_modules, dist, and *.db files.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$staging = Join-Path $env:TEMP "smartbook-ai-clean-stage"
$zipPath = Join-Path (Split-Path -Parent $projectRoot) "smartbook-ai-clean-submission.zip"

if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
New-Item -ItemType Directory -Path $staging | Out-Null

# Copy files while strictly excluding secrets, build artifacts, and database files
robocopy $projectRoot $staging /E /NFL /NDL /NJH /NJS `
  /XD node_modules dist .git data `
  /XF .env *.db *.db-wal *.db-shm *.log *.zip | Out-Null

# Keep clean empty server/data folder note if desired (never include real .db or .env)
if (Test-Path (Join-Path $staging ".env")) { Remove-Item (Join-Path $staging ".env") -Force }
if (Test-Path (Join-Path $staging "server\.env")) { Remove-Item (Join-Path $staging "server\.env") -Force }

Compress-Archive -Path "$staging\*" -DestinationPath $zipPath -Force
Remove-Item $staging -Recurse -Force

Write-Host ""
Write-Host "Clean submission ZIP created:" -ForegroundColor Green
Write-Host "  $zipPath"
Write-Host "Verified excluded: .env, server/.env, node_modules/, dist/, *.db*"
