# Ensures SQL databases exist and lets every service apply its EF migrations /
# GORM AutoMigrate at startup. Services are started in dependency order and
# health-checked; use -StopAfter to stop them again afterwards.
#
# EnterpriseERP applies migrations at startup (idempotent). This script is the
# explicit production migration step: run it before exposing a new release.

[CmdletBinding()]
param(
    [string]$InstallRoot = 'C:\Program Files\EnterpriseERP',
    [switch]$StopAfter,
    [int]$TimeoutSeconds = 420
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Common.ps1')

Assert-Admin
Write-Step 'EnterpriseERP database migration'

$prodPath = Join-Path $InstallRoot 'config\production.json'
if (-not (Test-Path $prodPath)) {
    throw "Missing $prodPath. Run install.ps1 first."
}

$prod = Read-JsonFile -Path $prodPath
$sql = Get-Prop $prod 'sql'
$server = Get-Prop $sql 'server'
$auth = Get-Prop $sql 'auth'
$user = Get-Prop $sql 'user'
$password = Get-Prop $sql 'password'
if (-not $server) { throw 'production.json has no sql.server value.' }
if (-not $auth) { $auth = 'SqlLogin' }

$csPath = Join-Path $InstallRoot 'config\connectionstrings.json'
if (-not (Test-Path $csPath)) {
    throw "Missing $csPath. Run install.ps1 first."
}
$cs = (Read-JsonFile -Path $csPath).ConnectionStrings
$dbNames = New-Object System.Collections.Generic.List[string]
foreach ($prop in $cs.PSObject.Properties) {
    if ($prop.Name -in @('Redis', 'LocalZktecoMdbPath', 'RemoteZktecoDb')) { continue }
    if ([string]::IsNullOrWhiteSpace([string]$prop.Value)) { continue }
    $builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder($prop.Value)
    $name = $builder['Initial Catalog']
    if ($name -and -not $dbNames.Contains($name)) { $dbNames.Add($name) | Out-Null }
}

$optionalDatabases = @('zkteco')
if ($dbNames.Count -gt 0) {
    Write-Step 'Creating missing databases'
    Initialize-SqlDatabases -Server $server -Auth $auth -User $user -Password $password -Databases $dbNames.ToArray() -OptionalDatabases $optionalDatabases -LogPath (Join-Path $InstallRoot 'logs\migrate.log')
} else {
    Write-Warn 'No database names found in connectionstrings.json.'
}

$services = Get-ServiceCatalog -InstallRoot $InstallRoot
Write-Step 'Starting services so they can apply migrations'
foreach ($svc in $services) {
    $current = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue
    if (-not $current) {
        throw "$($svc.serviceName) is not installed. Run install.ps1 first."
    }

    if ($current.Status -ne 'Running') {
        Write-Host "    Starting $($svc.serviceName)"
        Start-Service -Name $svc.serviceName
    }

    if ($svc.health) {
        $timeout = if ($svc.key -eq 'platform-host') { $TimeoutSeconds } else { 240 }
        if (-not (Wait-HttpOk -Url $svc.health -TimeoutSeconds $timeout)) {
            throw "$($svc.serviceName) did not become healthy after migrations. See $(Join-Path $InstallRoot "logs\$($svc.key)")."
        }
        Write-Ok "$($svc.serviceName) healthy"
    } else {
        Start-Sleep -Seconds 2
        Write-Ok "$($svc.serviceName) started"
    }
}

if ($StopAfter) {
    Write-Step 'Stopping services (-StopAfter)'
    foreach ($svc in ($services | Sort-Object startOrder -Descending)) {
        $current = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue
        if ($current -and $current.Status -ne 'Stopped') {
            Stop-Service -Name $svc.serviceName -Force -ErrorAction SilentlyContinue
            Wait-ServiceState -Name $svc.serviceName -State 'Stopped' -TimeoutSeconds 60 | Out-Null
            Write-Ok "$($svc.serviceName) stopped"
        }
    }
}

Write-Ok 'Migration pass complete.'
