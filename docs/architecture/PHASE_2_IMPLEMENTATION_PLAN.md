# Implementation Plan (output of Phase 2; executed in Phase 3+ after approval)

Each task is one or more small, reversible releases (MIGRATION_AND_DEPLOYMENT_PLAN §6). P0 means do first, and P3 means last. A **T0 "immediate safety" release** comes before task 1. It needs no schema change and closes exposures now.

### T0 — Immediate safety (P0)
- **Dependencies:** none.
- **Projects:** `Platform.Host`, `deploy/windows`, `backend/Configuration`, `.gitignore`, `ComplianceService.Infrastructure`, `PayrollService.Application`.
- **DB:** none.
- **API:** `/uploads` served through an authorised endpoint; Swagger only in Development; payroll reprocess rejects locked or paid months (`HrOps.IsLocked` check in `PayrollHandlers.ProcessAsync`); auditor scopes treat empty lists as **deny** (CB-01, code only: existing empty scopes are flagged and deactivated, not widened).
- **Frontend:** image URLs move to the authorised endpoint; the auditor-grant form requires an explicit selection.
- **Tests:** anonymous `/uploads` returns 401; reprocess of a locked month returns an error; an empty scope denies.
- **Risks:** existing auditors with blank scopes lose access, so tell compliance admins first.
- **Acceptance:** the SA password is rotated and no secrets remain in tracked files (a CI secret scan passes); production starts with auto-migrate off; all T0 tests pass.

### 1. Critical data integrity (P0)
Raw punches append-only, the payroll reprocess guard (from T0) and the end of synthetic attendance in factual reports.
- **Dependencies:** T0, a CI pipeline (part of this task).
- **Projects:** `PunchDataService` (Go), `PayrollService.*`, `Platform.Host/Compliance/ComplianceDataSource.cs`, new `.github/workflows` or equivalent.
- **DB:** PunchDataDB new columns, `PunchIngestBatches`, the append-only trigger (separate release), golang-migrate baseline. PayrollServiceDB `EmployeePayrolls.AttendanceBasis`.
- **API:** the punch reprocess becomes insert-if-absent. A new `POST /punch-data/punches/{id}/supersede` (reason, second approver).
- **Frontend:** punch screen shows superseded state; payroll policy page renames NonCompliance to "Fixed salary (not attendance-based)".
- **Tests:** reprocessing twice gives the same count; DELETE fails; UTC ordering is correct across midnight; the compliance payroll report excludes or labels `NotAttendanceBased`; `SyntheticFullMonthAttendance` is unreachable (architecture test).
- **Risks:** operational scripts that DELETE punches (MIGRATION §5.1).
- **Acceptance:** no code path deletes `PunchRecords`; no factual report row comes from synthetic attendance; CI runs all .NET and Go tests.

### 2. Attendance history (P0)
- **Dependencies:** 1.
- **Projects:** `AttendanceService.*`, `ShiftService.*` (policy version ID), `web/components/hr/*` attendance screens.
- **DB:** `AttendanceDailyRevisions`, `AttendanceWorkIntervals`, head columns on `DailyAttendances`, new `AttendanceAdjustments` columns, triggers (later release), revision backfill.
- **API:** `POST /attendance/corrections`, `/approve`, `/reject`; `GET /attendance/{id}/revisions`; legacy `PATCH adjust`, `PATCH {id}/approve?adminId=`, `DELETE /attendance/{id}` deprecated, then 410.
- **Frontend:** correction request and approval screens, revision timeline on the job card, an interval view.
- **Tests:** multiple IN/OUT, overnight (10:00 to 02:00 next day with a 1 h break = 15 h), break intervals, missing punch, re-entry, duplicate badge, OT from actual minutes, locked-day rejection, self-approval rejected, approver from the token.
- **Risks:** v2 engine figures differ from v1, so payroll changes. Mitigation: per-company flag, side-by-side comparison report before switching.
- **Acceptance:** every day has revision 1 or later; no update to a day without a revision; v2 behind a flag with golden tests.

