# EnterpriseERP — Windows production build & deployment

This folder contains everything required to build and run the complete
EnterpriseERP stack natively on Windows Server: Platform.Host and every
satellite API, the Go services, the Next.js frontend and a public edge proxy.

There is **no IIS dependency** and **no .NET/Node/Go runtime installation on the
target server**:

- .NET services are published **self-contained `win-x64`**.
- Go services are compiled to native Windows executables.
- The Next.js frontend ships with its own `node.exe`.
- Every process is wrapped in a Windows Service with **WinSW v2.12.0**
  (auto-start, restart on failure, log rotation).

```
                        TCP 8080 / 8443  (public, firewall opened by install.ps1)
                                   |
                          +--------v---------+
                          |   ErpEdgeProxy   |  Kestrel + YARP, TLS termination
                          +---+----------+---+
                              |          |
                /api/*,       |          |   everything else
                /uploads/*    |          |
                     +--------v--+    +--v-----------+
                     | Platform  |    |   ErpWeb     |  Next.js standalone + node.exe
                     |   Host    |    | 127.0.0.1:3000
                     |  :5000    |
                     +-----+-----+
                           |            (loopback only)
    +----------------------+-----------------------+
    |          |           |          |            |
 Merchandising ...    ImportExport  PunchData   Notification
 Procurement, Inventory, Store, Cutting, Planning, Sewing, Shipment (dotnet)
 ImportExport API/Worker, PunchData, Notification (Go)
                           |
              SQL Server / Redis / RabbitMQ
```

Only the edge proxy listens on a public interface. Every backend service binds
`127.0.0.1`, so a leaked port cannot be reached from the network.

---

## 1. Prerequisites

### Build machine (this repository)

| Tool | Tested version |
|------|----------------|
| .NET SDK | 10.0.404 |
| Go | 1.27.4 |
| Node.js | 26.x |
| Yarn | 1.22.x |
| Git (optional, for version stamp) | any |

### Target Windows server

- Windows Server 2019/2022/2025 or Windows 10/11 (x64).
- **Windows PowerShell 5.1** (`powershell.exe`). The scripts use the in-box
  `System.Data.SqlClient` for the database bootstrap; PowerShell 7 is not
  supported for `install.ps1`/`migrate.ps1`.
- **SQL Server** reachable from the server (SQL login or Windows auth).
  With `-SqlAuth Windows`, grant a SQL Server login to the account the services
  run as (`NT AUTHORITY\SYSTEM` by default) — the installer runs as your
  elevated user, but the services run under the service account.
- **Redis** reachable (ImportExport worker/API use it; other services fall back
  to in-process caches when it is unavailable).
- **RabbitMQ** reachable (Quality/Security integration events; services start
  even if it is temporarily offline).
- A TLS certificate in `.pfx` format for production HTTPS.
- Outbound internet access is **not** required by `install.ps1` if the payload
  contains `winsw\WinSW.exe` (the build bundles it).

### Databases

`install.ps1` creates every database it needs (EF Core and GORM can create
tables but SQL Server databases must exist first). Databases are **never**
dropped by any script.

---

## 2. Build the distribution

Run from the repository root in a normal PowerShell prompt:

```powershell
cd deploy\windows
.\build.ps1
```

Optional switches:

| Switch | Effect |
|--------|--------|
| `-SkipDotnet` / `-SkipGo` / `-SkipWeb` | Build only part of the stack |
| `-SkipYarnInstall` | Skip `yarn install` (node_modules already present) |
| `-Zip` | Also produce `artifacts\EnterpriseERP-windows-x64.zip` |

Output:

```
artifacts\windows\
  publish\                 <- install payload (services, web, edge, config, version.txt)
  config\services.json
  lib\Common.ps1
  winsw\WinSW.exe          <- SHA256 verified v2.12.0
  build.ps1  install.ps1  uninstall.ps1  start-all.ps1  stop-all.ps1
  status.ps1 healthcheck.ps1 migrate.ps1 README.md
```

Copy the whole `artifacts\windows` folder (or the zip) to the server. The
frontend is built with:

- `NEXT_PUBLIC_API_URL=/api/v1` (same-origin through the edge proxy)
- `BACKEND_ORIGIN=http://127.0.0.1:5000` (Next.js rewrite target)

These are compile-time values; rebuild the frontend if the internal Platform
Host URL changes.

---

## 3. Install

Open **PowerShell as Administrator** on the target server, from the folder that
contains `install.ps1`:

```powershell
cd C:\Deploy\EnterpriseERP
.\install.ps1 -SqlPassword '<sql-password>'
```

The installer:

1. Validates the payload and merges settings with
   `C:\Program Files\EnterpriseERP\config\production.json` (created on first
   run, reused on upgrades).
