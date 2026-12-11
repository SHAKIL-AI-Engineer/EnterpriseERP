# Repository Audit — EnterpriseERP (Phase 1)

| | |
|---|---|
| Audit date | 2026-12-11 |
| Commit audited | `11aaa44` (master) |
| Scope | Whole repository: `backend/`, `web/`, `deploy/`, `docs/` |
| Method | Static reading of source, migrations, configuration and scripts. **No code was changed. No build or test was run in this phase.** |

Companion documents:

- [DATA_INTEGRITY_AUDIT.md](DATA_INTEGRITY_AUDIT.md): punches, attendance, HR history, payroll
- [COMPLIANCE_BUYER_SEPARATION_AUDIT.md](COMPLIANCE_BUYER_SEPARATION_AUDIT.md): compliance module, Buyer Auditor, scopes
- [DATABASE_VERSIONING_AUDIT.md](DATABASE_VERSIONING_AUDIT.md): schema, data, policy and calculation versions
- [../architecture/CURRENT_ARCHITECTURE.md](../architecture/CURRENT_ARCHITECTURE.md)
- [../architecture/PROPOSED_ARCHITECTURE.md](../architecture/PROPOSED_ARCHITECTURE.md)
- [../architecture/IMPLEMENTATION_ROADMAP.md](../architecture/IMPLEMENTATION_ROADMAP.md)

Severity scale: **Critical** means business facts can be lost or falsified, or a credential is exposed. **High** means a required control is missing or can be bypassed. **Medium** means a control is weak or incomplete. **Low** means hygiene or maintainability.

---

## 1. What the repository contains

### 1.1 Runtime shape

There is a "microservices" source layout, but production runs as a **modular monolith**:

- `backend/Platform.Host` (ASP.NET Core) loads the controllers and DbContexts of Auth, Company, HR, Attendance, Leave, Shift, Payroll, Finishing, Quality, Security, Accounts and Compliance **in one process** (`Platform.Host/Program.cs:93-160`). Each module keeps its own SQL Server database and DbContext.
- Cross-module calls are in-process adapters in `Platform.Host/Integration/*` (for example `PayrollInProcessEmployeeClient`) and `Platform.Host/Compliance/ComplianceDataSource.cs`.
- YARP inside Platform.Host proxies to two Go services: **PunchDataService** (biometric ingestion, GORM) and **ImportExportService** (Excel import and export). A separate Go **NotificationService** runs on :5047.
- `backend/ApiGateway/Gateway.Api` is a YARP gateway at :5000 that routes by path.
- Merchandising, Cutting, Sewing, ProductionPlanning, Procurement, Inventory, Store and Shipment are **standalone** APIs with their own RabbitMQ publishers.
- `backend/Services/MicroserviceShells/*` holds 13 placeholder projects. They are listed in the solution, but nothing in Platform.Host or the deploy config references them.
- `web/` is Next.js 16 / React 19. Route gating is in `web/proxy.ts` and `web/lib/auth/access-config.ts`.

### 1.2 Module inventory relevant to this audit

| Module | Location | DB | Migrations | Tests ([Fact]/[Theory]) |
|---|---|---|---|---|
| Auth | `Services/AuthService` | AuthServiceDB | 2 folders, 1 each (duplicate folder layout) | 6 |
| Company | `Services/CompanyService` | CompanyServiceDB | 7 | 0 |
| HR (Employee) | `Services/HRService` | HRServiceDB | 10 | 26 |
| Attendance | `Services/AttendanceService` | AttendanceServiceDB | 11 | 47 |
| Shift | `Services/ShiftService` | ShiftServiceDB | 8 | 5 |
| Leave | `Services/LeaveService` | LeaveServiceDB | 1 | 1 |
| Payroll | `Services/PayrollService` | PayrollServiceDB | 5 | 17 |
| Compliance (rules, Buyer Auditor) | `Services/ComplianceService` | schema `compliance` | 1 | 32 |
| PunchData (Go) | `Services/PunchDataService` | PunchDataDB | **GORM AutoMigrate** | Go tests not inventoried |
| Finishing, Quality | `Services/*` | own DBs | **none — `EnsureCreated`** | 5 / 4 |

