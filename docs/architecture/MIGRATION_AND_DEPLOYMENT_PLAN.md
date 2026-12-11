# Migration and Deployment Plan (Phase 2 — design only)

**Rule:** no destructive change ships without (a) a verified full backup taken immediately before, (b) a rehearsal on a restored copy of production in staging, (c) a written forward-fix and (d) a recovery procedure tested in that rehearsal. Every schema change follows **expand → migrate/backfill → switch → verify → contract**, and *contract* ships in a **later** release than *expand*.

## 1. Current schema inventory (validated at `11aaa44`)

| Database | Managed by | Migrations | Notes / risk |
|---|---|---|---|
| AuthServiceDB | EF (two folders: `Erp/Auth/Infrastructure/Persistence/Migrations`, `Erp.Auth.Infrastructure.Persistence/Migrations`) + raw DDL `AccountApprovalSchema.EnsureAsync` | 1 + 1 | The duplicate folders must be reconciled against the real `__EFMigrationsHistory`. **May also contain the `compliance` schema** (CB-11) and the administrator tables. |
| CompanyServiceDB | EF | 7 | No Factory table. |
| HRServiceDB | EF + raw DDL `hr.Operations` (`HrOperationsDbContext.InitializeAsync`) | 10 | Startup swallows "pending model changes" (`Program.cs:510`). |
| AttendanceServiceDB | EF | 11 | `AttendanceRecordHistory` added 2026-12-09. |
| ShiftServiceDB | EF | 8 | |
| LeaveServiceDB | EF | 1 | Optional migrate flag. |
| PayrollServiceDB | EF | 5 | `PayrollRecordHistory` added 2026-12-09. `EmployeePayrolls` unique (Company, Employee, Year, Month). |
| compliance schema (in ComplianceDb, AdministratorDb or AuthDb) | EF (history table in the `compliance` schema) | 1 | Triggers on `AuditEvents` and `RuleDefinitions`. |
| Administrator tables | raw DDL (`AdministratorDbContext.InitializeAsync`) | — | |
| PunchDataDB | GORM AutoMigrate | — | Hand scripts in `PunchDataService/scripts` (some destructive). |
| ImportExportDB, NotificationServiceDB | Go | — | Out of scope for integrity changes. |
| FinishingServiceDB, QualityServiceDB | `EnsureCreated` | 0 | Cannot be migrated until baselined. |
| Others (Accounts, Security, Cutting, …) | EF | 1–3 | Out of scope. |

**Step 0 of any rollout:** run an inventory script against production (read-only) that records, per database, `__EFMigrationsHistory`, the table list with row counts, the triggers, and the indexes. Store the result as the baseline in `docs/ops/` (not in git if it contains names).

## 2. Backup strategy

| When | What |
|---|---|
| Continuous | Full recovery model. Log backups every 15 min for the PunchData, Attendance, HR, Payroll, Compliance, Buyer and Audit DBs. |
| Nightly | Full `BACKUP … WITH CHECKSUM, COMPRESSION`, then `RESTORE VERIFYONLY` (the pattern in `DatabaseBackupController` **[existing]**). Copied off-host. |
| Pre-deployment | A `COPY_ONLY` full backup of every DB touched by the release, verified. The release is aborted if verification fails. |
| Monthly | A restore drill on staging, recorded in `IntegrityVerificationLogs`. |

## 3. Staging validation (every release)

1. Restore the latest production backups to staging (data is anonymised for non-prod users if the staging host is less trusted).
2. Apply CI-produced **idempotent** scripts with `migrate.ps1` using `migrator_*` logins.
3. Run backfills. Compare row counts and checksums (`CHECKSUM_AGG(BINARY_CHECKSUM(*))` per table, before and after, on unchanged columns).
4. Run the verification suite: integrity checks (DATA_INTEGRITY §11), regression reports (re-generate N historical compliance reports, whose output must match the pre-migration output for the legacy engine version), and the security test catalogue.
5. Time each step, which is needed for the production window.
6. Rehearse the rollback (§7) at least once per migration family.

## 4. Retiring startup schema management (prerequisite, Release R0)