2. Generates (or reuses) a 64-character JWT signing key and a bootstrap
   `superadmin` password, and writes both into `production.json`.
3. Creates all SQL Server databases that do not exist yet.
4. Copies the application files, preserving `PlatformHost\uploads` and
   `ImportExport\data`.
5. Writes UTF-8 (no BOM) production `connectionstrings.json` into every .NET
   service folder and passes the same values as environment variables.
6. Downloads/uses WinSW, generates one XML per service, installs and starts
   them in dependency order.
7. Waits for each health endpoint and reports the public URL.

### Common parameter sets

SQL login (default):

```powershell
.\install.ps1 -SqlServer 'localhost' -SqlUser 'sa' -SqlPassword '...'
```

SQL Server with Windows authentication (the service runs as `LocalSystem`):

```powershell
.\install.ps1 -SqlAuth Windows
```

Remote infrastructure:

```powershell
.\install.ps1 `
  -SqlServer 'sql01.corp.local' -SqlUser 'erp_app' -SqlPassword '...' `
  -Redis 'redis01.corp.local:6379' `
  -RabbitMqHost 'rabbit01.corp.local' -RabbitMqUser 'erp' -RabbitMqPassword '...' `
  -PublicPort 8080
```

HTTPS with a PFX certificate:

```powershell
.\install.ps1 `
  -SqlPassword '...' `
  -PfxPath 'C:\Certs\erp.pfx' -PfxPassword '...' `
  -PublicPort 8080 -TlsPort 8443
```

With TLS enabled, `http://host:8080` redirects to `https://host:8443`.

Dedicated service account instead of `LocalSystem`:

```powershell
.\install.ps1 -ServiceAccount 'DOMAIN\svc_erp' -ServiceAccountPassword '...' -SqlPassword '...'
```

The account is granted read/execute on the install tree and modify rights only
on `logs`, `config`, `services\PlatformHost\uploads`, `services\ImportExport\data`
and `services\PunchData`.

Install without starting (prepare, then start manually):

```powershell
.\install.ps1 -SqlPassword '...' -SkipStart
.\start-all.ps1
```

| Parameter | Default |
|-----------|---------|
| `-InstallRoot` | `C:\Program Files\EnterpriseERP` |
| `-SqlServer` | `localhost` |
| `-SqlAuth` | `SqlLogin` |
| `-SqlUser` | `sa` |
| `-SuperAdminPassword` | auto-generated on first install, reused afterwards |
| `-Redis` | `localhost:6379` |
| `-RedisPassword` | empty |
| `-RabbitMqHost` | `localhost` |
| `-RabbitMqUser` / `-RabbitMqPassword` | `erp` / `erp_dev_password` |
| `-PublicPort` | `8080` |
| `-TlsPort` | `8443` |
| `-ServiceAccount` | `LocalSystem` |
| `-RotateJwtKey` | off (existing key kept) |
| `-SkipFirewall` | off |
| `-SkipStart` | off |
| `-WinSwPath` | bundled `winsw\WinSW.exe` |

After installation:

```
C:\Program Files\EnterpriseERP\
  config\        production.json, connectionstrings.json, services.json, install.json
  services\      PlatformHost + satellite APIs + Go services
  web\           Next.js standalone + node.exe
  edge\          ErpEdgeProxy
  winsw\         WinSW.exe + one EXE/XML pair per service
  logs\          one folder per service (WinSW), install.log, migrate.log
```

`production.json` and the per-service XML files contain secrets and are ACL'd
to `SYSTEM`, `Administrators` and the chosen service account.

### First login

Platform.Host seeds `superadmin` on the first start against an empty
`AuthServiceDB`. The installer supplies the password via
`ERP_SEED_SUPERADMIN_PASSWORD` and prints it at the end of the run (also stored
as `superAdmin.password` in `config\production.json`, readable by an elevated
administrator). Pass `-SuperAdminPassword '...'` to choose it yourself. Change
it from the UI after the first login; existing passwords are never overwritten
by later installs.

---

## 4. Day-2 operations

```powershell
.\status.ps1          # service state, ports, health, public URL
.\healthcheck.ps1     # non-zero exit if anything is down/unhealthy
.\start-all.ps1       # start in dependency order + wait for health
.\stop-all.ps1        # stop in reverse dependency order
.\migrate.ps1         # create missing DBs, start services, apply migrations
```

`status.ps1` / `healthcheck.ps1` read `config\services.json`, so a changed public
port is reflected automatically.

Health endpoints (loopback only):

