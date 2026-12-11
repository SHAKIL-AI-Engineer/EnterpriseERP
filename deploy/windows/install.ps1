# EnterpriseERP Windows production installer.
# Registers every backend, worker, frontend and edge proxy as a Windows Service
# via WinSW, writes production configuration, creates SQL databases, opens the
# public firewall port and starts the stack in dependency order.
#
# Run from an elevated PowerShell prompt:
#   .\install.ps1 -SqlPassword '...'
#
# Re-running upgrades the binaries and keeps the existing JWT key unless
# -RotateJwtKey is supplied.

[CmdletBinding()]
param(
    [string]$Source = '',
    [string]$InstallRoot = 'C:\Program Files\EnterpriseERP',

    [string]$SqlServer = '',
    [ValidateSet('', 'SqlLogin', 'Windows')][string]$SqlAuth = '',
    [string]$SqlUser = '',
    [string]$SqlPassword = '',

    [string]$SuperAdminPassword = '',

    [string]$Redis = '',
    [string]$RedisPassword = '',
    [string]$RabbitMqHost = '',
    [string]$RabbitMqUser = '',
    [string]$RabbitMqPassword = '',

    [int]$PublicPort = 0,
    [int]$TlsPort = 0,
    [string]$PfxPath = '',
    [string]$PfxPassword = '',

    [string]$ServiceAccount = 'LocalSystem',
    [string]$ServiceAccountPassword = '',
    [string]$WinSwPath = '',

    [switch]$RotateJwtKey,
    [switch]$SkipFirewall,
    [switch]$SkipStart
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Common.ps1')

Assert-Admin
Write-Step 'EnterpriseERP Windows installer'

# ---------------------------------------------------------------------------
# Locate the published payload
# ---------------------------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($Source)) {
    $candidates = @(
        (Join-Path $PSScriptRoot 'publish'),
        (Join-Path (Get-RepoRoot) 'artifacts\windows\publish')
    )
    $Source = $candidates | Where-Object { Test-Path (Join-Path $_ 'config\services.json') } | Select-Object -First 1
}

if ([string]::IsNullOrWhiteSpace($Source) -or -not (Test-Path (Join-Path $Source 'config\services.json'))) {
    throw "Published payload not found. Run build.ps1 first, or pass -Source <publish folder>."
}

$Source = (Resolve-Path $Source).Path
$catalogPath = Join-Path $Source 'config\services.json'
$catalog = Read-JsonFile -Path $catalogPath
$services = @($catalog.services | Sort-Object startOrder)
$wellKnown = $catalog.wellKnown

# Fail early on an incomplete payload instead of half-installing the stack.
$required = @(
    (Join-Path $Source 'web\server.js'),
    (Join-Path $Source 'edge\ErpEdgeProxy.exe')
)
foreach ($requiredPath in $required) {
    if (-not (Test-Path $requiredPath)) {
        throw "Incomplete payload: missing $requiredPath. Run build.ps1 without -Skip* switches."
    }
}
if ($services.Count -eq 0) {
    throw "services.json contains no services: $catalogPath"
}

Write-Ok "Payload: $Source"
Write-Ok "Install: $InstallRoot"

# ---------------------------------------------------------------------------
# Merge install settings with the existing production.json
# ---------------------------------------------------------------------------
$configDir = Join-Path $InstallRoot 'config'
$winswDir = Join-Path $InstallRoot 'winsw'
$logsRoot = Join-Path $InstallRoot 'logs'
$prodConfigPath = Join-Path $configDir 'production.json'

foreach ($dir in @($InstallRoot, $configDir, $winswDir, $logsRoot, (Join-Path $InstallRoot 'services'), (Join-Path $InstallRoot 'web'), (Join-Path $InstallRoot 'edge'))) {
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
}

$existing = $null
if (Test-Path $prodConfigPath) {
    $existing = Read-JsonFile -Path $prodConfigPath
    Write-Ok "Reusing settings from $prodConfigPath"
}