Test counts are the number of `[Fact]`/`[Theory]` attributes. They were **counted, not run**.

### 1.3 Things that are not present

- **No CI/CD pipeline.** There is no `.github/`, Azure, GitLab or Jenkins config. Deployment is the manual `deploy/windows/*.ps1`.
- **No transactional outbox.** Every publisher writes to RabbitMQ directly after `SaveChanges` (for example `PayrollHandlers.cs:278`, `publisher.PublishAsync`), so a crash between the two loses the event.
- **No Factory entity.** "Factory" is represented only by the free-text `EmployeeJobInfo.WorkLocation`. Company has Floor, Line, Section and Group, but no Factory.
- **No Buyer domain.** Buyer standards are rows in the same `compliance.RuleSets` table as legal rules, separated only by `Category = "Buyer"`.
- **No report snapshots.** Every compliance or auditor report is recomputed live from current data.
- **No calculation-engine version identifiers** anywhere.

---

## 2. Cross-cutting findings

Findings specific to integrity, compliance separation and versioning are in the companion documents. This section covers repository-wide problems.

### RA-01 — Production database credentials committed to git
- **Severity:** Critical
- **Files:** `backend/Configuration/connec.txt`; `backend/Configuration/connectionstrings.json`; `backend/Services/ImportExportService/appsettings.json`; most `appsettings*.json`; `backend/BuildingBlocks/Erp.BuildingBlocks.Hosting/jwt.platform.json`
- **Current behaviour:** Connection strings use the SQL Server `sa` login with plain-text passwords. `connec.txt` names a real machine instance and a non-trivial password. The JWT signing key is the placeholder `CHANGE_THIS_TO_A_LONG_RANDOM_SECRET_KEY_32+`.
- **Risk:** Anyone with repository access has full control of every database. That defeats every database-level integrity control proposed in this audit, because `sa` can disable triggers and rewrite history. A guessable JWT key lets anyone mint tokens for any role, including SuperAdmin.
- **Recommendation:** Rotate the SA password now. Delete `connec.txt` and the real values from tracked files, and purge them from git history if the repository is ever shared. Load connection strings and the JWT key from environment variables or user-secrets / DPAPI on the Windows host. Give each service its own least-privilege SQL login (see DI-12). Fail startup outside Development when the JWT key equals the placeholder or is shorter than 32 bytes.
- **Dependencies:** `run-without-docker.ps1`, `deploy/windows/config/services.json` and `install.ps1` must inject the values instead.
- **Migration impact:** None to schema. This is an operations change.
- **Tests:** A startup test that fails when the placeholder key is used outside Development, and a repository secret scan in CI.