### 3. Employee and salary history (P1)
- **Dependencies:** none (it can run in parallel with 2).
- **Projects:** `HRService.*`, `PayrollService.*` (salary of record), `CompanyService.*` (Factories), `web/components/hr/*`, `Platform.Host/Integration/PayrollInProcessEmployeeClient.cs`.
- **DB:** `Factories`, new `EmployeeJobInfos` columns, `EmployeeHistory`, new `EmployeeSalaries` columns, overlap triggers, temporal on `Employees`/`EmployeeJobInfos`/`EmployeeSalaries`, HR-to-payroll salary backfill, WorkLocation-to-Factory mapping.
- **API:** salary changes go through `SalaryIncrementRequest` (existing) or assign. Assignment changes through `POST /employees/{id}/assignments`. `GET /employees/{id}/history`, `/salary-history`, `/assignments`.
- **Frontend:** the employee edit form no longer edits salary in place; history tabs.
- **Tests:** a revision keeps the old row; earlier-month payroll uses the earlier salary; a transfer keeps the old assignment; overlap rejected; personal field change creates EmployeeHistory.
- **Risks:** disagreeing HR and payroll salaries (MIGRATION §5.4); WorkLocation data quality.
- **Acceptance:** zero in-place salary or assignment updates (an architecture test plus the trigger); a mapping report signed off by HR.

### 4. Payroll history (P1)
- **Dependencies:** 2, 3.
- **Projects:** `PayrollService.*`, `AccountsService` (consumer filter), `web/lib/services/payroll.ts` and the payroll pages.
- **DB:** run columns, `EmployeePayrolls.IsCurrent` plus the filtered unique index, `PayrollAdjustmentLedger`, `PayrollRunSnapshots`, Class-F triggers; later, drop the old unique index (separate release).
- **API:** `POST /payroll/runs/{id}/approve`, `/finalize`, `/unlock` (using the existing `PayrollApprove/Lock/Unlock` policies, now wired up); `POST /payroll/adjustments`, `/approve`; reprocess creates a superseding run.
- **Frontend:** run history and states, adjustment ledger screen, finalised run badge.
- **Tests:** reprocess supersedes, nothing is deleted; finalised runs are immutable (SQL test); adjustment requires a different approver; salary and bank sheet totals are unchanged after migration for historical months.
- **Risks:** highest-risk migration (MIGRATION §5.3).
- **Acceptance:** exactly one current run per month; finalised runs have snapshots whose hashes verify.

### 5. Audit event protection (P1)
- **Dependencies:** 1 to 4 (tables to protect).
- **Projects:** new `Erp.BuildingBlocks.Integrity`, `Erp.BuildingBlocks.Outbox`, `Erp.BuildingBlocks.Audit`; every DbContext; `deploy/windows/install.ps1` (logins); `DatabaseBackupController` (remove restore).
- **DB:** AuditDB (`audit`, `ver` schemas); `OutboxMessages`/`InboxMessages` per DB; temporal tables; least-privilege logins; SQL Server Audit specification.
- **API:** `GET /audit/events`, `/audit/verify`, `/audit/anchors`; restore removed from the API.
- **Frontend:** audit log viewer generalised from `/compliance/audit-log`.
- **Tests:** `ExecuteUpdate` on a protected set throws; the app login cannot DISABLE TRIGGER or DELETE from history; deleting the chain tail is detected against the anchor; an outbox event survives a crash.
- **Risks:** the login cut-over (MIGRATION §5.8).
- **Acceptance:** no service uses `sa`; nightly verification is green for 7 days.

### 6. Compliance separation (P2)
- **Dependencies:** 3 (as-of facts), 5.
- **Projects:** `ComplianceService.*`, new Fact Provider (moved from `Platform.Host/Compliance`), `web/app/(root)/compliance/*`.
- **DB:** ComplianceServiceDB (moved), `ComplianceAccessScopes`, `ComplianceAssessments`, `ComplianceFindings`, `ComplianceFindingEvents`, `ComplianceEvidence`, `CorrectiveActionPlans`, `RuleSetVersions` trigger.
- **API:** COMPLIANCE_ARCHITECTURE §12.
- **Frontend:** assessments, findings, evidence upload, CAP board, scope admin.
- **Tests:** a factory-scoped officer is denied another factory; a published version is immutable through SQL; as-of facts are correct after a transfer or a salary change; evidence hash recorded.
- **Risks:** chain move (MIGRATION §5.7).
- **Acceptance:** compliance tables are no longer in AuthDB; every compliance request resolves an explicit scope.