| Item | Expand | Switch | Contract |
|---|---|---|---|
| Auto-migrate | Add `SkipServiceDatabaseMigrations=true` to production config. | Deploy using `migrate.ps1`. | Remove the startup migrate code path (later release). |
| HR "pending changes" swallow | Make it fatal outside Development. | — | — |
| `EnsureCreated` (Finishing, Quality) | Generate an initial migration from the model. On existing DBs insert the history row manually (*baseline*) after diffing the model against the live schema (`dotnet ef dbcontext scaffold` comparison). | Use migrations. | Remove `MigrateOrCreateAsync`. |
| Raw DDL (`hr.Operations`, administrator, account approval) | Create EF migrations that use `IF OBJECT_ID … IS NULL` guards (idempotent), so they baseline cleanly. | — | Remove `InitializeAsync` DDL. |
| GORM AutoMigrate (PunchData) | Introduce golang-migrate with `0001_baseline.sql` matching the current schema. Mark it applied on existing DBs. | Disable AutoMigrate behind a flag. | Remove AutoMigrate. |
| Duplicate Auth migration folders | Read production `__EFMigrationsHistory`, keep the folder whose IDs are present, and move the other to `archive/` **only** if its IDs are absent from every environment. | — | — |

Risk: a baseline mismatch makes a later migration fail. Mitigation: the staging rehearsal plus `has-pending-model-changes` in CI.

## 5. New tables and changes, per family

Each family lists expand (E), backfill (B), switch (S), verify (V) and contract (C).

### 5.1 Raw punches (DI-04)
- E: add the nullable columns `PunchTimeUtc, DeviceTimeZone, ReceivedAtUtc, SourceRowHash, IngestBatchId, IsSuperseded…` and create `PunchIngestBatches`.
- B: `PunchTimeUtc = PunchTime AT TIME ZONE 'Bangladesh Standard Time' AT TIME ZONE 'UTC'` (Windows zone name; Asia/Dhaka has no DST, so this is a fixed −6 h). Batch it in 50k rows. `SourceRowHash` is backfilled as a hash of the stored fields, marked `Derived` in a flag column.
- S: deploy the Go code that inserts without deleting. **Then** add the append-only trigger.
- V: row count unchanged, no NULL `PunchTimeUtc`, a reprocess test on staging.
- C: none. The destructive scripts move to `scripts/dev-only/` with a guard.
- **Risk:** the trigger blocks an unknown write path (for example `cleanup-zkteco-remote-punchrecords.sql` used operationally). Mitigation: search the operations runbooks, deploy the trigger in a separate release, and keep a documented `usp_SupersedePunch` path.

### 5.2 Attendance revisions, intervals, corrections (DI-05/06/07)
- E: create `AttendanceDailyRevisions` and `AttendanceWorkIntervals`. Add `CurrentRevisionNo`/`CurrentRevisionId` (nullable) to `DailyAttendances` and the new columns to `AttendanceAdjustments`.
- B: for every `DailyAttendances` row, insert revision 1 (`Basis` derived from the IsManual* flags, `CalculationVersion='attendance-calc/1.0.0-legacy'`, `InputHash` over In/OutPunchId). Do not create intervals for legacy rows (they are first/last only) and mark them `IntervalsUnavailable`. Then set the head columns. Batch by month.
- S: the processing code writes revisions. Correction endpoints go live. The legacy `adjust`/`approve`/`DELETE` return 410 behind a flag.
- V: every head has a revision, and head values equal its current revision's values.
- C (later): make the head columns NOT NULL, add the head-row trigger, and remove the legacy endpoints.
- **Risk:** backfill volume (rows = employees × days). Mitigation: chunked inserts, a minimal-logging-friendly design, run during the window, and resumable by month.

