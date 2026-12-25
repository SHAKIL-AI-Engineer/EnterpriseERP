# ============================================================================
# Enterprise ERP - start ONLY the core services
#
#   3000  web (Next.js)            http://localhost:3000
#   5000  Platform.Host            http://127.0.0.1:5000   (/health, /swagger)
#   5047  NotificationService (Go) http://127.0.0.1:5047   (/health)
#   5050  PunchDataService (Go)    http://127.0.0.1:5050   (/health)
#   8060  ImportExportService (Go) http://127.0.0.1:8060   (/health)
#
# Nothing else is started (Merchandising, Store, Cutting, Production, ... stay
# down). Each service opens its own PowerShell window so logs stay visible.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File run-ports.ps1
#   powershell -ExecutionPolicy Bypass -File run-ports.ps1 -SkipBuild
#   run-ports.cmd              (double-click / cmd)
#
# Stop everything with:
#   backend\Infrastructure\Scripts\stop-platform.ps1
# ============================================================================

param(
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$Root      = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Root) { $Root = (Get-Location).Path }
$Backend   = Join-Path $Root "backend"
$Web       = Join-Path $Root "web"
$Central   = Join-Path $Backend "Configuration\connectionstrings.json"
$HostProj  = Join-Path $Backend "Platform.Host\EnterpriseERP.Platform.Host.csproj"

if (-not (Test-Path $HostProj)) { throw "Platform.Host project not found: $HostProj" }
if (-not (Test-Path $Central))  { throw "connectionstrings.json not found: $Central" }
if (-not (Test-Path (Join-Path $Web "package.json"))) { throw "web not found: $Web" }

function Stop-Port {
    param([int]$Port)
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    foreach ($procId in ($conns | Select-Object -ExpandProperty OwningProcess -Unique)) {
        if ($procId -and $procId -gt 0) {
            Write-Host "  freeing port $Port (stopping PID $procId)"
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
        }
    }
}

function Wait-HttpOk {
    param(
        [string]$Url,
        [int]$MaxSeconds = 180,
        [string]$Label = "service"
    )
    $deadline = (Get-Date).AddSeconds($MaxSeconds)
    Write-Host "  waiting for $Label at $Url ..."
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
            if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 500) {
                Write-Host "  OK: $Label"
                return $true
            }
        } catch { }
        Start-Sleep -Seconds 2
    }
    Write-Warning "  $Label did not respond at $Url within ${MaxSeconds}s - check its window."
    return $false
}

function Start-GoService {
    param(
        [string]$Label,
        [string]$ServiceDir,
        [string]$MainPackage,
        [int]$Port
    )
    $dir = Join-Path $Backend $ServiceDir
    if (-not (Test-Path (Join-Path $dir "go.mod"))) {
        Write-Warning "$Label not found at $dir (skipping)."
        return
    }
    $existing = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if ($existing) {
        Write-Host "$Label is already listening on port $Port."
        return
    }
    if (-not (Get-Command go -ErrorAction SilentlyContinue)) {
        Write-Warning "Go is not installed or not on PATH - cannot start $Label."
        return
    }

    Write-Host "Starting $Label on http://127.0.0.1:$Port ..."
    $cmd = "cd `"$dir`"; `$env:ERP_CONNECTIONSTRINGS = '$Central'; go run $MainPackage"
    Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", $cmd) | Out-Null
    Wait-HttpOk -Url "http://127.0.0.1:$Port/health" -MaxSeconds 180 -Label $Label | Out-Null
}

Write-Host "==============================================="
Write-Host " Enterprise ERP - core ports only"
Write-Host " 3000 web | 5000 host | 5047 notify | 5050 punch | 8060 import"
Write-Host "==============================================="

# 1. Free only the ports this script owns.
foreach ($port in 3000, 5000, 5047, 5050, 8060) { Stop-Port -Port $port }
Start-Sleep -Seconds 1

# 2. Build Platform.Host (the Go services are compiled by `go run`).
if (-not $SkipBuild) {
    Write-Host "Building Platform.Host (Release)..."
    dotnet build $HostProj -c Release --nologo
    if ($LASTEXITCODE -ne 0) { throw "Platform.Host build failed (exit $LASTEXITCODE)." }
}

# 3. Go services.
Start-GoService -Label "ImportExportService" -ServiceDir "Services\ImportExportService" -MainPackage "./cmd/api"    -Port 8060
Start-GoService -Label "PunchDataService"    -ServiceDir "Services\PunchDataService"    -MainPackage "./cmd/server" -Port 5050
Start-GoService -Label "NotificationService" -ServiceDir "Services\NotificationService" -MainPackage "./cmd/server" -Port 5047

# 4. Platform.Host.
$hostFlags = if ($SkipBuild) { "-c Release" } else { "-c Release --no-build" }
Write-Host "Starting Platform.Host on http://127.0.0.1:5000 ..."
$backendCmd = "cd `"$Backend`"; `$env:ASPNETCORE_ENVIRONMENT='Development'; `$env:ERP_CONNECTIONSTRINGS='$Central'; dotnet run --project `"$HostProj`" $hostFlags --urls http://127.0.0.1:5000"
Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", $backendCmd) | Out-Null
Wait-HttpOk -Url "http://127.0.0.1:5000/health" -MaxSeconds 180 -Label "Platform.Host" | Out-Null

# 5. Web (no yarn install here - dependencies already exist).
Write-Host "Starting web on http://localhost:3000 ..."
$webCmd = "cd `"$Web`"; yarn dev"
Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", $webCmd) | Out-Null
Wait-HttpOk -Url "http://localhost:3000" -MaxSeconds 120 -Label "web" | Out-Null

Write-Host ""
Write-Host "==============================================="
Write-Host " web              : http://localhost:3000"
Write-Host " Platform.Host    : http://127.0.0.1:5000"
Write-Host "   swagger        : http://127.0.0.1:5000/swagger"
Write-Host " Notification     : http://127.0.0.1:5047"
Write-Host " PunchDataService : http://127.0.0.1:5050"
Write-Host " ImportExport     : http://127.0.0.1:8060"
Write-Host "==============================================="
