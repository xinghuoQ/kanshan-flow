param(
  [switch]$IncludeEnvLocal,
  [switch]$CopyToDesktop
)

$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $ProjectRoot 'dist'
$StagingDir = Join-Path $DistDir 'aiworks-staging'
$ZipPath = Join-Path $DistDir 'kanshan-flow-aiworks.zip'

Write-Host "==> Preparing AI Works deployment source package..." -ForegroundColor Cyan

if (Test-Path $StagingDir) {
  Remove-Item -Recurse -Force $StagingDir
}
if (Test-Path $ZipPath) {
  Remove-Item -Force $ZipPath
}

New-Item -ItemType Directory -Force -Path $StagingDir | Out-Null

# Runtime directories & config files required by `npm install && npm run build && npm run start`
$DirsToCopy = @('src', 'public', 'data')
foreach ($dir in $DirsToCopy) {
  $srcPath = Join-Path $ProjectRoot $dir
  if (Test-Path $srcPath) {
    Copy-Item -Recurse -Force $srcPath (Join-Path $StagingDir $dir)
  }
}

# Security: NEVER package runtime participant notes, private drafts, or test records
$RuntimeDataDir = Join-Path $StagingDir 'data\runtime'
if (Test-Path $RuntimeDataDir) {
  Remove-Item -Recurse -Force $RuntimeDataDir
}

# Include verification and packaging scripts (no secrets or caches)
$ScriptsToCopy = @('scripts\verify-flow.mjs', 'scripts\package-aiworks.ps1')
foreach ($relScript in $ScriptsToCopy) {
  $srcScript = Join-Path $ProjectRoot $relScript
  if (Test-Path $srcScript) {
    $destScript = Join-Path $StagingDir $relScript
    $destDir = Split-Path -Parent $destScript
    if (-not (Test-Path $destDir)) {
      New-Item -ItemType Directory -Force -Path $destDir | Out-Null
    }
    Copy-Item -Force $srcScript $destScript
  }
}

# Security: Refuse to package if .env.example accidentally contains real secrets
$EnvExamplePath = Join-Path $ProjectRoot '.env.example'
if (Test-Path $EnvExamplePath) {
  $envExContent = Get-Content -Raw -Path $EnvExamplePath
  if ($envExContent -match '(?m)^(ZHIHU_ACCESS_SECRET|DEEPSEEK_API_KEY|ZHIHU_OAUTH_APP_KEY)=\S+') {
    throw "SECURITY ABORT: .env.example contains non-empty secret values! Move secrets to .env.local and clear .env.example before packaging."
  }
}

$FilesToCopy = @(
  'package.json',
  'package-lock.json',
  'next.config.ts',
  'tsconfig.json',
  'tailwind.config.ts',
  'postcss.config.mjs',
  '.env.example',
  'next-env.d.ts',
  'README.md'
)
foreach ($file in $FilesToCopy) {
  $srcFile = Join-Path $ProjectRoot $file
  if (Test-Path $srcFile) {
    Copy-Item -Force $srcFile (Join-Path $StagingDir $file)
  }
}

if ($IncludeEnvLocal) {
  $envLocal = Join-Path $ProjectRoot '.env.local'
  if (Test-Path $envLocal) {
    Write-Warning "Including .env.local inside PRIVATE deployment archive ($ZipPath). NEVER commit or share this zip publicly!"
    Copy-Item -Force $envLocal (Join-Path $StagingDir '.env.local')
  } else {
    Write-Warning ".env.local not found; skipped."
  }
} else {
  Write-Host "    Security: .env.local excluded (recommended: configure ZHIHU_ACCESS_SECRET & DEEPSEEK_API_KEY in platform env settings)." -ForegroundColor Yellow
}

Compress-Archive -Path (Join-Path $StagingDir '*') -DestinationPath $ZipPath -CompressionLevel Optimal
Remove-Item -Recurse -Force $StagingDir

$ZipInfo = Get-Item $ZipPath
Write-Host "==> Package created: $ZipPath ($([math]::Round($ZipInfo.Length / 1MB, 2)) MB)" -ForegroundColor Green

if ($CopyToDesktop) {
  $DesktopPath = [Environment]::GetFolderPath('Desktop')
  $DesktopZip = Join-Path $DesktopPath 'kanshan-breaker-aiworks.zip'
  Copy-Item -Force $ZipPath $DesktopZip
  Write-Host "==> Copied to Desktop: $DesktopZip" -ForegroundColor Green
}
