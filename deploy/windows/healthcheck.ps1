# Probes every EnterpriseERP health endpoint and exits non-zero if any
# component is stopped or unhealthy. Suitable for monitoring/automation.

[CmdletBinding()]
param(
    [string]$InstallRoot = 'C:\Program Files\EnterpriseERP',
    [int]$TimeoutSeconds = 8
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Common.ps1')

$services = Get-ServiceCatalog -InstallRoot $InstallRoot
$failures = New-Object System.Collections.Generic.List[string]

Write-Step 'EnterpriseERP health check'
foreach ($svc in $services) {
    $service = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue

    if (-not $service) {
        Write-Err "$($svc.serviceName): not installed"
        $failures.Add("$($svc.serviceName): not installed")
        continue
    }

    if ($service.Status -ne 'Running') {
        Write-Err "$($svc.serviceName): $($service.Status)"
        $failures.Add("$($svc.serviceName): $($service.Status)")
        continue
    }

    if (-not $svc.health) {
        Write-Ok "$($svc.serviceName): running (no health endpoint)"
        continue
    }

    $code = Get-HttpStatus -Url $svc.health -TimeoutSeconds $TimeoutSeconds
    if ($null -eq $code) {
        Write-Err "$($svc.serviceName): unreachable at $($svc.health)"
        $failures.Add("$($svc.serviceName): unreachable")
    } elseif ($code -ge 400) {
        Write-Err "$($svc.serviceName): HTTP $code at $($svc.health)"
        $failures.Add("$($svc.serviceName): HTTP $code")
    } else {
        Write-Ok "$($svc.serviceName): HTTP $code"
    }
}

if ($failures.Count -gt 0) {
    Write-Host ''
    Write-Err "$($failures.Count) component(s) unhealthy."
    exit 1
}

Write-Host ''
Write-Ok 'All components healthy.'