### 5.3 Payroll run versioning (DI-01/02/10) — **highest-risk schema change**
- E: add `IsCurrent` (default 1), `RunKind`, `SupersedesRunId`, `CalculationVersion` and the finalise columns to `PayrollRuns`. Add `IsCurrent` (default 1), `AttendanceBasis`, `SalaryVersionId`, … to `EmployeePayrolls`. Create `PayrollAdjustmentLedger` and `PayrollRunSnapshots`. **Add** a filtered unique index `(CompanyId, EmployeeId, YearNo, MonthNo) WHERE IsCurrent = 1` alongside the existing unique index.
- B: `AttendanceBasis = CASE ProcessingMode WHEN 'NonCompliance' THEN 'NotAttendanceBased' ELSE 'Attendance' END`. Runs whose status is in `HrOps.LockedStatuses` (Approved, Locked, Paid, Disbursed) **[existing list]** get `FinalizedAtUtc` set to the earliest payment date or `ProcessedAt`, and get a `PayrollRunSnapshots` row computed from the stored values (a snapshot of what exists, with `CalculationVersion='payroll-calc/1.0.0-legacy'`).
- S: deploy the code that supersedes instead of deleting. Reprocess is now blocked for finalised runs.
- V: for every (company, month), exactly one current regular run; snapshot hashes recompute correctly.
- C (separate later release, after one full payroll cycle in production): **drop the old unique index** `(CompanyId, EmployeeId, YearNo, MonthNo)`. Only then can a second run for a month coexist. *Recovery:* the index can be recreated as long as no duplicate current rows exist, which the verification query checks before the drop. The reverse script is shipped with the release.
- **Risk:** the Accounts consumer of `PayrollProcessedEvent` and the salary or bank sheet queries may read all rows for a month. Mitigation: add `IsCurrent = 1` filters **before** the contract step, plus a staging regression of the salary sheet and bank sheet totals.

### 5.4 Salary of record and HR salary freeze (DI-03)
- E: add `RevisionNo, Reason, ApprovedBy, ApprovedAtUtc, SupersedesId, Source, CreatedAtUtc` to `Payroll.EmployeeSalaries`. Create the overlap-check trigger in **disabled** state.
- B: for employees with HR salary rows but no payroll salary row, copy the HR rows to `EmployeeSalaries` (`Source='Migration'`, `RevisionNo` in `EffectiveFrom` order). Report employees whose HR and payroll salaries disagree for manual review (no automatic overwrite either way).
- S: the HR form calls payroll commands. The HR `UpdateSalaryAsync`/`TryUpdateSalaryRowAsync` are removed. Enable the overlap trigger after cleaning any overlaps found during backfill.
- V: every active employee has exactly one current salary of record. The payroll fallback to HR (`TryResolveHrSalaryAsync`) logs a warning when used.
- C (later): remove the HR fallback, and mark `EmployeeSalaryInfos` read-only (`DENY UPDATE, INSERT, DELETE` to `app_hr`).
- **Risk:** salary history already overwritten cannot be recovered from the live DB. Mitigation: optionally recover prior values from the oldest available backups into `EmployeeSalaries` with `Source='BackupRecovery'`, with sign-off by HR.

### 5.5 Factories and assignment versions (DI-08)
- E: create `Factories`. Add `FactoryId, FloorId, LineId, RevisionNo, ChangeKind, Reason, ApprovedBy, SupersedesId, CreatedAtUtc, CreatedBy` (nullable) to `EmployeeJobInfos`. Create `EmployeeHistory`.
- B: build a mapping table from distinct `WorkLocation` strings to `Factories` (a **human-reviewed** CSV), then set `FactoryId`. Unmapped strings stay NULL and are reported.
- S: all assignment changes create versions.
- V: no current assignment without a `FactoryId` in companies flagged as migrated.
- C: none for WorkLocation (kept as a legacy column).

### 5.6 Temporal tables (DI-09)
- E: for each target table, add `ValidFrom datetime2 GENERATED ALWAYS AS ROW START HIDDEN` and `ValidTo … ROW END HIDDEN` with defaults, then `PERIOD FOR SYSTEM_TIME`, then `SET (SYSTEM_VERSIONING = ON (HISTORY_TABLE = hist.<Table>))`.
- Note: EF Core supports temporal tables (`IsTemporal()`), and adding it to the model generates this migration.
- V: an update in staging appears in the history table.
- **Risk:** history growth. Mitigation: set the history retention policy to match legal retention, and page compression on the history tables.

