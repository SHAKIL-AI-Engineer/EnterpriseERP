# ============================================================================
# Enterprise ERP - run the four core services in WATCH mode (live reload)
#
#   3000  web (Next.js dev server, HMR)     http://localhost:3000
#   5000  Platform.Host (dotnet watch)      http://127.0.0.1:5000
#   5047  NotificationService (go run)      http://127.0.0.1:5047
#   5050  PunchDataService (air)            http://127.0.0.1:5050
#   8060  ImportExportService (air)         http://127.0.0.1:8060
#
# Edit source and the running service reloads automatically - no manual
# rebuild + restart. Each service opens its own window so logs stay visible.
#
# Requires (already installed in this workspace):
#   - .NET SDK     -> dotnet watch  (hot reload, auto rebuild/restart on save)
#   - Node + yarn  -> next dev      (HMR)
#   - Go + air     -> air           (rebuild + restart on .go change)
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File run-watch.ps1
#   powershell -ExecutionPolicy Bypass -File run-watch.ps1 -SkipWeb
#   powershell -ExecutionPolicy Bypass -File run-watch.ps1 -SkipGo
#   run-watch.cmd              (double-click / cmd)
#
# Stop everything with:
#   backend\Infrastructure\Scripts\stop-platform.ps1
#   (or press Ctrl+C in each service window)
# ============================================================================

param(
    [switch]$SkipWeb,
    [switch]$SkipGo
)

$ErrorActionPreference = "Stop"

$Root     = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Root) { $Root = (Get-Location).Path }
$Backend  = Join-Path $Root "backend"
$Web      = Join-Path $Root "web"
$Central  = Join-Path $Backend "Configuration\connectionstrings.json"
$HostProj = Join-Path $Backend "Platform.Host\EnterpriseERP.Platform.Host.csproj"

if (-not (Test-Path $HostProj)) { throw "Platform.Host project not found: $HostProj" }
if (-not (Test-Path $Central))  { throw "connectionstrings.json not found: $Central" }
if (-not $SkipWeb -and -not (Test-Path (Join-Path $Web "package.json"))) { throw "web not found: $Web" }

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

function Stop-PreviousWatchers {
    # Kill old watch parents so they don't rebuild/restart the ports we free.
    Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Name -eq "air.exe" -or
            ($_.Name -eq "dotnet.exe" -and $_.CommandLine -match "(^|\s)watch(\s|$)")
        } |
        ForEach-Object {
            Write-Host "  stopping previous watcher PID $($_.ProcessId) ($($_.Name))"
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
}

function Wait-HttpOk {
    param(
        [string]$Url,
        [int]$MaxSeconds = 240,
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

function Start-GoWatch {
    param(
        [string]$Label,
        [string]$ServiceDir,
        [string]$MainPackage,
        [int]$Port,
        [string]$AddressEnv,
        [string]$AddressValue = "",
        [switch]$NoAir
    )
    if (-not $AddressValue) { $AddressValue = ":$Port" }
    $dir = Join-Path $Backend $ServiceDir
    if (-not (Test-Path (Join-Path $dir "go.mod"))) {
        Write-Warning "$Label not found at $dir (skipping)."
        return
    }

    if ($NoAir) {
        Write-Host "Starting $Label (go run) on http://127.0.0.1:$Port ..."
        $runner = "go run $MainPackage"
    } elseif (Get-Command air -ErrorAction SilentlyContinue) {
        Write-Host "Starting $Label (air watch) on http://127.0.0.1:$Port ..."
        $runner = "air"
    } else {
        Write-Warning "air not found on PATH - $Label will run without live reload (go run)."
        Write-Warning "Install it with: go install github.com/air-verse/air@latest"
        Write-Host "Starting $Label (go run) on http://127.0.0.1:$Port ..."
        $runner = "go run $MainPackage"
    }

    $cmd = "cd `"$dir`"; `$env:ERP_CONNECTIONSTRINGS = '$Central'; Set-Item -Path 'env:$AddressEnv' -Value '$AddressValue'; $runner"
    Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", $cmd) | Out-Null
    Wait-HttpOk -Url "http://127.0.0.1:$Port/health" -MaxSeconds 300 -Label $Label | Out-Null
}

Write-Host "==============================================="
Write-Host " Enterprise ERP - WATCH mode (live reload)"
Write-Host " 3000 web | 5000 host | 5047 notify | 5050 punch | 8060 import"
Write-Host "==============================================="

# 1. Stop old watchers, then free only the four ports this script owns.
Stop-PreviousWatchers
foreach ($port in 3000, 5000, 5047, 5050, 8060) { Stop-Port -Port $port }
Start-Sleep -Seconds 1

# 2. Go services with air live reload.
if (-not $SkipGo) {
    Start-GoWatch -Label "ImportExportService" -ServiceDir "Services\ImportExportService" -MainPackage "./cmd/api"    -Port 8060 -AddressEnv "IMPORTEXPORT_SERVER_ADDRESS"
    # No .air.toml here (main package is ./cmd/server), so it runs with go run.
    Start-GoWatch -Label "NotificationService" -ServiceDir "Services\NotificationService" -MainPackage "./cmd/server" -Port 5047 -AddressEnv "NOTIFICATION_PORT" -AddressValue "5047" -NoAir
    Start-GoWatch -Label "PunchDataService"    -ServiceDir "Services\PunchDataService"    -MainPackage "./cmd/server" -Port 5050 -AddressEnv "PUNCHDATA_SERVER_ADDRESS"
}

# 3. Platform.Host with dotnet watch (hot reload + auto rebuild/restart).
Write-Host "Starting Platform.Host (dotnet watch) on http://127.0.0.1:5000 ..."
$backendCmd = "cd `"$Backend`"; `$env:ASPNETCORE_ENVIRONMENT='Development'; `$env:ASPNETCORE_URLS='http://127.0.0.1:5000'; `$env:ERP_CONNECTIONSTRINGS='$Central'; dotnet watch --project `"$HostProj`" --no-launch-profile --non-interactive run"
Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", $backendCmd) | Out-Null
Wait-HttpOk -Url "http://127.0.0.1:5000/health" -MaxSeconds 300 -Label "Platform.Host" | Out-Null

# 4. Web with Next.js dev server (HMR).
if (-not $SkipWeb) {
    Write-Host "Starting web (next dev) on http://localhost:3000 ..."
    $webCmd = "cd `"$Web`"; yarn dev"
    Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", $webCmd) | Out-Null
    Wait-HttpOk -Url "http://localhost:3000" -MaxSeconds 180 -Label "web" | Out-Null
}

Write-Host ""
Write-Host "==============================================="
Write-Host " WATCH mode is running - save a file to reload"
Write-Host " web              : http://localhost:3000   (HMR)"
Write-Host " Platform.Host    : http://127.0.0.1:5000   (dotnet watch)"
Write-Host "   swagger        : http://127.0.0.1:5000/swagger"
Write-Host " Notification     : http://127.0.0.1:5047   (go run)"
Write-Host " PunchDataService : http://127.0.0.1:5050   (air)"
Write-Host " ImportExport     : http://127.0.0.1:8060   (air)"
Write-Host "==============================================="
Write-Host " Stop: backend\Infrastructure\Scripts\stop-platform.ps1"
Write-Host "       (or Ctrl+C in each service window)"
Write-Host "==============================================="
