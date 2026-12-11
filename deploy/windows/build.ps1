# Builds the complete EnterpriseERP Windows production payload:
#   - .NET 10 self-contained win-x64 services + edge proxy
#   - Go win-x64 binaries (ImportExport API/worker, PunchData, Notification)
#   - Next.js standalone frontend bundled with node.exe
#   - installer/ops scripts and a verified WinSW executable
#
# Output: artifacts\windows\publish  (install.ps1 defaults to it)
#
# Usage:
#   .\build.ps1                 # full build
#   .\build.ps1 -SkipWeb        # backend only
#   .\build.ps1 -Zip            # also create artifacts\EnterpriseERP-windows-x64.zip

[CmdletBinding()]
param(
    [ValidateSet('Release')][string]$Configuration = 'Release',
    [string]$Runtime = 'win-x64',
    [switch]$SkipDotnet,
    [switch]$SkipGo,
    [switch]$SkipWeb,
    [switch]$SkipYarnInstall,
    [switch]$Zip
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Common.ps1')

$repoRoot = Get-RepoRoot
$outputRoot = Get-ArtifactsRoot
$publishRoot = Join-Path $outputRoot 'publish'
$buildLog = Join-Path $outputRoot 'build.log'
$catalogPath = Join-Path $PSScriptRoot 'config\services.json'

if (-not (Test-Path $catalogPath)) { throw "Missing service catalog: $catalogPath" }
$catalog = Read-JsonFile -Path $catalogPath
$services = @($catalog.services | Sort-Object startOrder)

Write-Step 'EnterpriseERP Windows build'
Write-Host "    Repository : $repoRoot"
Write-Host "    Output     : $publishRoot"

# Fail fast on missing toolchains.
foreach ($tool in @('dotnet', 'go', 'node', 'yarn')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Required tool not found on PATH: $tool"
    }
}
if (-not $SkipDotnet) { Write-Host "    dotnet     : $(& dotnet --version)" }
if (-not $SkipGo) { Write-Host "    go         : $((& go version) -replace '^go version ','')" }
if (-not $SkipWeb) { Write-Host "    node       : $(& node --version)"; Write-Host "    yarn       : $(& yarn --version)" }