$existingSql = Get-Prop $existing 'sql'
$existingRabbit = Get-Prop $existing 'rabbitMq'
$existingTls = Get-Prop $existing 'tls'

$resolvedSqlServer = Resolve-SettingValue -Provided $SqlServer -Stored (Get-Prop $existingSql 'server') -Default 'localhost'
$resolvedSqlAuth = Resolve-SettingValue -Provided $SqlAuth -Stored (Get-Prop $existingSql 'auth') -Default 'SqlLogin'
if ($resolvedSqlAuth -notin @('SqlLogin', 'Windows')) { $resolvedSqlAuth = 'SqlLogin' }
$resolvedSqlUser = Resolve-SettingValue -Provided $SqlUser -Stored (Get-Prop $existingSql 'user') -Default 'sa'
$resolvedSqlPassword = Resolve-SettingValue -Provided $SqlPassword -Stored (Get-Prop $existingSql 'password') -Default ''

if ($resolvedSqlAuth -eq 'SqlLogin' -and [string]::IsNullOrWhiteSpace($resolvedSqlPassword)) {
    $secure = Read-Host -AsSecureString "SQL password for $resolvedSqlUser@$resolvedSqlServer"
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        $resolvedSqlPassword = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

if ([string]::IsNullOrWhiteSpace($ServiceAccountPassword)) {
    $accountName = ConvertTo-NtAccount -Account $ServiceAccount
    $builtIn = @('NT AUTHORITY\SYSTEM', 'NT AUTHORITY\LOCAL SERVICE', 'NT AUTHORITY\NETWORK SERVICE')
    if ($accountName -and $accountName -notin $builtIn) {
        $secure = Read-Host -AsSecureString "Windows password for service account $accountName"
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try {
            $ServiceAccountPassword = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
        } finally {
            [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
        if ([string]::IsNullOrWhiteSpace($ServiceAccountPassword)) {
            throw "A password is required for service account $accountName."
        }
    }
}

$resolvedRedis = Resolve-SettingValue -Provided $Redis -Stored (Get-Prop $existing 'redis') -Default 'localhost:6379'
$resolvedRedisPassword = Resolve-SettingValue -Provided $RedisPassword -Stored (Get-Prop $existing 'redisPassword') -Default ''
$resolvedRabbitHost = Resolve-SettingValue -Provided $RabbitMqHost -Stored (Get-Prop $existingRabbit 'hostName') -Default 'localhost'
$resolvedRabbitUser = Resolve-SettingValue -Provided $RabbitMqUser -Stored (Get-Prop $existingRabbit 'userName') -Default 'erp'
$resolvedRabbitPassword = Resolve-SettingValue -Provided $RabbitMqPassword -Stored (Get-Prop $existingRabbit 'password') -Default 'erp_dev_password'

$resolvedPublicPort = if ($PublicPort -gt 0) { $PublicPort } elseif ((Get-Prop $existing 'publicPort') -gt 0) { [int](Get-Prop $existing 'publicPort') } else { 8080 }
$resolvedTlsPort = if ($TlsPort -gt 0) { $TlsPort } elseif ((Get-Prop $existing 'tlsPort') -gt 0) { [int](Get-Prop $existing 'tlsPort') } else { 8443 }

$resolvedPfxPath = Resolve-SettingValue -Provided $PfxPath -Stored (Get-Prop $existingTls 'pfxPath') -Default ''
$resolvedPfxPassword = Resolve-SettingValue -Provided $PfxPassword -Stored (Get-Prop $existingTls 'pfxPassword') -Default ''
$tlsEnabled = -not [string]::IsNullOrWhiteSpace($resolvedPfxPath)

if ($tlsEnabled) {
    $pfxSource = (Resolve-Path $resolvedPfxPath).Path
    if ([string]::IsNullOrWhiteSpace($resolvedPfxPassword)) {
        $secure = Read-Host -AsSecureString "PFX password (leave empty for none)"
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try {
            $resolvedPfxPassword = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
        } finally {
            [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
    }

    # Keep the certificate inside the ACL-protected install tree so the service
    # account can read it regardless of where the operator copied it from.
    $tlsDir = Join-Path $configDir 'tls'
    if (-not (Test-Path $tlsDir)) { New-Item -ItemType Directory -Path $tlsDir -Force | Out-Null }
    $pfxTarget = Join-Path $tlsDir 'site.pfx'
    if ($pfxSource -ne $pfxTarget) {
        Copy-Item -Path $pfxSource -Destination $pfxTarget -Force
    }
    $resolvedPfxPath = $pfxTarget
    Write-Ok "TLS certificate staged: $pfxTarget"
}

if ($tlsEnabled -and $resolvedPublicPort -eq $resolvedTlsPort) {
    throw 'PublicPort and TlsPort must differ when TLS is enabled.'
}

$jwtKey = $null
if (-not $RotateJwtKey) { $jwtKey = Get-Prop $existing 'jwtSigningKey' }
if ([string]::IsNullOrWhiteSpace($jwtKey)) {
    $jwtKey = New-RandomSecret -Bytes 48
    Write-Warn 'Generated a new JWT signing key. Existing sessions will be invalidated.'
}

# Platform.Host refuses to start against an empty Auth database unless
# ERP_SEED_SUPERADMIN_PASSWORD is set. Reuse the stored secret on upgrades and
# generate one on first install.
$existingSuperAdmin = Get-Prop $existing 'superAdmin'
$resolvedSuperAdminPassword = Resolve-SettingValue -Provided $SuperAdminPassword -Stored (Get-Prop $existingSuperAdmin 'password') -Default ''
if ([string]::IsNullOrWhiteSpace($resolvedSuperAdminPassword)) {
    $resolvedSuperAdminPassword = New-RandomPassword -Length 24
    Write-Warn 'Generated a superadmin password. It is stored in config\production.json and printed at the end.'
}

$jwtIssuer = Resolve-SettingValue -Provided '' -Stored (Get-Prop $wellKnown 'jwtIssuer') -Default 'AuthService'
$jwtAudience = Resolve-SettingValue -Provided '' -Stored (Get-Prop $wellKnown 'jwtAudience') -Default 'Erp.Platform'

$production = [ordered]@{
    generatedAt   = (Get-Date).ToUniversalTime().ToString('o')
    jwtSigningKey = $jwtKey
    superAdmin    = [ordered]@{
        username = 'superadmin'
        password = $resolvedSuperAdminPassword
    }
    sql           = [ordered]@{
        server   = $resolvedSqlServer
        auth     = $resolvedSqlAuth
        user     = $resolvedSqlUser
        password = $resolvedSqlPassword
    }
    redis         = $resolvedRedis
    redisPassword = $resolvedRedisPassword
    rabbitMq      = [ordered]@{
        hostName     = $resolvedRabbitHost
        userName     = $resolvedRabbitUser
        password     = $resolvedRabbitPassword
        exchangeName = 'erp.events'
        exchange     = 'erp.payroll'
    }
    publicPort    = $resolvedPublicPort
    tlsPort       = $resolvedTlsPort
    tls           = [ordered]@{
        enabled     = $tlsEnabled
        pfxPath     = $resolvedPfxPath
        pfxPassword = $resolvedPfxPassword
    }
}

Write-JsonFile -Path $prodConfigPath -Value $production
Write-Ok "Production settings written: $prodConfigPath"

# ---------------------------------------------------------------------------
# Build production connection strings
# ---------------------------------------------------------------------------
$databaseMap = [ordered]@{
    AuthDb              = 'AuthServiceDB'
    CompanyDb           = 'CompanyServiceDB'
    HrDb                = 'HRServiceDB'
    AttendanceDb        = 'AttendanceServiceDB'
    LeaveDb             = 'LeaveServiceDB'
    ShiftDb             = 'ShiftServiceDB'
    PayrollDb           = 'PayrollServiceDB'
    NotificationDb      = 'NotificationServiceDB'
    PunchDataDb         = 'PunchDataDB'
    ImportExportDb      = 'ImportExportDB'
    QualityDb           = 'QualityServiceDB'
    FinishingDb         = 'FinishingServiceDB'
    SecurityDb          = 'SecurityServiceDB'
    AccountsDb          = 'AccountsServiceDB'
    CuttingDb           = 'CuttingServiceDB'
    MerchandisingDb     = 'MerchandisingServiceDB'
    ProcurementDb       = 'ProcurementServiceDB'
    InventoryDb         = 'InventoryServiceDB'
    StoreDb             = 'StoreServiceDB'
    PlanningDb          = 'ProductionPlanningServiceDB'
    SewingDb            = 'SewingServiceDB'
    ProductionPlanningDb = 'ProductionPlanningServiceDB'
    AdministratorDb     = 'AuthServiceDB'
    RemoteZktecoDb      = 'zkteco'
    Redis               = $resolvedRedis
    LocalZktecoMdbPath  = 'C:\Program Files (x86)\ZKTeco\att2000.mdb'
}

$connectionStrings = [ordered]@{}
foreach ($key in $databaseMap.Keys) {
    $dbName = $databaseMap[$key]
    if ($key -eq 'Redis') {
        $redisConnection = $resolvedRedis
        if (-not [string]::IsNullOrWhiteSpace($resolvedRedisPassword) -and $redisConnection -notmatch 'password=') {
            $redisConnection = "$resolvedRedis,password=$resolvedRedisPassword"
        }
        $connectionStrings[$key] = $redisConnection
    } elseif ($key -eq 'LocalZktecoMdbPath') {
        $connectionStrings[$key] = $dbName
    } else {
        $connectionStrings[$key] = New-SqlConnectionString -Server $resolvedSqlServer -Database $dbName -Auth $resolvedSqlAuth -User $resolvedSqlUser -Password $resolvedSqlPassword
    }
}

$connectionStringsJson = [ordered]@{ ConnectionStrings = $connectionStrings }

# ---------------------------------------------------------------------------
# Create SQL databases (EF can create its own, GORM cannot)
# ---------------------------------------------------------------------------
Write-Step 'Ensuring SQL Server databases exist'
$coreDatabases = @($databaseMap.Keys | Where-Object { $_ -notin @('Redis', 'LocalZktecoMdbPath', 'RemoteZktecoDb') } | ForEach-Object { $databaseMap[$_] } | Select-Object -Unique)
Initialize-SqlDatabases -Server $resolvedSqlServer -Auth $resolvedSqlAuth -User $resolvedSqlUser -Password $resolvedSqlPassword -Databases $coreDatabases -OptionalDatabases @($databaseMap['RemoteZktecoDb']) -LogPath (Join-Path $logsRoot 'install.log')

Write-Step 'Preparing install directories'
# Preserve runtime data across upgrades. Keys use the forward-slash form used
# by services.json.
$preserveByFolder = @{
    'services/PlatformHost' = @('uploads')
    'services/ImportExport' = @('data')
}

# ---------------------------------------------------------------------------
# Stop / remove existing services before touching binaries
# ---------------------------------------------------------------------------
$installed = @($services | Where-Object { Test-ServiceExists -Name $_.serviceName })
foreach ($svc in ($installed | Sort-Object startOrder -Descending)) {
    Write-Step "Stopping $($svc.serviceName)"
    $current = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue
    if ($current -and $current.Status -ne 'Stopped') {
        Stop-Service -Name $svc.serviceName -Force -ErrorAction SilentlyContinue
        if (-not (Wait-ServiceState -Name $svc.serviceName -State 'Stopped' -TimeoutSeconds 60)) {
            Write-Warn "$($svc.serviceName) did not stop within 60s; continuing."
        }
    }

    $wrapper = Join-Path $winswDir "$($svc.serviceName).exe"
    if (Test-Path $wrapper) {
        Invoke-Native -FilePath $wrapper -Arguments @('uninstall') -AllowFailure | Out-Null
    } else {
        & sc.exe delete $svc.serviceName | Out-Null
    }
}

# ---------------------------------------------------------------------------
# Copy payload
# ---------------------------------------------------------------------------
Write-Step 'Copying application files'

function Copy-ServiceFolder {
    param(
        [Parameter(Mandatory = $true)][string]$SourceRoot,
        [Parameter(Mandatory = $true)][string]$DestinationRoot,
        [Parameter(Mandatory = $true)][string]$RelativeFolder,
        [string[]]$Keep = @()
    )

    $src = Join-Path $SourceRoot $RelativeFolder
    $dst = Join-Path $DestinationRoot $RelativeFolder
    if (-not (Test-Path $src)) { throw "Missing publish folder: $src" }
    if (-not (Test-Path $dst)) { New-Item -ItemType Directory -Path $dst -Force | Out-Null }

    Get-ChildItem -Path $dst -Force | Where-Object { $_.Name -notin $Keep } | ForEach-Object {
        Remove-TreeWithRetry -Path $_.FullName
    }
    Copy-TreeWithRetry -Source (Join-Path $src '*') -Destination $dst
}

$serviceFolders = @($services | Where-Object { $_.kind -ne 'node' -and $_.key -ne 'edge' } | Select-Object -ExpandProperty folder -Unique)
foreach ($folder in $serviceFolders) {
    $keep = @()
    if ($preserveByFolder.ContainsKey($folder)) { $keep = $preserveByFolder[$folder] }
    Copy-ServiceFolder -SourceRoot $Source -DestinationRoot $InstallRoot -RelativeFolder $folder -Keep $keep
}

# Frontend is fully replaceable.
if (Test-Path (Join-Path $InstallRoot 'web')) {
    Remove-TreeWithRetry -Path (Join-Path $InstallRoot 'web')
}
New-Item -ItemType Directory -Path (Join-Path $InstallRoot 'web') -Force | Out-Null
Copy-TreeWithRetry -Source (Join-Path $Source 'web\*') -Destination (Join-Path $InstallRoot 'web')

# Edge proxy is fully replaceable.
if (Test-Path (Join-Path $InstallRoot 'edge')) {
    Remove-TreeWithRetry -Path (Join-Path $InstallRoot 'edge')
}
New-Item -ItemType Directory -Path (Join-Path $InstallRoot 'edge') -Force | Out-Null
Copy-TreeWithRetry -Source (Join-Path $Source 'edge\*') -Destination (Join-Path $InstallRoot 'edge')

# Runtime folders.
foreach ($dir in @(
    (Join-Path $InstallRoot 'services\PlatformHost\uploads'),
    (Join-Path $InstallRoot 'services\PlatformHost\uploads\user-profiles'),
    (Join-Path $InstallRoot 'services\PlatformHost\uploads\employees'),
    (Join-Path $InstallRoot 'services\ImportExport\data'),
    $logsRoot
)) {
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
}

# ---------------------------------------------------------------------------
# Write production JSON configuration
# ---------------------------------------------------------------------------
Write-Step 'Writing production configuration'
$connectionJsonTargets = @(Get-ChildItem -Path (Join-Path $InstallRoot 'services') -Recurse -Filter 'connectionstrings.json' -File -ErrorAction SilentlyContinue)
foreach ($file in $connectionJsonTargets) {
    Write-JsonFile -Path $file.FullName -Value $connectionStringsJson
}
Write-JsonFile -Path (Join-Path $configDir 'connectionstrings.json') -Value $connectionStringsJson

# Keep the installed catalog in sync with the chosen public port.
$edgeService = $services | Where-Object { $_.key -eq 'edge' }
if ($edgeService) {
    $edgeService.port = $resolvedPublicPort
    $edgeService.health = "http://127.0.0.1:$resolvedPublicPort/edge-health"
    $catalog.services = $services
    Write-JsonFile -Path (Join-Path $configDir 'services.json') -Value $catalog
} else {
    Copy-Item -Path $catalogPath -Destination (Join-Path $configDir 'services.json') -Force
}

$version = 'unknown'
if (Test-Path (Join-Path $Source 'version.txt')) {
    $version = (Get-Content (Join-Path $Source 'version.txt') -Raw).Trim()
}

$publicUrl = if ($tlsEnabled) { "https://$env:COMPUTERNAME`:$resolvedTlsPort" } else { "http://$env:COMPUTERNAME`:$resolvedPublicPort" }
$installInfo = [ordered]@{
    installedAt = (Get-Date).ToUniversalTime().ToString('o')
    version     = $version
    publicPort  = $resolvedPublicPort
    tlsEnabled  = $tlsEnabled
    tlsPort     = $resolvedTlsPort
    publicUrl   = $publicUrl
    installRoot = $InstallRoot
}
Write-JsonFile -Path (Join-Path $configDir 'install.json') -Value $installInfo

# ---------------------------------------------------------------------------
# Register Windows services
# ---------------------------------------------------------------------------
Write-Step 'Registering Windows services'
$winSw = Get-WinSwBinary -WinSwPath $WinSwPath -InstallRoot $InstallRoot

function New-ServiceEnvironment {
    param(
        [Parameter(Mandatory = $true)][object]$Service
    )

    $envMap = [ordered]@{}
    $issuer = $jwtIssuer
    $audience = $jwtAudience

    if ($Service.key -eq 'edge') {
        $envMap['ASPNETCORE_ENVIRONMENT'] = 'Production'
        $envMap['DOTNET_ENVIRONMENT'] = 'Production'
        $envMap['Edge__FrontendUrl'] = 'http://127.0.0.1:3000'
        $envMap['Edge__ApiUrl'] = 'http://127.0.0.1:5000'
        $envMap['Kestrel__Endpoints__Http__Url'] = "http://0.0.0.0:$resolvedPublicPort"
        # Excel/CSV imports are uploaded through the edge proxy.
        $envMap['Kestrel__Limits__MaxRequestBodySize'] = '104857600'
        if ($tlsEnabled) {
            $envMap['Kestrel__Endpoints__Https__Url'] = "https://0.0.0.0:$resolvedTlsPort"
            $envMap['Kestrel__Endpoints__Https__Certificate__Path'] = $resolvedPfxPath
            $envMap['Kestrel__Endpoints__Https__Certificate__Password'] = $resolvedPfxPassword
            $envMap['Edge__RedirectToHttps'] = 'true'
            $envMap['Edge__HttpsPort'] = [string]$resolvedTlsPort
        } else {
            $envMap['Edge__RedirectToHttps'] = 'false'
        }
        return $envMap
    }

    if ($Service.kind -eq 'node') {
        $envMap['NODE_ENV'] = 'production'
        $envMap['PORT'] = '3000'
        $envMap['HOSTNAME'] = '127.0.0.1'
        $envMap['NEXT_TELEMETRY_DISABLED'] = '1'
        return $envMap
    }

    if ($Service.kind -eq 'dotnet') {
        $envMap['ASPNETCORE_ENVIRONMENT'] = 'Production'
        $envMap['DOTNET_ENVIRONMENT'] = 'Production'
        $envMap['Jwt__Issuer'] = $issuer
        $envMap['Jwt__Audience'] = $audience
        $envMap['Jwt__SigningKey'] = $jwtKey

        # Force the production connection strings for every .NET service.
        # Environment variables win over appsettings.json and
        # connectionstrings.json, so services that do not load the shared file
        # (Production Planning, Shipment) still get the right database.
        foreach ($csKey in $connectionStrings.Keys) {
            if ($csKey -eq 'LocalZktecoMdbPath') { continue }
            $envMap["ConnectionStrings__$csKey"] = $connectionStrings[$csKey]
        }
        $envMap['ConnectionStrings__RabbitMQ'] = $resolvedRabbitHost

        if ($Service.key -eq 'platform-host') {
            $envMap['PlatformHost__SkipServiceDatabaseMigrations'] = 'false'
            $envMap['PlatformHost__RunLeaveDatabaseMigration'] = 'true'
            $envMap['Kestrel__Limits__MaxRequestBodySize'] = '104857600'
            $envMap['ERP_SEED_SUPERADMIN_PASSWORD'] = $resolvedSuperAdminPassword
            $envMap['RabbitMQ__HostName'] = $resolvedRabbitHost
            $envMap['RabbitMQ__UserName'] = $resolvedRabbitUser
            $envMap['RabbitMQ__Password'] = $resolvedRabbitPassword
            $envMap['RabbitMQ__ExchangeName'] = 'erp.events'
            $envMap['RabbitMQ__Exchange'] = 'erp.payroll'
        } else {
            $envMap['Database__AutoMigrate'] = 'true'
            $envMap['Database__UseInMemory'] = 'false'
        }

        return $envMap
    }

    if ($Service.kind -eq 'go') {
        $envMap['ASPNETCORE_ENVIRONMENT'] = 'Production'

        if ($Service.key -in @('import-export-api', 'import-export-worker')) {
            $envMap['IMPORTEXPORT_SERVER_ADDRESS'] = '127.0.0.1:8060'
            $envMap['IMPORTEXPORT_CONNECTIONSTRING'] = $connectionStrings['ImportExportDb']
            $envMap['IMPORTEXPORT_COMPANY_CONNECTIONSTRING'] = $connectionStrings['CompanyDb']
            $envMap['IMPORTEXPORT_REDIS'] = $resolvedRedis
            $envMap['IMPORTEXPORT_REDIS_PASSWORD'] = $resolvedRedisPassword
            $envMap['IMPORTEXPORT_JWT_SIGNINGKEY'] = $jwtKey
            $envMap['IMPORTEXPORT_JWT_ISSUER'] = $issuer
            $envMap['IMPORTEXPORT_JWT_AUDIENCE'] = $audience
            $envMap['IMPORTEXPORT_HR_BASE_URL'] = 'http://127.0.0.1:5000/api/v1'
        } elseif ($Service.key -eq 'punch-data') {
            $envMap['PUNCHDATA_SERVER_ADDRESS'] = '127.0.0.1:5050'
            $envMap['PUNCHDATA_CONNECTIONSTRING'] = $connectionStrings['PunchDataDb']
            $envMap['PUNCHDATA_REMOTE_CONNECTIONSTRING'] = $connectionStrings['RemoteZktecoDb']
            $envMap['PUNCHDATA_LOCAL_MDB_PATH'] = $connectionStrings['LocalZktecoMdbPath']
            $envMap['PUNCHDATA_JWT_SIGNINGKEY'] = $jwtKey
            $envMap['PUNCHDATA_JWT_ISSUER'] = $issuer
            $envMap['PUNCHDATA_JWT_AUDIENCE'] = $audience
        } elseif ($Service.key -eq 'notification') {
            $envMap['NOTIFICATION_HOST'] = '127.0.0.1'
            $envMap['NOTIFICATION_PORT'] = '5047'
            $envMap['NOTIFICATION_AUTO_MIGRATE'] = 'true'
            $envMap['NOTIFICATION_DB_CONNECTION'] = $connectionStrings['NotificationDb']
            $envMap['JWT_SIGNING_KEY'] = $jwtKey
        }

        return $envMap
    }

    return $envMap
}

foreach ($svc in $services) {
    $wrapper = New-ServiceWrapper -WinSwBinary $winSw -ServiceId $svc.serviceName
    $envMap = New-ServiceEnvironment -Service $svc
    $xml = New-ServiceXml -Service $svc -InstallRoot $InstallRoot -LogRoot $logsRoot -ServiceAccount $ServiceAccount -ServiceAccountPassword $ServiceAccountPassword -Environment $envMap
    $xmlPath = Join-Path $winswDir "$($svc.serviceName).xml"
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($xmlPath, $xml, $utf8)

    Write-Host "    Installing $($svc.serviceName)"
    $code = Invoke-Native -FilePath $wrapper -Arguments @('install') -AllowFailure
    if ($code -ne 0) {
        throw "WinSW failed to install $($svc.serviceName) (exit $code)."
    }

    & sc.exe config $svc.serviceName start= auto | Out-Null
    & sc.exe failure $svc.serviceName reset= 86400 actions= restart/60000/restart/60000/restart/60000 | Out-Null
}

# Restrict secret-bearing files after the service account has been granted access.
Grant-ServiceAccountAccess -InstallRoot $InstallRoot -ServiceAccount $ServiceAccount
Protect-SecretFile -Path $prodConfigPath -ServiceAccount $ServiceAccount
Protect-SecretFile -Path (Join-Path $configDir 'connectionstrings.json') -ServiceAccount $ServiceAccount
foreach ($file in $connectionJsonTargets) {
    Protect-SecretFile -Path $file.FullName -ServiceAccount $ServiceAccount
}
foreach ($svc in $services) {
    Protect-SecretFile -Path (Join-Path $winswDir "$($svc.serviceName).xml") -ServiceAccount $ServiceAccount
}
if ($tlsEnabled) {
    Protect-SecretFile -Path $resolvedPfxPath -ServiceAccount $ServiceAccount
}

# ---------------------------------------------------------------------------
# Firewall
# ---------------------------------------------------------------------------
if (-not $SkipFirewall) {
    Write-Step 'Configuring Windows Firewall'
    $rules = @()
    $rules += [pscustomobject]@{ Name = 'EnterpriseERP Edge HTTP'; Port = $resolvedPublicPort }
    if ($tlsEnabled) {
        $rules += [pscustomobject]@{ Name = 'EnterpriseERP Edge HTTPS'; Port = $resolvedTlsPort }
    }

    foreach ($rule in $rules) {
        Get-NetFirewallRule -DisplayName $rule.Name -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
        New-NetFirewallRule -DisplayName $rule.Name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $rule.Port -Profile Any | Out-Null
        Write-Ok "Firewall open: TCP $($rule.Port) ($($rule.Name))"
    }
}

# ---------------------------------------------------------------------------
# Start the stack
# ---------------------------------------------------------------------------
if ($SkipStart) {
    Write-Warn 'Services registered but not started (-SkipStart).'
} else {
    Write-Step 'Starting services'
    foreach ($svc in $services) {
        $current = Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue
        if ($current -and $current.Status -ne 'Running') {
            Start-Service -Name $svc.serviceName
        }

        if ($svc.health) {
            $timeout = if ($svc.key -eq 'platform-host') { 420 } else { 240 }
            if (-not (Wait-HttpOk -Url $svc.health -TimeoutSeconds $timeout)) {
                throw "Service $($svc.serviceName) did not become healthy at $($svc.health). See $logsRoot\$($svc.key)."
            }
            Write-Ok "$($svc.serviceName) healthy"
        } else {
            Start-Sleep -Seconds 3
            $state = (Get-Service -Name $svc.serviceName -ErrorAction SilentlyContinue).Status
            if ($state -ne 'Running') {
                Write-Warn "$($svc.serviceName) is $state shortly after start. Check $logsRoot\$($svc.key)."
            } else {
                Write-Ok "$($svc.serviceName) started"
            }
        }
    }
}

Write-Step 'Installation complete'
if ($tlsEnabled) {
    Write-Host "    Open: https://$env:COMPUTERNAME`:$resolvedTlsPort" -ForegroundColor Green
    Write-Host "    HTTP :$resolvedPublicPort redirects to HTTPS." -ForegroundColor DarkGray
} else {
    Write-Host "    Open: http://$env:COMPUTERNAME`:$resolvedPublicPort" -ForegroundColor Green
    Write-Host '    TLS is not configured. Re-run with -PfxPath/-PfxPassword to enable HTTPS.' -ForegroundColor Yellow
}
Write-Host ''
Write-Host '    Initial administrator (used only while AuthServiceDB has no admin):' -ForegroundColor Cyan
Write-Host "      username: superadmin"
Write-Host "      password: $resolvedSuperAdminPassword"
Write-Host '      Change this password after the first login. Also stored in config\production.json.' -ForegroundColor DarkGray
Write-Host "    Logs: $logsRoot" -ForegroundColor DarkGray
