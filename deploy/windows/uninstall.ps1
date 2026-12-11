# Stops and removes every EnterpriseERP Windows service, firewall rule and
# (optionally) the installed files. Databases are never dropped.

[CmdletBinding()]
param(
    [string]$InstallRoot = 'C:\Program Files\EnterpriseERP',
    [switch]$RemoveFiles,
    [switch]$Force,
    [int]$TimeoutSeconds = 60
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Common.ps1')

Assert-Admin
Write-Step 'EnterpriseERP uninstall'

$services = @()
try {
    $services = Get-ServiceCatalog -InstallRoot $InstallRoot
} catch {
    Write-Warn "Service catalog not found: $($_.Exception.Message)"
}

foreach ($svc in ($services | Sort-Object startOrder -Descending)) {
    $current = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue
    if (-not $current) {
        Write-Host "    Not installed: $($svc.serviceName)"
        continue
    }

    if ($current.Status -ne 'Stopped') {
        Write-Host "    Stopping $($svc.serviceName)"
        Stop-Service -Name $svc.serviceName -Force -ErrorAction SilentlyContinue
        Wait-ServiceState -Name $svc.serviceName -State 'Stopped' -TimeoutSeconds $TimeoutSeconds | Out-Null
    }

    $wrapper = Join-Path (Join-Path $InstallRoot 'winsw') "$($svc.serviceName).exe"
    if (Test-Path $wrapper) {
        Write-Host "    Uninstalling $($svc.serviceName)"
        Invoke-Native -FilePath $wrapper -Arguments @('uninstall') -AllowFailure | Out-Null
    } else {
        & sc.exe delete $svc.serviceName | Out-Null
    }
}

Write-Step 'Removing firewall rules'
foreach ($name in @('EnterpriseERP Edge HTTP', 'EnterpriseERP Edge HTTPS')) {
    $rule = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
    if ($rule) {
        $rule | Remove-NetFirewallRule -ErrorAction SilentlyContinue
        Write-Ok "Removed firewall rule: $name"
    }
}

if ($RemoveFiles) {
    if (-not $Force) {
        $answer = Read-Host "Delete all files under '$InstallRoot'? Uploads and import/export data will be lost. Type YES to continue"
        if ($answer -ne 'YES') {
            Write-Warn 'File removal cancelled.'
            return
        }
    }

    if (Test-Path $InstallRoot) {
        Remove-TreeWithRetry -Path $InstallRoot
        Write-Ok "Removed $InstallRoot"
    }
} else {
    Write-Host "    Files kept at $InstallRoot (pass -RemoveFiles to delete them)." -ForegroundColor DarkGray
}

Write-Ok 'Uninstall complete. SQL databases were not modified.'