### RA-02 — Production schema migrations run automatically at startup
- **Severity:** High
- **File / class:** `backend/Platform.Host/Program.cs:483-620` (top-level statements)
- **Current behaviour:** Unless `PlatformHost:SkipServiceDatabaseMigrations=true`, startup calls `MigrateAsync()` on Company, HR, Auth, Attendance, Leave, Shift, Payroll, Security, Accounts and Compliance. It calls `EnsureCreatedAsync()` for Finishing and Quality. The HR migration **swallows** "pending model changes" and starts anyway (`Program.cs:510`). Startup also runs raw DDL outside EF: `AdministratorDbContext.InitializeAsync`, `HrOperationsDbContext.InitializeAsync` (`Administration/HrOperationsController.cs:18`) and `AccountApprovalSchema.EnsureAsync`. PunchDataService calls GORM `AutoMigrate` on every start (`internal/db/db.go:82`).
- **Risk:** Schema changes are applied without review, backup or staging. A destructive migration runs the moment a binary is deployed. Raw-DDL tables are invisible to `__EFMigrationsHistory`, so schema version cannot be reconstructed. `EnsureCreated` databases can never be migrated later.
- **Recommendation:** Default `SkipServiceDatabaseMigrations` to `true` outside Development. Generate idempotent SQL scripts (`dotnet ef migrations script --idempotent`) per context, review them, back up, then apply through `deploy/windows/migrate.ps1`. Convert the raw-DDL tables and Finishing/Quality to real EF migrations, with a baseline migration for existing databases. Replace GORM AutoMigrate with versioned SQL migrations (for example golang-migrate).
- **Dependencies:** `deploy/windows/migrate.ps1` already exists and should become the only path.
- **Migration impact:** A baseline "already applied" migration is needed for Finishing, Quality, `hr.Operations` and the account-approval tables on existing databases.
- **Tests:** A CI job that runs `dotnet ef migrations has-pending-model-changes` for every context. A staging migration rehearsal.

### RA-03 — Sample data seeded into empty production databases
- **Severity:** Medium
- **File:** `backend/Platform.Host/Program.cs:519-575`
- **Current behaviour:** If HR has no employees, startup creates "Sample Employee" `EMP-0001` with a basic salary of 50,000. If Company is empty, it creates "Default Company". It then seeds `superadmin`.
- **Risk:** A fabricated employee and salary enter the factual record and can appear in payroll and compliance reports.
- **Recommendation:** Only seed sample data when `ASPNETCORE_ENVIRONMENT=Development` or an explicit `--seed-demo` flag is set. Keep reference data (grades, roles, permissions) as idempotent seeders.
- **Migration impact:** None. Existing sample rows need a one-off manual review.
- **Tests:** A host-startup test in the Production environment asserting no employee is created.

### RA-04 — Swagger always on; static `/uploads` served without authentication
- **Severity:** High
- **File:** `backend/Platform.Host/Program.cs:423-431` (`UseStaticFiles` with `/uploads`) and `:459` (`UseSwagger` unconditionally)
- **Current behaviour:** `UseStaticFiles` is registered **before** `UseAuthentication`, so anyone can download any file under `uploads/`. That includes employee profile photos and **signatures** (`uploads/employees/{id}/signature.webp`) and company documents. Three such PII files are also **committed to git** (`backend/Platform.Host/uploads/...`). The Swagger UI and JSON are published in every environment.
- **Risk:** Employee PII and signature images are exposed to unauthenticated users and to Buyer Auditors. The Buyer Auditor allow-list permits all non-`/api/` paths (CB-06).
- **Recommendation:** Serve uploads through an authorised controller that checks company and employee scope. Remove the uploads folder from git and add it to `.gitignore`. Enable Swagger only in Development, or behind an admin policy.
- **Migration impact:** None. The frontend image URLs must change to the authorised endpoint.
- **Tests:** An anonymous GET on an upload returns 401, a cross-company GET returns 403, and a Buyer Auditor GET returns 403.

### RA-05 — No CI pipeline; tests and builds are not gated
- **Severity:** High
- **Current behaviour:** There is no pipeline. 209 test attributes exist across 15 projects but nothing runs them automatically. Two Go services have no test gate.
- **Recommendation:** Add a pipeline that runs `dotnet build`, `dotnet test`, `go test ./...`, `yarn build`, the pending-migration check (RA-02) and a secret scan (RA-01).
- **Tests:** The pipeline is the test.