| Service | URL |
|---------|-----|
| Platform.Host | `http://127.0.0.1:5000/health` |
| Edge proxy | `http://127.0.0.1:8080/edge-health` |
| Web | `http://127.0.0.1:3000/login` |
| Merchandising | `:5288/health` |
| Procurement | `:5060/health` |
| Inventory | `:5041/health` |
| Store | `:5042/health` |
| Cutting | `:5044/health` |
| Production Planning | `:5043/health` |
| Sewing | `:5130/health` |
| Shipment | `:5140/health` |
| ImportExport | `:8060/health` |
| PunchData | `:5050/health` |
| Notification | `:5047/health` |

Logs: `C:\Program Files\EnterpriseERP\logs\<service-key>\`.

Windows services are named `ErpPlatformHost`, `ErpMerchandising`,
`ErpProcurement`, `ErpInventory`, `ErpStore`, `ErpCutting`,
`ErpProductionPlanning`, `ErpSewing`, `ErpShipment`, `ErpImportExport`,
`ErpImportExportWorker`, `ErpPunchData`, `ErpNotification`, `ErpWeb`,
`ErpEdgeProxy`.

---

## 5. Upgrade

```powershell
# On the build machine
cd deploy\windows
.\build.ps1 -Zip

# On the server (unpack the new payload somewhere)
.\install.ps1 -Source 'C:\Deploy\EnterpriseERP-20261207' -SqlPassword '...'
```

The installer stops services in reverse order, replaces binaries, keeps
`uploads`/`data`, reuses the existing JWT key and production settings, and
starts everything again. Re-run `.\migrate.ps1` before exposing the new
release if migrations should be applied in a controlled window.

### Rollback

Keep the previous payload folder. Re-run `install.ps1 -Source <old payload>`.
The JWT key and SQL data are preserved. If the rollback must invalidate all
sessions, add `-RotateJwtKey`.

---

## 6. TLS

1. Copy the `.pfx` to the server, e.g. `C:\Certs\erp.pfx`.
2. Install or upgrade with `-PfxPath` and `-PfxPassword`.
3. Open `https://<server>:<TlsPort>`.

Notes:

- The PFX must include the private key and match the DNS name users browse to.
- `install.ps1` copies the PFX to `config\tls\site.pfx` inside the protected
  install tree, so the service account does not need access to your certificate
  source folder.
- The HTTP port stays open for the HTTP→HTTPS redirect; pass `-SkipFirewall` if
  you terminate TLS further upstream instead.
- The certificate path/password are stored in `config\production.json` and in
  the edge service XML (ACL-restricted). Re-run `install.ps1` with the new PFX
  before the old certificate expires.
- `Edge__RedirectToHttps`, HSTS and the Kestrel HTTPS endpoint are set
  automatically.

---

## 7. Configuration reference

`config\services.json` is the single catalog: build metadata (`build.type`,
project/module/package/output/assets), runtime `folder`/`exe`/`args`, `port`,
`health`, `startOrder` and `dependsOn`. Add a service here and re-run
`build.ps1` + `install.ps1`.

Environment variables injected per service (excerpt):

| Service kind | Variables |
|--------------|-----------|
| All .NET | `ASPNETCORE_ENVIRONMENT=Production`, `Jwt__Issuer`, `Jwt__Audience`, `Jwt__SigningKey`, `ConnectionStrings__<key>` for every database, `ConnectionStrings__RabbitMQ` |
| Platform.Host | `PlatformHost__SkipServiceDatabaseMigrations=false`, `PlatformHost__RunLeaveDatabaseMigration=true`, `ERP_SEED_SUPERADMIN_PASSWORD`, `RabbitMQ__*` |
| Satellite .NET | `Database__AutoMigrate=true`, `Database__UseInMemory=false` |
| ImportExport | `IMPORTEXPORT_SERVER_ADDRESS`, `IMPORTEXPORT_CONNECTIONSTRING`, `IMPORTEXPORT_COMPANY_CONNECTIONSTRING`, `IMPORTEXPORT_REDIS`, `IMPORTEXPORT_REDIS_PASSWORD`, `IMPORTEXPORT_JWT_*`, `IMPORTEXPORT_HR_BASE_URL` |
| PunchData | `PUNCHDATA_SERVER_ADDRESS`, `PUNCHDATA_CONNECTIONSTRING`, `PUNCHDATA_REMOTE_CONNECTIONSTRING`, `PUNCHDATA_LOCAL_MDB_PATH`, `PUNCHDATA_JWT_*` |
| Notification | `NOTIFICATION_HOST=127.0.0.1`, `NOTIFICATION_PORT=5047`, `NOTIFICATION_AUTO_MIGRATE=true`, `NOTIFICATION_DB_CONNECTION`, `JWT_SIGNING_KEY` |
| Web | `NODE_ENV=production`, `PORT=3000`, `HOSTNAME=127.0.0.1` |
| Edge | `Edge__FrontendUrl`, `Edge__ApiUrl`, `Edge__RedirectToHttps`, `Kestrel__Endpoints__*` |

