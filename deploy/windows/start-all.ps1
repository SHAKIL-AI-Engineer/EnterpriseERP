# Starts every EnterpriseERP Windows service in dependency order and waits for
# its health endpoint unless -SkipHealth is supplied.

[CmdletBinding()]
param(
    [string]$InstallRoot = 'C:\Program Files\EnterpriseERP',
    [switch]$SkipHealth
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Common.ps1')

Assert-Admin
$services = Get-ServiceCatalog -InstallRoot $InstallRoot

Write-Step 'Starting EnterpriseERP services'
foreach ($svc in $services) {
    $current = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue
    if (-not $current) {
        Write-Err "$($svc.serviceName) is not installed. Run install.ps1 first."
        exit 1
    }

    if ($current.Status -ne 'Running') {
        Write-Host "    Starting $($svc.serviceName)"
        Start-Service -Name $svc.serviceName
    } else {
        Write-Host "    Already running: $($svc.serviceName)"
    }

    if (-not $SkipHealth -and $svc.health) {
        $timeout = if ($svc.key -eq 'platform-host') { 420 } else { 240 }
        if (-not (Wait-HttpOk -Url $svc.health -TimeoutSeconds $timeout)) {
            Write-Err "$($svc.serviceName) did not become healthy at $($svc.health)."
            exit 1
        }
        Write-Ok "$($svc.serviceName) healthy"
    } elseif (-not $SkipHealth) {
        Start-Sleep -Seconds 3
        $state = (Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue).Status
        if ($state -ne 'Running') {
            Write-Warn "$($svc.serviceName) is $state shortly after start."
        } else {
            Write-Ok "$($svc.serviceName) started"
        }
    }
}

Write-Ok 'All services are running.'