New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
if (Test-Path $publishRoot) {
    Remove-Item -Path $publishRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $publishRoot -Force | Out-Null
Set-Content -Path $buildLog -Value "EnterpriseERP build $(Get-Date -Format o)" -Encoding UTF8

# ---------------------------------------------------------------------------
# .NET services
# ---------------------------------------------------------------------------
if (-not $SkipDotnet) {
    foreach ($svc in $services) {
        $build = Get-Prop $svc 'build'
        if (-not $build -or (Get-Prop $build 'type') -ne 'dotnet') { continue }

        $project = Join-Path $repoRoot (Get-Prop $build 'project')
        if (-not (Test-Path $project)) { throw "Missing project for $($svc.key): $project" }

        $dest = Join-Path $publishRoot $svc.folder
        New-Item -ItemType Directory -Path $dest -Force | Out-Null

        Write-Step "Publish $($svc.key) (.NET self-contained $Runtime)"
        Invoke-Native -FilePath 'dotnet' -WorkingDirectory $repoRoot -LogPath $buildLog -Arguments @(
            'publish', $project,
            '-c', $Configuration,
            '-r', $Runtime,
            '--self-contained', 'true',
            '-o', $dest,
            '-p:PublishSingleFile=false',
            '--nologo',
            '-v:minimal'
        )
    }

    # Platform.Host references many API projects that each carry an
    # appsettings.json. MSBuild copy order can pick the wrong one, so restore
    # the platform settings explicitly.
    $platformHostDir = Join-Path $publishRoot 'services\PlatformHost'
    $platformSettings = Join-Path $platformHostDir 'appsettings.json'
    $platformSource = Join-Path $repoRoot 'backend\Platform.Host\appsettings.json'
    if (Test-Path $platformHostDir) {
        $valid = $false
        if (Test-Path $platformSettings) {
            try {
                $parsed = Get-Content $platformSettings -Raw | ConvertFrom-Json
                $valid = [bool]$parsed.PSObject.Properties['ReverseProxy']
            } catch { $valid = $false }
        }
        if (-not $valid) {
            Copy-Item -Path $platformSource -Destination $platformSettings -Force
            Write-Warn 'Restored Platform.Host appsettings.json after publish.'
        }
    }
}

# ---------------------------------------------------------------------------
# Go services
# ---------------------------------------------------------------------------
if (-not $SkipGo) {
    $env:CGO_ENABLED = '0'
    $env:GOOS = 'windows'
    $env:GOARCH = 'amd64'

    foreach ($svc in $services) {
        $build = Get-Prop $svc 'build'
        if (-not $build -or (Get-Prop $build 'type') -ne 'go') { continue }

        $moduleDir = Join-Path $repoRoot (Get-Prop $build 'module')
        $package = Get-Prop $build 'package'
        $outputName = Get-Prop $build 'output'
        if (-not (Test-Path $moduleDir)) { throw "Missing Go module for $($svc.key): $moduleDir" }

        $dest = Join-Path $publishRoot $svc.folder
        New-Item -ItemType Directory -Path $dest -Force | Out-Null
        $outFile = Join-Path $dest $outputName

        Write-Step "Build $($svc.key) (Go $Runtime)"
        Invoke-Native -FilePath 'go' -WorkingDirectory $moduleDir -LogPath $buildLog -Arguments @(
            'build', '-trimpath', '-ldflags', '-s -w', '-o', $outFile, $package
        )

        foreach ($asset in @(Get-Prop $build 'assets')) {
            if ([string]::IsNullOrWhiteSpace($asset)) { continue }
            $assetPath = Join-Path $moduleDir $asset
            if (-not (Test-Path $assetPath)) {
                Write-Warn "Asset not found for $($svc.key): $assetPath"
                continue
            }
            if ((Get-Item $assetPath).PSIsContainer) {
                Copy-Item -Path $assetPath -Destination $dest -Recurse -Force
            } else {
                Copy-Item -Path $assetPath -Destination $dest -Force
            }
        }
    }

    # Runtime folders (kept empty in the payload; install.ps1 also ensures them).
    New-Item -ItemType Directory -Path (Join-Path $publishRoot 'services\ImportExport\data') -Force | Out-Null
}

# ---------------------------------------------------------------------------
# Next.js frontend
# ---------------------------------------------------------------------------
if (-not $SkipWeb) {
    $webRoot = Join-Path $repoRoot 'web'
    if (-not (Test-Path $webRoot)) { throw "Missing web project: $webRoot" }

    $env:NEXT_TELEMETRY_DISABLED = '1'
    $env:NEXT_PUBLIC_API_URL = '/api/v1'
    $env:BACKEND_ORIGIN = 'http://127.0.0.1:5000'
    # NODE_ENV=production makes Yarn 1 skip devDependencies, which breaks the
    # postinstall (patch-package) and TypeScript/Tailwind build. Next sets
    # NODE_ENV=production for the build itself and WinSW sets it at runtime.
    Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue

    if (-not $SkipYarnInstall) {
        Write-Step 'Install frontend dependencies'
        Invoke-Native -FilePath 'yarn' -WorkingDirectory $webRoot -LogPath $buildLog -Arguments @(
            'install', '--frozen-lockfile', '--non-interactive'
        )
    }

    # Turbopack incremental state can reference font/module maps from a previous
    # toolchain run and fail the build. Production builds always start clean.
    $nextDir = Join-Path $webRoot '.next'
    if (Test-Path $nextDir) {
        Write-Step 'Clean Next.js build output'
        Remove-Item -Path $nextDir -Recurse -Force
    }

    Write-Step 'Build Next.js standalone frontend'
    Invoke-Native -FilePath 'yarn' -WorkingDirectory $webRoot -LogPath $buildLog -Arguments @('build')

    $standalone = Join-Path $webRoot '.next\standalone'
    if (-not (Test-Path (Join-Path $standalone 'server.js'))) {
        throw "Next.js standalone output not found at $standalone"
    }

    $webDest = Join-Path $publishRoot 'web'
    New-Item -ItemType Directory -Path $webDest -Force | Out-Null
    Get-ChildItem -Path $standalone -Force | ForEach-Object {
        Copy-Item -Path $_.FullName -Destination $webDest -Recurse -Force
    }

    # Static chunks and public files are not copied into standalone by Next.
    New-Item -ItemType Directory -Path (Join-Path $webDest '.next') -Force | Out-Null
    Copy-Item -Path (Join-Path $webRoot '.next\static') -Destination (Join-Path $webDest '.next\static') -Recurse -Force
    if (Test-Path (Join-Path $webRoot 'public')) {
        Copy-Item -Path (Join-Path $webRoot 'public') -Destination (Join-Path $webDest 'public') -Recurse -Force
    }

    # Bundle the Node runtime so the target server needs no Node install.
    $nodeExe = (Get-Command node).Source
    New-Item -ItemType Directory -Path (Join-Path $webDest 'node') -Force | Out-Null
    Copy-Item -Path $nodeExe -Destination (Join-Path $webDest 'node\node.exe') -Force
}

# ---------------------------------------------------------------------------
# Payload metadata + install scripts
# ---------------------------------------------------------------------------
New-Item -ItemType Directory -Path (Join-Path $publishRoot 'config') -Force | Out-Null
Copy-Item -Path $catalogPath -Destination (Join-Path $publishRoot 'config\services.json') -Force
New-Item -ItemType Directory -Path (Join-Path $publishRoot 'services\PlatformHost\uploads') -Force | Out-Null

$gitHash = 'nogit'
try {
    $gitHash = (& git -C $repoRoot rev-parse --short HEAD 2>$null)
    if (-not $gitHash) { $gitHash = 'nogit' }
} catch { $gitHash = 'nogit' }
$version = "$(Get-Date -Format 'yyyyMMdd-HHmm')-$gitHash"
Set-Content -Path (Join-Path $publishRoot 'version.txt') -Value $version -Encoding ASCII

# Copy the deployment scripts next to publish\ so the output folder is a
# self-contained distribution.
$scriptFiles = @(
    'build.ps1', 'install.ps1', 'uninstall.ps1', 'start-all.ps1', 'stop-all.ps1',
    'status.ps1', 'healthcheck.ps1', 'migrate.ps1', 'README.md'
)
foreach ($name in $scriptFiles) {
    $source = Join-Path $PSScriptRoot $name
    if (Test-Path $source) {
        Copy-Item -Path $source -Destination (Join-Path $outputRoot $name) -Force
    }
}
New-Item -ItemType Directory -Path (Join-Path $outputRoot 'lib') -Force | Out-Null
Copy-Item -Path (Join-Path $PSScriptRoot 'lib\Common.ps1') -Destination (Join-Path $outputRoot 'lib\Common.ps1') -Force
New-Item -ItemType Directory -Path (Join-Path $outputRoot 'config') -Force | Out-Null
Copy-Item -Path $catalogPath -Destination (Join-Path $outputRoot 'config\services.json') -Force

# Verified WinSW payload so install.ps1 does not need internet access.
$winSwDir = Join-Path $outputRoot 'winsw'
New-Item -ItemType Directory -Path $winSwDir -Force | Out-Null
$winSwTarget = Join-Path $winSwDir 'WinSW.exe'
$winSwHash = '05B82D46AD331CC16BDC00DE5C6332C1EF818DF8CEEFCD49C726553209B3A0DA'
if (-not (Test-Path $winSwTarget) -or (Get-FileHash -Path $winSwTarget -Algorithm SHA256).Hash -ne $winSwHash) {
    Write-Step 'Fetching WinSW v2.12.0'
    $temp = Join-Path $env:TEMP 'EnterpriseERP-WinSW-x64.exe'
    if (-not (Test-Path $temp) -or (Get-FileHash -Path $temp -Algorithm SHA256).Hash -ne $winSwHash) {
        Invoke-WebRequest -Uri 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe' -OutFile $temp -UseBasicParsing -TimeoutSec 120
    }
    if ((Get-FileHash -Path $temp -Algorithm SHA256).Hash -ne $winSwHash) {
        throw 'WinSW download hash mismatch.'
    }
    Copy-Item -Path $temp -Destination $winSwTarget -Force
}
Write-Ok "WinSW: $winSwTarget"

if ($Zip) {
    $zipPath = Join-Path $outputRoot '..\EnterpriseERP-windows-x64.zip'
    if (Test-Path $zipPath) { Remove-Item -Path $zipPath -Force }
    Write-Step 'Creating distribution zip'
    Compress-Archive -Path (Join-Path $outputRoot '*') -DestinationPath $zipPath -CompressionLevel Optimal -Force
    Write-Ok "Zip: $zipPath"
}

Write-Step 'Build complete'
Write-Host "    Payload : $publishRoot"
Write-Host "    Version : $version"
Write-Host ''
Write-Host '    Next steps (elevated PowerShell):' -ForegroundColor Cyan
Write-Host "      cd `"$outputRoot`""
Write-Host "      .\install.ps1 -SqlPassword '<sql-password>'"
Write-Host '      .\healthcheck.ps1'