Secrets are stored in WinSW XML instead of a separate env file so the service
manager passes them only to the child process.

The edge proxy and Platform.Host accept request bodies up to **100 MB**
(`Kestrel__Limits__MaxRequestBodySize`, set by `install.ps1`). Raise it in
`deploy\windows\install.ps1` and in `edge\appsettings.json` if you import larger
workbooks.

### Database map

| Connection string | Database |
|-------------------|----------|
| `AuthDb`, `AdministratorDb` | `AuthServiceDB` |
| `CompanyDb` | `CompanyServiceDB` |
| `HrDb` | `HRServiceDB` |
| `AttendanceDb` | `AttendanceServiceDB` |
| `LeaveDb` | `LeaveServiceDB` |
| `ShiftDb` | `ShiftServiceDB` |
| `PayrollDb` | `PayrollServiceDB` |
| `QualityDb` | `QualityServiceDB` |
| `FinishingDb` | `FinishingServiceDB` |
| `SecurityDb` | `SecurityServiceDB` |
| `AccountsDb` | `AccountsServiceDB` |
| `CuttingDb` | `CuttingServiceDB` |
| `MerchandisingDb` | `MerchandisingServiceDB` |
| `ProcurementDb` | `ProcurementServiceDB` |
| `InventoryDb` | `InventoryServiceDB` |
| `StoreDb` | `StoreServiceDB` |
| `PlanningDb` | `ProductionPlanningServiceDB` |
| `SewingDb` | `SewingServiceDB` |
| `PunchDataDb` | `PunchDataDB` |
| `ImportExportDb` | `ImportExportDB` |
| `NotificationDb` | `NotificationServiceDB` |
| `RemoteZktecoDb` | `zkteco` (optional, ZKTeco sync) |

`LocalZktecoMdbPath` points at the local ZKTeco `att2000.mdb` when punch data is
read from a local file.

---

## 8. Uninstall

```powershell
.\uninstall.ps1                 # stop + remove services and firewall rules
.\uninstall.ps1 -RemoveFiles    # also delete C:\Program Files\EnterpriseERP (asks for confirmation)
```

SQL databases and their data are never touched.

---

## 9. Troubleshooting

| Symptom | Check |
|---------|-------|
| A service is `Stopped` right after install | `logs\<key>\*.log`; the health URL in the error message |
| `WinSW failed to install` | Run elevated; ensure no service with the same name exists (`sc.exe query`) |
| Platform.Host not healthy | SQL reachability, `logs\platform-host`; first run applies migrations and can take several minutes |
| ImportExport worker restarts | Redis must be reachable; check `logs\import-export-worker` |
| 502 from the edge proxy | Frontend or Platform.Host not running; `status.ps1` |
| Large import fails with HTTP 413 | Raise `Kestrel__Limits__MaxRequestBodySize` (default 100 MB) for the edge proxy and Platform.Host |
| `Login` works but API calls fail | JWT key differs between processes; re-run `install.ps1` (it reuses `config\production.json`) |
| Database login failed | `-SqlAuth`/credentials, SQL Server TCP enabled, firewall |
| Port already in use | `Get-NetTCPConnection -LocalPort <port>`; change `-PublicPort`/service port in `services.json` |
| Certificate error | PFX password, private key, hostname mismatch |
| Service account cannot write | Re-run `install.ps1` with the same `-ServiceAccount` (grants ACLs) |

Useful commands:

```powershell
Get-Service Erp*
Get-Content 'C:\Program Files\EnterpriseERP\logs\platform-host\*.log' -Tail 100
Get-NetTCPConnection -State Listen | Where-Object LocalPort -in 5000,3000,8080,8443
Invoke-WebRequest http://127.0.0.1:5000/health -UseBasicParsing
```

---

## 10. Security checklist

- [ ] TLS configured (`-PfxPath`) and HTTP redirects to HTTPS.
- [ ] `C:\Program Files\EnterpriseERP\config` ACL limited (installer does this).
- [ ] SQL login uses a least-privilege application user, not `sa`, in production.
- [ ] Initial `superadmin` password changed after the first login.
- [ ] Redis/RabbitMQ require authentication and are not exposed publicly.
- [ ] Windows Firewall exposes only `PublicPort`/`TlsPort`.
- [ ] Antivirus exclusions or scan policy reviewed for the application tree.
- [ ] `config\production.json` backed up to a secrets store; it contains the JWT
      key and infrastructure passwords.
- [ ] Certificate renewal scheduled; re-run `install.ps1` with the new PFX.
- [ ] `healthcheck.ps1` scheduled (Task Scheduler) and alerting on exit code 1.
