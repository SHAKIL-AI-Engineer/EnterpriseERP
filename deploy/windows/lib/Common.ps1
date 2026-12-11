# Shared helpers for the EnterpriseERP Windows deployment scripts.
# Windows PowerShell 5.1 compatible.

Set-StrictMode -Version Latest

function Get-DeployRoot {
    # This file lives in <deploy root>\lib, so the deploy root is its parent.
    if ($PSScriptRoot) {
        return (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
    }
    return (Get-Location).Path
}

function Get-RepoRoot {
    # <repo>\deploy\windows -> <repo>
    $deployRoot = Get-DeployRoot
    return (Resolve-Path (Join-Path $deployRoot '..\..')).Path
}

function Get-ArtifactsRoot {
    return (Join-Path (Get-RepoRoot) 'artifacts\windows')
}

function Write-Step {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host ''
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "    OK   $Message" -ForegroundColor Green
}

function Write-Warn {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "    WARN $Message" -ForegroundColor Yellow
}

function Write-Err {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "    ERR  $Message" -ForegroundColor Red
}

function Test-IsAdmin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Assert-Admin {
    if (-not (Test-IsAdmin)) {
        throw 'This script must be run from an elevated PowerShell session (Run as Administrator).'
    }
}

function Read-JsonFile {
    param([Parameter(Mandatory = $true)][string]$Path)
    if (-not (Test-Path $Path)) {
        throw "JSON file not found: $Path"
    }
    return (Get-Content $Path -Raw | ConvertFrom-Json)
}

function Read-JsonRaw {
    param([Parameter(Mandatory = $true)][string]$Path)
    return (Get-Content $Path -Raw -Encoding UTF8 | ConvertFrom-Json)
}

function Get-Prop {
    param(
        [object]$InputObject,
        [Parameter(Mandatory = $true)][string]$Name
    )

    if ($null -eq $InputObject) { return $null }
    $prop = $InputObject.PSObject.Properties[$Name]
    if ($prop) { return $prop.Value }
    return $null
}

function Resolve-SettingValue {
    param(
        [string]$Provided,
        [string]$Stored,
        [string]$Default
    )

    if (-not [string]::IsNullOrWhiteSpace($Provided)) { return $Provided }
    if (-not [string]::IsNullOrWhiteSpace($Stored)) { return $Stored }
    return $Default
}

# Writes UTF-8 JSON without a BOM. Go's encoding/json rejects a BOM, so every
# JSON file consumed by the Go services must be written this way.
function Write-JsonFile {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][object]$Value,
        [int]$Depth = 10
    )

    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }

    $json = $Value | ConvertTo-Json -Depth $Depth
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $json, $utf8)
}

function Get-ServiceCatalog {
    param([Parameter(Mandatory = $true)][string]$InstallRoot)

    $candidates = @(
        (Join-Path $InstallRoot 'config\services.json'),
        (Join-Path (Get-DeployRoot) 'config\services.json'),
        (Join-Path (Get-DeployRoot) 'publish\config\services.json')
    )

    foreach ($candidate in $candidates) {
        if (Test-Path $candidate) {
            $catalog = Read-JsonFile -Path $candidate
            return @($catalog.services | Sort-Object startOrder)
        }
    }

    throw "services.json not found. Looked in: $($candidates -join ', ')"
}

# Services, antivirus scanners and the Next.js build can briefly hold handles on
# files just written or deleted. Retry file-system mutations instead of failing
# an otherwise valid deployment.
function Remove-TreeWithRetry {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [int]$Attempts = 5,
        [int]$DelaySeconds = 2
    )

    if (-not (Test-Path $Path)) { return }
    for ($i = 1; $i -le $Attempts; $i++) {
        try {
            Remove-Item -Path $Path -Recurse -Force -ErrorAction Stop
            return
        } catch {
            if ($i -eq $Attempts) { throw }
            Start-Sleep -Seconds $DelaySeconds
        }
    }
}

