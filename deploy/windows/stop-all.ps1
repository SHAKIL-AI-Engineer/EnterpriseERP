# Stops every EnterpriseERP Windows service in reverse dependency order.

[CmdletBinding()]
param(
    [string]$InstallRoot = 'C:\Program Files\EnterpriseERP',
    [int]$TimeoutSeconds = 60
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Common.ps1')

Assert-Admin
$services = Get-ServiceCatalog -InstallRoot $InstallRoot

Write-Step 'Stopping EnterpriseERP services'
foreach ($svc in ($services | Sort-Object startOrder -Descending)) {
    $current = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue
    if (-not $current) {
        Write-Warn "$($svc.serviceName) is not installed"
        continue
    }

    if ($current.Status -eq 'Stopped') {
        Write-Host "    Already stopped: $($svc.serviceName)"
        continue
    }

    Write-Host "    Stopping $($svc.serviceName)"
    Stop-Service -Name $svc.serviceName -Force -ErrorAction SilentlyContinue
    if (-not (Wait-ServiceState -Name $svc.serviceName -State 'Stopped' -TimeoutSeconds $TimeoutSeconds)) {
        Write-Warn "$($svc.serviceName) did not stop within $TimeoutSeconds seconds"
    } else {
        Write-Ok "$($svc.serviceName) stopped"
    }
}

Write-Ok 'Stop sequence complete.'