### 5.7 Compliance move, buyer split, audit DB (CB-03, CB-11, DI-11)
- E: create ComplianceServiceDB, BuyerServiceDB and AuditDB with their logins.
- B (compliance): copy `compliance.*` tables with identity insert. Verify row counts **and** run `VerifyAsync` on the copied `AuditEvents` chain. The source tables stay untouched and read-only (DENY) for at least one retention period.
- B (buyer): copy `RuleSets WHERE Category='Buyer'` with versions and rules into the buyer tables, preserving `VersionNo` and `ContentHash`. Create a `BuyerOrganizations` row per programme (reviewed). Convert `AuditorScopes` to `BuyerAccessScopes`: rows with `[]` locations or codes become **inactive drafts** flagged for an administrator to re-grant explicitly (they are not auto-widened and not auto-granted).
- S: point the connection string to the new DBs. Buyer endpoints go live. The old `auditor/*` routes return 410 after one release.
- V: both chains verify, and the legacy chain head is anchored externally before the switch.
- C (later): drop the old compliance tables from AuthDB only after (a) the retention decision, (b) a verified backup, and (c) sign-off.

### 5.8 Least-privilege logins (DI-12, RA-01)
- Create the per-DB `app_*`, `migrator_*`, `report_reader`, `audit_reader` logins. Deploy the config change service by service, verifying `/health` after each.
- Change the `sa` password and disable the `sa` login for applications (after every service runs on its own login).
- **Rollback:** the old connection strings are kept encrypted on the host for the duration of the window. `sa` is not disabled until all services have run for 7 days on the new logins.

## 6. Production rollout (per release)

1. Change request approved. Release notes include the scripts, the backfills, the expected duration and the rollback.
2. Announce a maintenance window (payroll is not run during the window).
3. Stop the WinSW services (`deploy/windows/stop-all.ps1` **[existing]**).
4. Take a pre-deployment backup and verify it (§2).
5. Apply the schema scripts with `migrate.ps1` (they are checked against the CI artefact SHA, then logged in `SchemaVersionRegistry`).
6. Run the backfills (resumable, logged).
7. Run the verification queries. Stop and roll back if any check fails.
8. Deploy the binaries (`install.ps1`/`start-all.ps1` **[existing]**) and the health check (`healthcheck.ps1` **[existing]**).
9. Smoke tests: login, process a day for a test employee in a test company, generate a draft snapshot, run the security spot checks.
10. Anchor the audit chain heads externally (post-deploy).
11. Monitor for 24 h (error rates, blocked-write events from SQL Server Audit).

## 7. Rollback and forward-fix

| Situation | Procedure |
|---|---|
| Expand-only release fails before switch | Redeploy the previous binaries. The new nullable columns and empty tables are harmless. There is no DB rollback. |
| Backfill bug detected in verification | The backfill writes only new columns or tables, so truncate the new tables or NULL the new columns and re-run after the fix. Source data is untouched by design. |
| Switch release misbehaves (new code) | Feature flags revert to the legacy code path (each family keeps the legacy path for one release). The data written by the new path (revisions, ledger) is append-only and stays. Legacy code ignores it. |
| Trigger blocks a legitimate path | Forward fix: provide a sanctioned stored procedure. **Do not disable the trigger** except through a documented, second-approver break-glass, and record it in `IntegrityVerificationLogs`. |
| Contract step failed | The contract scripts are shipped with a reverse script (recreate index or column). They run only after the verification query proves the reverse is possible (for example no duplicate current payroll rows). |
| Catastrophic | Restore the pre-deployment backup plus logs to a point in time **into a new DB name**, compare, then swap. Never restore over a live DB without the external anchor check (DI-13). |

## 8. Highest-risk migrations (ranked)

1. **Payroll unique index contract** (§5.3). It changes the core invariant "one payroll per employee per month". Downstream sums can double if any query misses `IsCurrent`.
2. **Compliance and audit move out of AuthDB** (§5.7). It moves the only hash-chained audit trail. A chain break would undermine evidence.
3. **Raw punch append-only trigger** (§5.1). Unknown operational scripts may depend on DELETE.
4. **HR salary consolidation** (§5.4). Disagreeing HR and payroll salaries need a human decision. Silent choice would falsify history.
5. **Attendance revision backfill volume** (§5.2). Long-running, it must be resumable.
6. **Least-privilege login cut-over** (§5.8). Missing grants surface only at runtime.
7. **WorkLocation → Factory mapping** (§5.5). Free-text data quality.
