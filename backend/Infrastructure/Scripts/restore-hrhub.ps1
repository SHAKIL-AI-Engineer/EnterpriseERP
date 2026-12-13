<#
.SYNOPSIS
    Restores an HRHub .bak file into SQL Server and writes a table inventory.

.DESCRIPTION
    1. Copies the .bak into the SQL Server instance's own backup folder, so the
       SQL Server service account can read it (it usually cannot read files on
       a user's Desktop).
    2. Restores it as database HRHub, replacing an existing HRHub (WITH REPLACE),
       moving its data/log files into the instance's default data folder.
    3. Writes hrhub-inventory.csv next to this script: every schema, table and
       row count in the restored database.

    Run from an elevated (Run as Administrator) Windows PowerShell:
      powershell -ExecutionPolicy Bypass -File backend\Infrastructure\Scripts\restore-hrhub.ps1
#>
param(
    [string]$BackupFile = 'C:\Users\shaki\Desktop\SHAKIL\Backup\hrhubMain_13122026_184045\hrhubMain_13122026_184045.Bak',
    [string]$Server     = 'SHAKIL\SQLEXPRESS',
    [string]$Database   = 'HRHub',
    [string]$User       = 'sa',
    [string]$Password
)

$ErrorActionPreference = 'Stop'

if (-not $Password) {
    $secure   = Read-Host "Password for $User on $Server" -AsSecureString
    $Password = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}

function Invoke-Sql {
    param([string]$Sql, [string]$Db = 'master', [switch]$Table)
    $cs = "Server=$Server;Database=$Db;User Id=$User;Password=$Password;Encrypt=True;TrustServerCertificate=True"
    $conn = New-Object System.Data.SqlClient.SqlConnection $cs
    $conn.Open()
    try {
        $cmd = $conn.CreateCommand()
        $cmd.CommandText = $Sql
        $cmd.CommandTimeout = 0
        if ($Table) {
            $dt = New-Object System.Data.DataTable
            $dt.Load($cmd.ExecuteReader())
            return ,$dt
        }
        [void]$cmd.ExecuteNonQuery()
    } finally { $conn.Close() }
}

if (-not (Test-Path -LiteralPath $BackupFile)) { throw "Backup file not found: $BackupFile" }

# 1. Copy the .bak where the SQL Server service can read it.
$paths = Invoke-Sql -Table -Sql "SELECT CAST(SERVERPROPERTY('InstanceDefaultBackupPath') AS nvarchar(4000)) AS BackupPath, CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(4000)) AS DataPath, CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(4000)) AS LogPath"
$backupDir = $paths.Rows[0].BackupPath
$dataDir   = $paths.Rows[0].DataPath
$logDir    = $paths.Rows[0].LogPath
$serverBak = Join-Path $backupDir (Split-Path $BackupFile -Leaf)
Write-Host "Copying backup to $serverBak"
Copy-Item -LiteralPath $BackupFile -Destination $serverBak -Force

# 2. Restore with each logical file moved into the instance's folders.
$esc = $serverBak.Replace("'", "''")
$files = Invoke-Sql -Table -Sql "RESTORE FILELISTONLY FROM DISK = N'$esc'"
$moves = foreach ($f in $files.Rows) {
    $ext  = [IO.Path]::GetExtension([string]$f.PhysicalName)
    $dir  = if ($f.Type -eq 'L') { $logDir } else { $dataDir }
    $name = "${Database}_$($f.LogicalName)$ext"
    "MOVE N'$(([string]$f.LogicalName).Replace("'", "''"))' TO N'$((Join-Path $dir $name).Replace("'", "''"))'"
}

$exists = (Invoke-Sql -Table -Sql "SELECT COUNT(*) AS N FROM sys.databases WHERE name = N'$Database'").Rows[0].N
if ($exists -gt 0) {
    Write-Host "Closing connections to existing $Database"
    Invoke-Sql -Sql "ALTER DATABASE [$Database] SET SINGLE_USER WITH ROLLBACK IMMEDIATE"
}

Write-Host "Restoring $Database (this can take a while)..."
Invoke-Sql -Sql "RESTORE DATABASE [$Database] FROM DISK = N'$esc' WITH REPLACE, RECOVERY, STATS = 10, $($moves -join ', ')"
Invoke-Sql -Sql "ALTER DATABASE [$Database] SET MULTI_USER"
Write-Host "Restore finished."

# 3. Inventory of the restored database.
$inv = Invoke-Sql -Db $Database -Table -Sql @"
SELECT s.name AS SchemaName, t.name AS TableName, SUM(p.rows) AS RowCount
FROM sys.tables t
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
GROUP BY s.name, t.name
ORDER BY s.name, t.name
"@
$out = Join-Path $PSScriptRoot 'hrhub-inventory.csv'
$inv | Select-Object SchemaName, TableName, RowCount | Export-Csv -NoTypeInformation -Encoding UTF8 -Path $out
Write-Host "$($inv.Rows.Count) tables. Inventory written to $out"