function Copy-TreeWithRetry {
    param(
        [Parameter(Mandatory = $true)][string]$Source,
        [Parameter(Mandatory = $true)][string]$Destination,
        [int]$Attempts = 5,
        [int]$DelaySeconds = 2
    )

    for ($i = 1; $i -le $Attempts; $i++) {
        try {
            Copy-Item -Path $Source -Destination $Destination -Recurse -Force -ErrorAction Stop
            return
        } catch {
            if ($i -eq $Attempts) { throw }
            Start-Sleep -Seconds $DelaySeconds
        }
    }
}

function Invoke-Native {    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @(),
        [string]$WorkingDirectory,
        [string]$LogPath,
        [switch]$AllowFailure
    )

    $oldLocation = $null
    if ($WorkingDirectory) {
        $oldLocation = Get-Location
        Set-Location $WorkingDirectory
    }

    $oldErrorAction = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $code = 0
    try {
        $output = & $FilePath @Arguments 2>&1
        $code = $LASTEXITCODE
        if ($null -eq $code) { $code = 0 }
        if ($output) {
            $output | ForEach-Object {
                $line = [string]$_
                Write-Host "    $line"
                if ($LogPath) {
                    Add-Content -Path $LogPath -Value $line -Encoding UTF8
                }
            }
        }
    } finally {
        $ErrorActionPreference = $oldErrorAction
        if ($oldLocation) {
            Set-Location $oldLocation
        }
    }

    if (-not $AllowFailure -and $code -ne 0) {
        throw "Command failed ($code): $FilePath $($Arguments -join ' ')"
    }

    return $code
}

function Wait-HttpOk {
    param(
        [Parameter(Mandatory = $true)][string]$Url,
        [int]$TimeoutSeconds = 180,
        [int]$IntervalSeconds = 3
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 8 -MaximumRedirection 0 -ErrorAction Stop
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400) {
                return $true
            }
        } catch {
            $statusCode = $null
            if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
                $statusCode = [int]$_.Exception.Response.StatusCode
            }
            if ($statusCode -ge 200 -and $statusCode -lt 400) {
                return $true
            }
        }
        Start-Sleep -Seconds $IntervalSeconds
    }

    return $false
}

function Get-HttpStatus {
    param(
        [Parameter(Mandatory = $true)][string]$Url,
        [int]$TimeoutSeconds = 8
    )

    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSeconds -MaximumRedirection 0 -ErrorAction Stop
        return [int]$response.StatusCode
    } catch {
        if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
            return [int]$_.Exception.Response.StatusCode
        }
        return $null
    }
}

function New-RandomSecret {
    param([int]$Bytes = 48)

    $buffer = New-Object byte[] $Bytes
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($buffer)
    } finally {
        $rng.Dispose()
    }
    return [Convert]::ToBase64String($buffer)
}

# URL/console-safe password with at least one lower, upper and digit character.
function New-RandomPassword {
    param([int]$Length = 20)

    if ($Length -lt 12) { $Length = 12 }
    $lower = 'abcdefghijkmnopqrstuvwxyz'
    $upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
    $digits = '23456789'
    $all = $lower + $upper + $digits
    $bytes = New-Object byte[] ($Length * 4)
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $rng.GetBytes($bytes)
    } finally {
        $rng.Dispose()
    }

    $chars = New-Object System.Collections.Generic.List[char]
    $chars.Add($lower[$bytes[0] % $lower.Length])
    $chars.Add($upper[$bytes[1] % $upper.Length])
    $chars.Add($digits[$bytes[2] % $digits.Length])
    for ($i = 3; $i -lt $Length; $i++) {
        $chars.Add($all[$bytes[$i] % $all.Length])
    }

    # Fisher-Yates shuffle so the guaranteed characters are not at fixed positions.
    for ($i = $chars.Count - 1; $i -gt 0; $i--) {
        $j = $bytes[($Length + $i) % $bytes.Length] % ($i + 1)
        $tmp = $chars[$i]
        $chars[$i] = $chars[$j]
        $chars[$j] = $tmp
    }

    return -join $chars
}