### 7. Buyer separation (P2)
- **Dependencies:** 6.
- **Projects:** new `BuyerService.Api/Application/Domain/Infrastructure` (hosted in Platform.Host), `AuthService` (UserType, audience), `Gateway.Api`, `web/app/(buyer)/buyer-portal/*`.
- **DB:** BuyerServiceDB (all buyer tables); migration of Buyer rule sets and auditor scopes.
- **API:** BUYER_AUDITOR_ARCHITECTURE §12; the old `compliance/auditor/*` routes return 410 after one release.
- **Frontend:** the Buyer Portal route group, internal buyer admin pages.
- **Tests:** a buyer token is rejected on internal APIs; a compliance user is rejected on buyer APIs; unassigned factory, expired, revoked and blank scopes are denied; the field catalogue is enforced; downloads are single-use.
- **Risks:** auditor re-onboarding effort (scopes must be re-granted explicitly).
- **Acceptance:** no buyer request reaches live facts; every buyer download is logged with the snapshot ID and file hash.

### 8. Version registries (P2)
- **Dependencies:** 5 (AuditDB). The engine version constants are introduced in tasks 2 and 4.
- **Projects:** `Erp.BuildingBlocks.Versioning`, `deploy/windows/build.ps1` and `migrate.ps1`, all engines.
- **DB:** the `ver.*` tables.
- **API:** `/health` adds the app version and migration IDs; `GET /versions/*`.
- **Frontend:** a version panel in the admin area.
- **Tests:** a migration run writes a registry row; an engine output change without a version bump fails CI (golden hashes); a published policy is registered.
- **Risks:** low.
- **Acceptance:** every finalised artefact carries a complete envelope.

### 9. Immutable report snapshots (P2)
- **Dependencies:** 6, 7, 8.
- **Projects:** Snapshot service (shared library plus per-domain tables), `ComplianceService`, `BuyerService`, `Erp.BuildingBlocks.ReportExport` (existing renderer).
- **DB:** `ComplianceReportSnapshots`, `BuyerReportSnapshots`, `SnapshotEvents`, `SnapshotFiles`, `ReportAccessLogs`, `BuyerReportAccessLogs`, `ver.ReportSnapshotRegistry`.
- **API:** REPORT_SNAPSHOT_DESIGN §6.
- **Frontend:** snapshot viewer, history tab, compare view.
- **Tests:** a finalised snapshot is unchanged after data, policy and engine changes; regeneration creates a new revision; compare attributes a change to a correction ID; trigger blocks payload update.
- **Risks:** payload size. Mitigation: gzip, and per-employee paging for large factories.
- **Acceptance:** all five user capabilities demonstrated on staging with production-like data.

### 10. Security tests and deployment (P3, but run as a gate for every release)
- **Dependencies:** all.
- **Projects:** a new `tests/Security.Tests` (WebApplicationFactory-based) and CI.
- **DB:** none.
- **API:** the analyser ensuring explicit policies.
- **Frontend:** a Playwright smoke test for the portal and internal app.
- **Tests:** SECURITY_AND_AUTHORIZATION §10, the full catalogue.
- **Risks:** test flakiness from shared DBs. Use a SQL Server container or LocalDB per test run.
- **Acceptance:** the security suite is green in CI; the staging rehearsal checklist is signed for each release.

## Recommended order (summary)

T0 → 1 → (2 ∥ 3) → 4 → 5 → 6 → 7 → 8 → 9, with 10 gating every release. The CB-01 fix and the payroll reprocess guard ride in T0 because they are small and close live risks.