### RA-06 — Placeholder and duplicate projects
- **Severity:** Low
- **Files:** `backend/Services/MicroserviceShells/*` (13 projects); `AuthService.Infrastructure/Erp/Auth/Infrastructure/Persistence/Migrations` vs `AuthService.Infrastructure/Erp.Auth.Infrastructure.Persistence/Migrations`
- **Current behaviour:** The shell projects compile but are not hosted or deployed. Auth has two migration folders, which suggests two migration assemblies or namespaces.
- **Risk:** Confusion over where the real implementation lives. Auth migrations may be applied out of order or partially.
- **Recommendation:** Confirm with the owner that the shells are unused, then remove them in a separate change. Consolidate Auth migrations into one folder after checking `__EFMigrationsHistory` on a real database. **This audit does not propose deleting anything until that is confirmed.**
- **Tests:** The solution builds after removal.

### RA-07 — No outbox; cross-module events can be lost or duplicated
- **Severity:** Medium (High once an Audit Service consumes events)
- **Files:** `Services/*/Infrastructure/EventBus/RabbitMqIntegrationEventPublisher.cs`, `Services/LeaveService/LeaveService.Infrastructure/Messaging/RabbitMqJsonPublisher.cs`, `PayrollHandlers.cs` (`PayrollProcessedEvent`)
- **Current behaviour:** The publisher is called after `SaveChanges`, outside the transaction. There is no inbox or deduplication on consumers.
- **Risk:** An audit trail built on events would have gaps, and downstream ledgers (Accounts) can double-post.
- **Recommendation:** Add a per-database `OutboxMessages` table written in the same transaction, a relay hosted service, and an `InboxMessages(MessageId)` unique key on consumers. Start with Payroll, Attendance and HR.
- **Migration impact:** One additive table per database.
- **Tests:** An event that is written but not yet published is published after restart. A consumer that receives the same MessageId twice applies it once.

### RA-08 — Business timestamps stored as Dhaka wall-clock with `DateTimeKind.Unspecified`
- **Severity:** Medium
- **File:** `backend/BuildingBlocks/Erp.BuildingBlocks.SharedKernel/BusinessTime.cs:46` (`BusinessTime.Now`); used by history capture (`AttendanceDbContext.CaptureHistory`, `PayrollDbContext.CaptureHistory`) and many `UpdatedAt` columns. Punches: `PunchDataService/internal/timeutil/dhaka.go:52` stores device wall-clock with no offset.
- **Current behaviour:** Audit and history `ChangedAt` values are local time with no offset. The compliance audit log uses true UTC. Punch times are device-local with no zone recorded.
- **Risk:** Audit ordering across modules is ambiguous. Moving a server or adding a second factory time zone silently shifts history. You cannot tell UTC from local by reading a row.
- **Recommendation:** Store `datetimeoffset` (or UTC plus a `SourceTimeZone` column) for all new audit and history columns. Keep `AttendanceDate` and `WorkDate` as a local `date`. For punches, keep the device wall-clock as delivered **and** add `PunchTimeUtc` plus `DeviceTimeZone`.
- **Migration impact:** Additive columns plus a backfill that assumes `Asia/Dhaka` for existing rows. Existing columns are not rewritten.
- **Tests:** An overnight shift spanning midnight on DST-free Asia/Dhaka. A history row compares correctly with compliance `AuditEvents.OccurredAt`.

---

## 3. Summary of all findings