function Protect-SecretFile {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [string]$ServiceAccount
    )

    if (-not (Test-Path $Path)) { return }

    $grants = @(
        'SYSTEM:(F)',
        'BUILTIN\Administrators:(F)'
    )

    if ($ServiceAccount) {
        $account = ConvertTo-NtAccount -Account $ServiceAccount
        if ($account -and $account -ine 'NT AUTHORITY\SYSTEM') { $grants += "$account`:(R)" }
    }

    $icaclsArgs = @($Path, '/inheritance:r')
    foreach ($grant in $grants) {
        $icaclsArgs += '/grant:r'
        $icaclsArgs += $grant
    }

    & icacls @icaclsArgs | Out-Null
}

function ConvertTo-NtAccount {
    param([string]$Account)

    if ([string]::IsNullOrWhiteSpace($Account)) { return $null }

    if ($Account -ieq 'LocalSystem') { return 'NT AUTHORITY\SYSTEM' }
    if ($Account -ieq 'LocalService') { return 'NT AUTHORITY\LOCAL SERVICE' }
    if ($Account -ieq 'NetworkService') { return 'NT AUTHORITY\NETWORK SERVICE' }
    if ($Account -match '^\.\\') { return "$env:COMPUTERNAME\$($Account.Substring(2))" }
    if ($Account -match '\\') { return $Account }
    return "$env:COMPUTERNAME\$Account"
}

function Grant-ServiceAccountAccess {
    param(
        [Parameter(Mandatory = $true)][string]$InstallRoot,
        [Parameter(Mandatory = $true)][string]$ServiceAccount
    )

    $account = ConvertTo-NtAccount -Account $ServiceAccount
    if (-not $account) { return }

    if ($account -ieq 'NT AUTHORITY\SYSTEM') {
        return
    }

    # Read/execute the application tree.
    & icacls $InstallRoot /grant "$account`:(OI)(CI)RX" /T /C /Q | Out-Null

    # Write access only where the services legitimately write.
    $writable = @(
        (Join-Path $InstallRoot 'logs'),
        (Join-Path $InstallRoot 'config'),
        (Join-Path $InstallRoot 'services\PlatformHost\uploads'),
        (Join-Path $InstallRoot 'services\ImportExport\data'),
        (Join-Path $InstallRoot 'services\PunchData')
    )

    foreach ($path in $writable) {
        if (-not (Test-Path $path)) {
            New-Item -ItemType Directory -Path $path -Force | Out-Null
        }
        & icacls $path /grant "$account`:(OI)(CI)M" /T /C /Q | Out-Null
    }

    Write-Ok "Granted service account access to $account"
}

function Get-WinSwBinary {
    param(
        [string]$WinSwPath,
        [string]$InstallRoot
    )

    $expectedHash = '05B82D46AD331CC16BDC00DE5C6332C1EF818DF8CEEFCD49C726553209B3A0DA'
    $winswDir = Join-Path $InstallRoot 'winsw'
    New-Item -ItemType Directory -Path $winswDir -Force | Out-Null
    $target = Join-Path $winswDir 'WinSW.exe'

    if (Test-Path $target) {
        $existingHash = (Get-FileHash -Path $target -Algorithm SHA256).Hash
        if ($existingHash -eq $expectedHash) {
            Write-Ok "WinSW already present: $target"
            return $target
        }
    }

    $source = $null
    if ($WinSwPath) {
        if (-not (Test-Path $WinSwPath)) {
            throw "WinSW path not found: $WinSwPath"
        }
        $source = $WinSwPath
    } else {
        $bundled = Join-Path (Get-DeployRoot) 'winsw\WinSW.exe'
        if (Test-Path $bundled) {
            $source = $bundled
        }
    }

    if (-not $source) {
        Write-Step 'Downloading WinSW v2.12.0'
        $downloadUrl = 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe'
        $temp = Join-Path $env:TEMP 'EnterpriseERP-WinSW-x64.exe'
        Invoke-WebRequest -Uri $downloadUrl -OutFile $temp -UseBasicParsing -TimeoutSec 120
        $source = $temp
    }

    $hash = (Get-FileHash -Path $source -Algorithm SHA256).Hash
    if ($hash -ne $expectedHash) {
        throw "WinSW hash mismatch. Expected $expectedHash but got $hash from $source"
    }

    Copy-Item -Path $source -Destination $target -Force
    Write-Ok "WinSW installed: $target"
    return $target
}

