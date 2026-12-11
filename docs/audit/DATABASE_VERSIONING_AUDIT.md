# Database Versioning Audit — Schema, Business Data, Policy, Calculation

Audited commit `11aaa44`. This is static review only.

The requirement is that every important report records the exact **schema**, **business-data**, **policy** and **calculation** versions it used, and can be reproduced. The table shows where each dimension stands today.

| Dimension | Exists today | Where | Gap |
|---|---|---|---|
| Schema | Partly | EF `__EFMigrationsHistory` per DB (Compliance uses schema-local history) | Raw DDL tables, `EnsureCreated` DBs, GORM AutoMigrate and duplicate Auth migration folders mean schema state is not reconstructible. Nothing records it in reports. |
| Business data | Partly | `AttendanceRecordHistory`, `PayrollRecordHistory` (before/after JSON, EF-only) | No revision numbers on source rows. HR has no history. Salary is overwritten. Reports cannot reference "attendance revision N". |
| Policy | Yes for compliance rules; partly for payroll | `RuleSetVersion` (VersionNo, Status, ContentHash, Published*); `PayrollRun.AppliedPolicyCode/Version` + `EmployeePayroll.AppliedPolicySnapshotJson`; Shift policies (`ShiftPolicyProvisioning`) | Shift and attendance policies are not versioned. Rule versions appear in a live report header but are not stored with a snapshot. |
| Calculation | No | — | Attendance, OT, payroll and compliance engines have no version identifier. A code change silently changes historical recomputation. |
| Application release | No | — | No assembly informational version, no commit SHA in builds, nothing stamped on rows or reports. |

## Findings

### DV-01 — No calculation-engine versioning
- **Severity:** High
- **Files:** `AttendanceProcessingService.cs`, `ShiftPunchWindow.cs`, `PayrollCalculationService` (PayrollService.Application), `SalaryStructureCalculator`, `ComplianceService.Application/Engine.cs` and `Evaluators.cs`
- **Current behaviour:** The algorithms are code with no version constant. `DailyAttendance` and `EmployeePayroll` rows do not record which engine produced them.
- **Risk:** After DI-07 (multi-interval attendance) ships, nobody can tell whether a stored day was computed by the old or the new logic, or recompute the old one.
- **Recommendation:** Each engine exposes `const string EngineVersion = "attendance-calc/1.0.0"` (semantic: a behaviour change bumps MINOR or MAJOR). Add a `CalculationVersionRegistry` (Engine, Version, ReleasedAt, GitSha, ChangeSummary, IsActive). Stamp `CalculationVersion` on `DailyAttendance` revisions, `EmployeePayroll`, `ComplianceAssessments` and snapshots. Keep old engine versions callable (strategy pattern) for reproduction while they are still referenced by unfinalised data. Finalised snapshots store their output, so they do not need recomputation.
- **Migration impact:** Additive columns. Backfill `"…/1.0.0-legacy"`.
- **Tests:** A processed day records the engine version. Bumping the engine version does not change a finalised snapshot.

### DV-02 — No business-data revision numbers
- **Severity:** High
- **Files:** `DailyAttendance`, `EmployeePayroll`, `EmployeeSalaryInfo`, `EmployeeJobInfo` entities
- **Current behaviour:** Rows are mutable with no `RevisionNo` or rowversion (except `HrOperation.Version`). History tables have no sequence per record.
- **Recommendation:** Add `RevisionNo int` (incremented by the application on each approved change, and enforced by a trigger that `inserted.RevisionNo = deleted.RevisionNo + 1`) plus `rowversion` for optimistic concurrency. Add a `BusinessDataRevisionRegistry` (EntityType, EntityId, RevisionNo, ChangedAt, ChangedBy, Reason, ApprovalId, CorrelationId), or reuse the history tables with a RevisionNo column, so that a snapshot can store `{entity, id, revision}` references or, more compactly, a per-period **input hash** plus a high-water mark (max history Id per table at generation time).
- **Tests:** An approved correction increments the revision, and the snapshot records the revision or high-water mark it used.

### DV-03 — Schema version is not reconstructible
- **Severity:** High
- **Files:** see RA-02. Also `PunchDataService/internal/db/db.go:82`, `Platform.Host/Program.cs:603-604` (`EnsureCreated`), `Administration/*DbContext.InitializeAsync`, `AccountApprovalSchema.cs`
- **Recommendation:** Every table is created by a versioned migration. Add a `SchemaVersionRegistry` view or table per database (latest `MigrationId` from `__EFMigrationsHistory`, ProductVersion, applied at, applied by), written by `migrate.ps1`. Snapshots record `{database: latestMigrationId}` for every database read.
- **Tests:** A CI check for no pending model changes. A snapshot records the migration IDs.

### DV-04 — Policy versions exist but are not bound to persisted reports
- **Severity:** Medium
- **Files:** `ComplianceReportService.LoadAsync` (`result.VersionsUsed` goes into `ReportHeader` only), `PayrollHandlers.cs` (`AppliedPolicySnapshotJson`, good), Shift policy entities (no version)
- **Recommendation:** Add a `PolicyVersionRegistry` (PolicyType = ComplianceRuleSet | BuyerRuleSet | PayrollPolicy | ShiftPolicy | AttendancePolicy, PolicyId, VersionNo, ContentHash, PublishedAt/By). Version shift and attendance policies the same way as compliance rules (an immutable published version). Snapshots store the list of policy version IDs and hashes used.
- **Tests:** Publishing a new rule version leaves an old snapshot's policy references intact. The compare view shows "rule X changed v3 → v4".

### DV-05 — No application release identifier
- **Severity:** Low
- **Recommendation:** Stamp `InformationalVersion = <semver>+<gitsha>` at build time (`deploy/windows/build.ps1` and Directory.Build.props), expose it on `/health`, and record it in snapshots and audit events.

## Proposed report-snapshot version envelope

```json
{
  "snapshotId": "…", "reportType": "BuyerPayrollRegister", "revision": 2, "supersedes": "…",
  "companyId": "…", "factoryIds": ["…"], "period": { "from": "2026-11-01", "to": "2026-11-30", "tz": "Asia/Dhaka" },
  "generatedBy": "…", "generatedAtUtc": "…", "status": "Finalized", "approvedBy": "…", "approvedAtUtc": "…",
  "application": { "version": "1.8.0", "gitSha": "11aaa44" },
  "schema": { "HRServiceDB": "20261210145635_AddEmployeeSeparation", "AttendanceServiceDB": "…", "PayrollServiceDB": "…" },
  "data": { "attendanceHistoryHighWater": 182334, "payrollRunIds": ["…"], "salaryRevisionSetHash": "…" },
  "policy": [ { "type": "ComplianceRuleSet", "code": "BLA", "version": 3, "hash": "…" },
              { "type": "BuyerRuleSet", "code": "BSCI", "version": 2, "hash": "…" } ],
  "calculation": { "attendance": "attendance-calc/2.0.0", "payroll": "payroll-calc/1.3.0", "compliance": "compliance-engine/1.1.0" },
  "inputHash": "sha256:…", "outputHash": "sha256:…"
}
```

The input hash is the SHA-256 of the canonical JSON of the fact bundle. The output hash is the SHA-256 of the canonical report payload. Comparing two revisions diffs the envelopes first (which dimension changed) and then the payloads (which rows changed).
