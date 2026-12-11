# Shows Windows service status, listening ports and live health for every
# EnterpriseERP component.

[CmdletBinding()]
param(
    [string]$InstallRoot = 'C:\Program Files\EnterpriseERP',
    [int]$TimeoutSeconds = 5
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Common.ps1')

$services = Get-ServiceCatalog -InstallRoot $InstallRoot
$installInfoPath = Join-Path $InstallRoot 'config\install.json'
$installInfo = $null
if (Test-Path $installInfoPath) { $installInfo = Read-JsonFile -Path $installInfoPath }

$rows = New-Object System.Collections.Generic.List[object]
foreach ($svc in $services) {
    $service = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue
    $status = if ($service) { $service.Status.ToString() } else { 'Not installed' }
    $health = ''

    if ($service -and $service.Status -eq 'Running' -and $svc.health) {
        $code = Get-HttpStatus -Url $svc.health -TimeoutSeconds $TimeoutSeconds
        if ($null -eq $code) { $health = 'unreachable' }
        elseif ($code -lt 400) { $health = "HTTP $code" }
        else { $health = "HTTP $code" }
    } elseif (-not $svc.health -and $status -eq 'Running') {
        $health = 'n/a'
    }

    $rows.Add([pscustomobject]@{
        Component = $svc.key
        Service   = $svc.serviceName
        Port      = if ($svc.port -gt 0) { $svc.port } else { '-' }
        Status    = $status
        Health    = $health
    }) | Out-Null
}

Write-Step 'EnterpriseERP service status'
$rows | Format-Table -AutoSize

if ($installInfo) {
    Write-Host "  Public URL : $($installInfo.publicUrl)" -ForegroundColor Cyan
    Write-Host "  Version    : $($installInfo.version)"
    Write-Host "  Installed  : $($installInfo.installedAt)"
    if ($installInfo.tlsEnabled) {
        Write-Host "  TLS        : enabled (port $($installInfo.tlsPort))" -ForegroundColor Green
    } else {
        Write-Host '  TLS        : disabled' -ForegroundColor Yellow
    }
} else {
    Write-Warn 'config\install.json not found; public URL is unknown.'
}

Write-Host "  Install    : $InstallRoot"
Write-Host "  Logs       : $(Join-Path $InstallRoot 'logs')"