function New-ServiceWrapper {
    param(
        [Parameter(Mandatory = $true)][string]$WinSwBinary,
        [Parameter(Mandatory = $true)][string]$ServiceId
    )

    $winswDir = Split-Path -Parent $WinSwBinary
    $wrapper = Join-Path $winswDir "$ServiceId.exe"

    if (Test-Path $wrapper) {
        Remove-Item -Path $wrapper -Force
    }

    try {
        New-Item -ItemType HardLink -Path $wrapper -Target $WinSwBinary -ErrorAction Stop | Out-Null
    } catch {
        Copy-Item -Path $WinSwBinary -Destination $wrapper -Force
    }

    return $wrapper
}

function Get-XmlEscaped {
    param([string]$Value)
    if ($null -eq $Value) { return '' }
    return [System.Security.SecurityElement]::Escape([string]$Value)
}

# Builds a WinSW 2.x XML config. Environment values carry the production
# secrets and connection strings so no separate env file is needed.
function New-ServiceXml {
    param(
        [Parameter(Mandatory = $true)][object]$Service,
        [Parameter(Mandatory = $true)][string]$InstallRoot,
        [Parameter(Mandatory = $true)][string]$LogRoot,
        [string]$ServiceAccount = 'LocalSystem',
        [string]$ServiceAccountPassword,
        [System.Collections.IDictionary]$Environment = @{},
        [int]$StartTimeoutSeconds = 120,
        [int]$StopTimeoutSeconds = 30,
        [int]$RestartDelaySeconds = 10
    )

    $serviceFolder = Join-Path $InstallRoot $Service.folder
    $exePath = Join-Path $serviceFolder $Service.exe
    $logPath = Join-Path $LogRoot $Service.key
    if (-not (Test-Path $logPath)) {
        New-Item -ItemType Directory -Path $logPath -Force | Out-Null
    }

    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine('<?xml version="1.0" encoding="utf-8"?>')
    [void]$sb.AppendLine('<service>')
    [void]$sb.AppendLine("  <id>$(Get-XmlEscaped $Service.serviceName)</id>")
    [void]$sb.AppendLine("  <name>$(Get-XmlEscaped $Service.displayName)</name>")
    [void]$sb.AppendLine("  <description>$(Get-XmlEscaped $Service.description)</description>")
    [void]$sb.AppendLine("  <executable>$(Get-XmlEscaped $exePath)</executable>")

    if ($Service.args -and @($Service.args).Count -gt 0) {
        $argText = (@($Service.args) | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
        [void]$sb.AppendLine("  <arguments>$(Get-XmlEscaped $argText)</arguments>")
    }

    [void]$sb.AppendLine("  <workingdirectory>$(Get-XmlEscaped $serviceFolder)</workingdirectory>")
    [void]$sb.AppendLine('  <startmode>Automatic</startmode>')
    [void]$sb.AppendLine('  <delayedAutoStart>false</delayedAutoStart>')
    [void]$sb.AppendLine("  <stoptimeout>$StopTimeoutSeconds sec</stoptimeout>")

    foreach ($dep in @($Service.dependsOn)) {
        if ($dep) {
            [void]$sb.AppendLine("  <depend>$(Get-XmlEscaped $dep)</depend>")
        }
    }

    foreach ($key in $Environment.Keys) {
        [void]$sb.AppendLine("  <env name=`"$(Get-XmlEscaped $key)`" value=`"$(Get-XmlEscaped ([string]$Environment[$key]))`" />")
    }

    [void]$sb.AppendLine("  <logpath>$(Get-XmlEscaped $logPath)</logpath>")
    [void]$sb.AppendLine('  <log mode="roll-by-size">')
    [void]$sb.AppendLine('    <sizeThreshold>10240</sizeThreshold>')
    [void]$sb.AppendLine('    <keepFiles>30</keepFiles>')
    [void]$sb.AppendLine('  </log>')
    [void]$sb.AppendLine("  <onfailure action=`"restart`" delay=`"$RestartDelaySeconds sec`" />")
    [void]$sb.AppendLine('  <resetfailure>1 hour</resetfailure>')

    $account = ConvertTo-NtAccount -Account $ServiceAccount
    if ($account -and $account -ine 'NT AUTHORITY\SYSTEM') {
        [void]$sb.AppendLine('  <serviceaccount>')
        [void]$sb.AppendLine("    <username>$(Get-XmlEscaped $account)</username>")
        if ($ServiceAccountPassword) {
            [void]$sb.AppendLine("    <password>$(Get-XmlEscaped $ServiceAccountPassword)</password>")
            [void]$sb.AppendLine('    <allowservicelogon>true</allowservicelogon>')
        }
        [void]$sb.AppendLine('  </serviceaccount>')
    }

    [void]$sb.AppendLine('</service>')

    return $sb.ToString()
}

function Test-ServiceExists {
    param([Parameter(Mandatory = $true)][string]$Name)
    return [bool](Get-Service -Name $Name -ErrorAction SilentlyContinue)
}

function Wait-ServiceState {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$State,
        [int]$TimeoutSeconds = 60
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        $svc = Get-Service -Name $Name -ErrorAction SilentlyContinue
        if ($svc -and $svc.Status.ToString() -eq $State) { return $true }
        Start-Sleep -Milliseconds 750
    }
    return $false
}

function New-SqlConnectionString {
    param(
        [Parameter(Mandatory = $true)][string]$Server,
        [Parameter(Mandatory = $true)][string]$Database,
        [ValidateSet('SqlLogin', 'Windows')][string]$Auth = 'SqlLogin',
        [string]$User,
        [string]$Password,
        [bool]$MultipleActiveResultSets = $true
    )

    $builder = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
    $builder['Data Source'] = $Server
    $builder['Initial Catalog'] = $Database
    $builder['TrustServerCertificate'] = $true
    $builder['Encrypt'] = $true
    if ($MultipleActiveResultSets) {
        $builder['MultipleActiveResultSets'] = $true
    }

    if ($Auth -eq 'Windows') {
        $builder['Integrated Security'] = $true
    } else {
        $builder['User ID'] = $User
        $builder['Password'] = $Password
    }

    return $builder.ConnectionString
}

# Creates the empty SQL Server databases the Go services need (GORM cannot
# create a database, only tables). Uses the in-box .NET Framework SqlClient so
# no sqlcmd/SqlServer PowerShell module is required.
function Initialize-SqlDatabases {
    param(
        [Parameter(Mandatory = $true)][string]$Server,
        [ValidateSet('SqlLogin', 'Windows')][string]$Auth = 'SqlLogin',
        [string]$User,
        [string]$Password,
        [Parameter(Mandatory = $true)][string[]]$Databases,
        [string[]]$OptionalDatabases = @(),
        [string]$LogPath
    )

    $optional = @{}
    foreach ($name in $OptionalDatabases) { $optional[$name] = $true }

    $master = New-SqlConnectionString -Server $Server -Database 'master' -Auth $Auth -User $User -Password $Password -MultipleActiveResultSets $false
    $connection = New-Object System.Data.SqlClient.SqlConnection($master)
    try {
        $connection.Open()
        foreach ($db in $Databases) {
            if ($db -notmatch '^[A-Za-z0-9_]+$') {
                throw "Invalid database name: $db"
            }
            try {
                $cmd = $connection.CreateCommand()
                $cmd.CommandText = "IF DB_ID(N'$db') IS NULL BEGIN CREATE DATABASE [$db]; END"
                $cmd.CommandTimeout = 120
                [void]$cmd.ExecuteNonQuery()
                Write-Host "    DB ready: $db"
                if ($LogPath) { Add-Content -Path $LogPath -Value "DB ready: $db" -Encoding UTF8 }
            } catch {
                if ($optional.ContainsKey($db)) {
                    Write-Warn "Could not create optional database ${db}: $($_.Exception.Message)"
                } else {
                    throw
                }
            }
        }
    } finally {
        $connection.Dispose()
    }
}