| ID | Severity | Title | Document |
|---|---|---|---|
| RA-01 | Critical | DB `sa` credentials and placeholder JWT key committed | this |
| DI-01 | Critical | Payroll reprocess hard-deletes payroll, earnings and deductions with no lock check | Data integrity |
| DI-02 | Critical | NonCompliance mode fabricates full-month attendance, and the result flows into compliance and buyer reports | Data integrity |
| DI-03 | Critical | Salary revision overwrites the current salary row in place | Data integrity |
| DI-04 | Critical | Raw punches are hard-deleted on log reprocess, with no append-only protection | Data integrity |
| CB-01 | Critical | Empty auditor scope means all work locations and all standards | Compliance/Buyer |
| RA-02 | High | Auto-migrate, `EnsureCreated`, raw DDL and GORM AutoMigrate at startup | this |
| RA-04 | High | `/uploads` (photos, signatures) anonymous; PII in git; Swagger always on | this |
| RA-05 | High | No CI | this |
| DI-05 | High | Manual attendance adjust has no approval, no lock check, and a spoofable approver | Data integrity |
| DI-06 | High | Daily attendance hard delete | Data integrity |
| DI-07 | High | Attendance uses only first IN / last OUT; break is a fixed policy value | Data integrity |
| DI-08 | High | Job/grade/group edited in place; no effective-dated factory/line history | Data integrity |
| DI-09 | High | History capture is EF-only (bypassable), with no DB triggers outside compliance | Data integrity |
| DI-10 | High | Payroll lock/approve/unlock policies are defined but no endpoint uses them | Data integrity |
| DI-12 | High | Single `sa` login; no DB role separation | Data integrity |
| CB-02 | High | Internal compliance users get whole-company scope with no compliance scope model | Compliance/Buyer |
| CB-03 | High | Buyer and Legal rule sets share one table; Buyer not an independent domain | Compliance/Buyer |
| CB-04 | High | Reports use current job/salary, not as-of-period | Compliance/Buyer |
| CB-05 | High | No report snapshots; exports not reproducible | Compliance/Buyer |
| CB-06 | High | Auditor allow-list passes every non-`/api/` path | Compliance/Buyer |
| CB-07 | High | `RuleSetVersions` status can be flipped by direct SQL, unlocking published rules | Compliance/Buyer |
| DV-01 | High | No calculation-engine versioning | Versioning |
| DV-02 | High | No business-data revision numbers | Versioning |
| DV-03 | High | Schema version not reconstructible (raw DDL, EnsureCreated, AutoMigrate) | Versioning |
| RA-03 | Medium | Sample employee and salary seeded in production | this |
| RA-07 | Medium | No outbox/inbox | this |
| RA-08 | Medium | Local wall-clock timestamps with no offset | this |
| DI-11 | Medium | Audit hash chain not externally anchored; tail truncation undetectable | Data integrity |
| DI-13 | Medium | API restore `WITH REPLACE` available to one SuperAdmin with no second approval | Data integrity |
| CB-08 | Medium | Buyer Auditor shares Auth identity store and login with internal users | Compliance/Buyer |
| CB-09 | Medium | No findings/evidence/CAP entities | Compliance/Buyer |
| CB-10 | Medium | Field-level employee restrictions for auditors not defined | Compliance/Buyer |
| DV-04 | Medium | Payroll policy snapshot JSON exists but rule and calculation versions are not linked to reports | Versioning |
| DV-05 | Low | No application release / commit SHA recorded anywhere | Versioning |
| RA-06 | Low | Placeholder shell projects; duplicate Auth migration folders | this |

### What is already done well (keep and build on it)

- `compliance.AuditEvents` is hash-chained, protected by an `INSTEAD OF UPDATE, DELETE` trigger and an EF guard, and has a verify endpoint (`ComplianceAuditLog.cs`, migration `20261209140842_ComplianceInitial.cs:221`).
- Compliance rule versions follow a Draft → Published → Retired workflow, record a `ContentHash`, and have a DB trigger blocking rule edits on non-draft versions.
- `AuditorScope` is time-boxed (366 days at most), revocable and requires a reason. Grant and revoke are audited.
- `BuyerAuditorGuardMiddleware` enforces a read-only lock independent of permissions, and denials are audited.
- `TenantDbContext` applies company filters to reads **and** validates CompanyId on every write, including through foreign keys.
- `AttendanceRecordHistory` and `PayrollRecordHistory` capture before/after JSON on EF writes.
- `PayrollRun` and `EmployeePayroll` record `AppliedPolicyCode`, `AppliedPolicyVersion` and `AppliedPolicySnapshotJson`.
- The fallback authorization policy requires an authenticated user, and the JWT handler re-checks that the user is active on every request.
