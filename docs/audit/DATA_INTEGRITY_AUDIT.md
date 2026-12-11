# Data Integrity Audit — Punches, Attendance, Employee History, Payroll

Audited commit `11aaa44`. This is static review only: nothing was built, run or changed. Severity scale and conventions are as in [REPOSITORY_AUDIT.md](REPOSITORY_AUDIT.md).

## 1. Current data flow (as implemented)

```
ZKTeco device / log file / remote zkteco DB
        │  (Go PunchDataService, GORM)
        ▼
PunchDataDB.dbo.PunchRecords       ← raw punch, int CompanyId, wall-clock PunchTime
        │  (PunchRecordReader, in-process read by Attendance)
        ▼
AttendanceServiceDB.AttendancePunches / DeviceLogs
        │  (DailyAttendanceProcessOrchestrator → AttendanceProcessingService)
        ▼
DailyAttendances  (one row per employee per day: InTime, OutTime, Working/OT/Late minutes)
        │  history: AttendanceRecordHistory (EF SaveChanges hook only)
        ▼
Monthly approved summary ──► PayrollService.ProcessAsync
                                   │ salary: Payroll.EmployeeSalaries → fallback HR.EmployeeSalaryInfos
                                   ▼
                          PayrollRuns / EmployeePayrolls / PayrollEarnings / PayrollDeductions
                                   │ history: PayrollRecordHistory (EF hook, EmployeePayroll only)
                                   ▼
                    ComplianceDataSource (read-only) → compliance and Buyer Auditor reports
```

## 2. Findings

### DI-01 — Payroll reprocess hard-deletes payroll with no lock or finalisation check
- **Severity:** Critical
- **File / class:** `backend/Services/PayrollService/PayrollService.Application/Handlers/PayrollHandlers.cs:57-80`, the payroll process handler `ProcessAsync`
- **Current behaviour:** With `ForceReprocess = true` (the `POST .../reprocess` endpoint, policy `PayrollReprocess`), every `EmployeePayroll` for the company and month is loaded, and its `PayrollEarnings` and `PayrollDeductions` are `db.Remove`d. Salary-advance installments are reset to `Pending` / `PaidAmount = 0`. Then the payroll row itself is removed and recalculated. **Nothing checks the run's status first.** `HrOps.IsLocked` (`HrOps/HrOpsFeature.cs:193`, with statuses Approved, Locked, Paid and Disbursed) exists but is not called here. Salary payments already recorded against that month (`SalaryPayments`) stay, which leaves the paid amount out of step with the new payroll.
- **Risk:** Paid and approved payroll can be silently replaced. Earnings and deductions are deleted with **no history**, because `PayrollRecordHistory` only tracks `EmployeePayroll`. Advance recoveries already deducted are reset, which can double-recover. This breaks "finalised payroll must not be recalculated in place".
- **Recommendation:**
  1. Refuse reprocess when `HrOps.IsLocked(...)` is true, or when any `SalaryPayments` exist for the month. Return a business error.
  2. Replace delete-and-recreate with **run versioning**: a reprocess creates a new `PayrollRun` (RunNo + 1, `SupersedesRunId`) and new `EmployeePayroll` rows. It marks the old run `Superseded` and never deletes. Reads use the latest non-superseded run.
  3. Once a run is finalised, corrections go through a new `PayrollAdjustmentLedger` (adjustment or reversal lines with reason, requestedBy, approvedBy and revision) that the next run or an off-cycle run picks up.
  4. Add DB triggers that block UPDATE/DELETE on `EmployeePayrolls`, `PayrollEarnings` and `PayrollDeductions` when the parent run is finalised.
- **Dependencies:** Payroll UI (`web/lib/services/payroll.ts`), Accounts posting consumer of `PayrollProcessedEvent`, salary-sheet and bank-sheet queries (these must filter to the current run).
- **Migration impact:** Additive: `PayrollRuns.SupersedesRunId`, `PayrollRuns.FinalizedAt/By`, the new `PayrollAdjustmentLedger` table, and triggers. The existing unique key on (Company, Employee, Year, Month) for `EmployeePayrolls`, if one exists, must widen to include `PayrollRunId`. Verify this in the configuration before the change.
- **Tests:** Reprocess of a locked or paid month is rejected. Reprocess of an unlocked month keeps the old run readable and marked superseded. A deduction on the superseded run still exists. Direct SQL DELETE on a finalised `EmployeePayrolls` row fails.

### DI-02 — NonCompliance processing fabricates full attendance, and the result flows into factual reports
- **Severity:** Critical
- **Files / classes:**
  - `PayrollService.Application/SalaryProcessingModeProfiles.cs:15-30` (`ForMode(NonCompliance)`: `UseApprovedAttendanceOnly: false`, no absent or late deduction)
  - `SalaryProcessingModeProfiles.cs:72` (`SyntheticFullMonthAttendance`: present every day, zero absence, zero late, zero missing punches, `IsApproved: true`)
  - `PayrollHandlers.cs:159-166` (used whenever an employee has no approved monthly summary in NonCompliance mode)
  - `Platform.Host/Compliance/ComplianceDataSource.cs` `GetPayrollAsync` (reads `EmployeePayrolls` with **no `ProcessingMode` filter**: `grep -c ProcessingMode` returns 0)
  - Policy templates: `PayrollPolicyTemplateSeed.cs`, `PayrollPolicyTemplate.ComplianceMode`, admin UI `web/app/(root)/management/administrator/payroll-policies/page.tsx`
- **Call graph:** `PayrollController.Process/Reprocess` → `ProcessAsync` → `policyResolver.ResolveRequiredAsync` → `template.ComplianceMode` → `SalaryProcessingModeProfiles.ForMode` → (`UseApprovedAttendanceOnly == false`) → `GetApprovedMonthlySummaryAsync` returns null → `SyntheticFullMonthAttendance` → `payrollCalculationService.Calculate` → `EmployeePayroll` (`PresentDays = days in month`, `ProcessingMode = "NonCompliance"`, `Status = "Processed"`) → `ComplianceDataSource.GetPayrollAsync` → `ReportComposer.Payroll` and evaluators → auditor export.
- **Probable business purpose (not assumed malicious):** Many factories pay some staff (for example management or fixed-salary staff) a flat monthly amount without attendance-based deductions. NonCompliance is a "pay full salary regardless of attendance" mode. That is a legitimate payroll policy.
- **Why it is risky:** The synthetic summary is stored as if it were attendance fact (`PresentDays`, `AbsentDays = 0`, `IsApproved = true`) and is indistinguishable in `EmployeePayrolls` except for the `ProcessingMode` string. Compliance and Buyer Auditor payroll registers then show present-every-day records that no punch supports. That is exactly the fabricated-fact leak the requirements forbid.
- **Recommendation:**
  1. Keep the business capability but **rename** the concept to `FixedSalary` (non-attendance-based pay). Never write synthetic attendance figures into attendance fields. Store `PresentDays = null` and `AttendanceBasis = "NotAttendanceBased"` instead of 30 present days.
  2. `ComplianceDataSource` and every factual report must exclude, or explicitly label, payroll lines whose basis is not attendance. Use an allow-list (`ProcessingMode == FullCompliance` or `MultiSalaryOt`), never a deny-list.
  3. Remove `IsApproved: true` from any synthetic summary. A synthetic object must never claim approval.
  4. Require a separate permission to assign a non-attendance-based policy template, and audit the assignment.
- **Dependencies:** Payroll policy admin UI and the payslip and salary-sheet layouts (they show PresentDays). `PayrollService.Tests/PolicyTests.cs` and `CalculationTests.cs` assert current behaviour and must be updated deliberately.
- **Migration impact:** Additive `EmployeePayrolls.AttendanceBasis`, backfilled from `ProcessingMode`. Historical NonCompliance rows keep their stored numbers but are flagged.
- **Tests:** Payroll in fixed-salary mode does not set PresentDays. The compliance payroll report excludes or labels fixed-salary lines. The auditor export contains no row whose attendance basis is synthetic. A grep-style architecture test asserts `SyntheticFullMonthAttendance` is unreachable from any report path.

### DI-03 — Salary revision overwrites the current salary row in place
- **Severity:** Critical
- **File / class:** `backend/Services/HRService/HRService.Infrastructure/Services/EmployeeService.cs`, methods `UpdateSalaryAsync` (≈ line 421), `ApplyCurrentSalaryAsync` (≈ 477) and `TryUpdateSalaryRowAsync` (539-562)
- **Current behaviour:** When salary values change, both methods first call `TryUpdateSalaryRowAsync(currentSalary.Id, ...)` (lines 446 and 508), which **overwrites** Basic, HouseRent, Medical, Conveyance, Food and Gross on the existing `IsCurrent` row (line 556 onward) and returns. A new effective-dated row is only added when no current row exists, so `dto.EffectiveFrom` is effectively ignored for revisions. `HrDbContext` has no history capture.
- **Validation note (Phase 2):** PayrollService has a **second** salary master, `Payroll.EmployeeSalaries` (`PayrollEntities.cs:41`). It is correctly effective-dated: `AssignEmployeeSalaryCommand` closes the current row and inserts a new one (`SalaryHandlers.cs:~100-121`), and it has a filtered unique index on IsCurrent. Payroll prefers it and only falls back to HR `EmployeeSalaryInfos` when it has no row (`PayrollHandlers.cs:~131-136`). The overwrite therefore affects the HR copy and every employee whose payroll salary comes through the HR fallback. Two salary masters is itself a design problem. Phase 2 makes `Payroll.EmployeeSalaries` the single salary of record.
- **Risk:** Past salary is lost. Re-running payroll or compliance for an earlier month uses the new salary, so reports silently change. Nobody can show what salary applied in a given month. Increments cannot be audited.
- **Recommendation:** A salary revision always closes the current row (`EffectiveTo = newFrom - 1`, `IsCurrent = false`) and inserts a new row with `RevisionNo`, `Reason`, `RequestedBy`, `ApprovedBy` and `ApprovedAt`. Only an unapproved draft revision may be edited in place. Back-dated revisions that overlap a finalised payroll month must go through the payroll adjustment ledger (DI-01). Add `EmployeeSalaryInfos` UPDATE/DELETE triggers that allow changes only to `IsCurrent` / `EffectiveTo` on close-out. Payroll already has `SalaryIncrementRequestEntity` with an approval policy; route HR salary edits through that one workflow instead of two.
- **Dependencies:** Employee edit form (`web/components/hr/*`), Excel import (`EmployeeImportRowProcessor.cs:140, 209`), `PayrollInProcessEmployeeClient.TryResolveHrSalaryAsync`, `HrSalaryOtRateProvider`.
- **Migration impact:** Additive columns on `EmployeeSalaryInfos`. Existing rows get `RevisionNo = 1`. History that was already overwritten cannot be recovered except from database backups.
- **Tests:** A revision with a new EffectiveFrom keeps the old row unchanged. Payroll for the earlier month uses the old salary. Overlapping effective ranges are rejected. Direct SQL UPDATE of `BasicSalary` on a closed row fails.

### DI-04 — Raw punches are hard-deleted on reprocess and are not append-only
- **Severity:** Critical
- **Files:** `backend/Services/PunchDataService/internal/repository/repository.go:127-133` (`DeletePunchRecordsForLog`), `internal/processor/service.go:70` (caller), `internal/models/punch_record.go`, `scripts/truncate-punchdatadb-all.sql`, `scripts/cleanup-zkteco-remote-punchrecords.sql`, `internal/db/db.go:82` (AutoMigrate)
- **Current behaviour:** Reprocessing a log file deletes every `PunchRecords` row for that `LogFileId` and re-inserts. There is no trigger, no soft delete and no history. The table has a dedupe unique index (Company, PunchNumber, DeviceId, PunchTime). `PunchTime` is device wall-clock with no offset. `CompanyId` is an `int` that is mapped to the ERP's Guid company in `PunchCompanyIdResolver.cs`. Maintenance scripts in the repository `DELETE` all punch data.
- **Risk:** The original biometric evidence, which is the foundation of every attendance, payroll and compliance fact, can be removed by a normal API action or a script, with no trace. An auditor cannot prove a punch existed.
- **Recommendation:**
  1. Introduce `RawPunchEvents` as the append-only store (it can be the existing table hardened): add `IngestBatchId`, `SourceRowHash`, `ReceivedAtUtc`, `DeviceTimeZone`, `PunchTimeUtc` and `IsSuperseded`.
  2. Reprocess becomes idempotent insert-if-absent using the existing dedupe key. Nothing is deleted.
  3. Add an `INSTEAD OF UPDATE, DELETE` trigger (allowing only the `IsSuperseded` flag, with a reason, through a stored procedure).
  4. Give the Go service a SQL login with INSERT and SELECT only on that table.
  5. Move destructive scripts to a `scripts/dev-only/` folder with a guard that refuses to run unless the database name contains `_dev`.
- **Dependencies:** Attendance `PunchRecordReader`, ImportExport punch import, remote ZKTeco collect.
- **Migration impact:** Additive columns, then a trigger. Replace AutoMigrate with versioned SQL first (RA-02), or AutoMigrate may fight the trigger.
- **Tests (Go and SQL):** Reprocessing the same log twice leaves the row count unchanged. DELETE on `PunchRecords` fails. A punch at 23:58 and a punch at 00:03 keep their order after UTC conversion.

### DI-05 — Manual attendance adjust and approve: no approval workflow, no lock check, spoofable approver
- **Severity:** High
- **Files:** `AttendanceService.Api/Controllers/AttendanceControllers.cs:204-216` (`PATCH adjust`, `PATCH {id}/approve?adminId=`), `AttendanceService.Application/Features/Attendance/Commands/AttendanceCommands.cs:71-100` (`ManualAdjustmentCommand` handler)
- **Current behaviour:** `adjust` directly sets `InTime`, `OutTime` and `Remarks` on `DailyAttendances` and marks it manual. It does **not** check `IsPayrollLocked` or `IsApproved`. The newer `ManualEntryFeature.cs:146, 222` does check both. `approve` takes the approver's ID from the **query string** (`adminId`) rather than the token. Both endpoints only need the generic `attendance.write`, through the `HrAccessFilter` fallback. The same person can adjust and approve. An `AttendanceAdjustment` entity with Old/New values, RequestedBy and ApprovedBy exists but these endpoints do not use it.
- **Risk:** Attendance used by finalised payroll can be changed afterwards. The approval record can name someone who never approved. There is no segregation of duties.
- **Recommendation:** Route every manual change through `AttendanceCorrectionRequests` (reuse `AttendanceAdjustment`): request, then approve or reject by a different user, then apply as a new `AttendanceDailyRevisions` row. Take actor IDs from `ITenantContext.UserId` only. Reject when `IsPayrollLocked`. Retire the legacy `PATCH adjust` after the UI moves to the request flow.
- **Dependencies:** `web/components/hr/*` attendance screens, `BulkAdjustCommand`.
- **Migration impact:** None for the entity (it exists). A new revisions table is needed (see DV-02).
- **Tests:** Adjusting a locked day returns 409. Approve ignores any `adminId` parameter and records the token user. A requester cannot approve their own request.

### DI-06 — Daily attendance can be hard-deleted
- **Severity:** High
- **File:** `AttendanceService.Application/Features/Attendance/Commands/BulkAdjustCommand.cs:115-126` (`DeleteDailyAttendanceCommand`); endpoint `DELETE api/v1/attendance/{id}` (`AttendanceControllers.cs:197`)
- **Current behaviour:** `db.DailyAttendances.Remove(...)` with no lock or approval check. History records the deletion as a `Deleted` change if the EF hook fires.
- **Recommendation:** Disallow delete. Use a correction request that sets the status (for example `Voided`) as a new revision. Add a DB trigger that blocks DELETE.
- **Tests:** DELETE returns 405/409. Direct SQL DELETE fails.

### DI-07 — Attendance engine pairs only the first IN and last OUT; breaks are a fixed policy value
- **Severity:** High
- **File / class:** `AttendanceService.Infrastructure/Services/AttendanceProcessingService.cs:165-285` (punch selection) and `:50-110` (minute calculation); `Application/Common/ShiftPunchWindow.cs`
- **Current behaviour:** From the punches in a window (shift start − 1 h, plus 24 h − 1 s), the engine picks one IN (the first before shift start, else the first in the window) and one OUT (the last at or after the cutoff). It ignores punches within 30 minutes of IN as duplicates and **discards every intermediate punch**. `BreakMinutes` is `policy.LunchBreakMinutes` whatever was actually punched. `WorkingMinutes = (Out − In) − lunch − OT`. Overnight shifts are handled by the 24-hour window. There is no notion of multiple intervals, re-entry or actual break duration. `DailyAttendance` stores exactly one InTime and OutTime.
- **Risk:** A worker who left mid-shift and came back, or took a 2-hour break, gets the same figures as one who worked straight through, which overstates worked time. An unrecorded break would be credited as a 1-hour deduction. Compliance hour checks then run on figures the punches do not support.
- **Recommendation:** Add an `AttendanceWorkIntervals` table (DailyAttendanceRevisionId, Seq, InPunchId, OutPunchId, InUtc, OutUtc, Kind = Work/Break, Source). Pair punches alternately within the window, after dedupe. Derive Working = Σ work intervals; Break = actual gaps, using the policy lunch only as a minimum deduction rule, recorded as such. Flag odd punch counts as `MissingPunch`. Keep the current first/last algorithm as calculation version `v1` so historical results stay reproducible, and introduce `v2` behind a per-company flag.
- **Dependencies:** Payroll monthly summary, compliance `DayFact` (`InTime`, `OutTime`, `BreakMinutes`). Job card UI.
- **Migration impact:** One additive table. No change to existing daily rows.
- **Tests:** 10:00 IN, 14:00 OUT, 15:00 IN, 02:00 (+1 day) OUT → 15 h work, 1 h break. An odd number of punches gives a MissingPunch flag. Re-entry after early departure. A duplicate badge within 30 s. Overnight shift across a month boundary. OT computed from actual work minutes.

### DI-08 — Job, grade, group and work location edited in place; no effective-dated factory or line history
- **Severity:** High
- **File:** `HRService.Infrastructure/Services/EmployeeService.cs:270-277` (GradeId overwrite on the current job row), `:310-335` (`TransferAsync` overwrites `GroupId` and WorkLocation on the current row when department and designation are unchanged); `HRService.Domain/Entities/EmployeeJobInfo.cs:29` (`WorkLocation` is free text)
- **Current behaviour:** Department and designation changes create a new `EmployeeJobInfo` row. Grade, group (line) and work location changes overwrite the current row. There is no Factory entity. `EmployeeTransfer` only records department changes. Employee personal fields (name, NID, address and so on) are overwritten with no history.
- **Risk:** It is impossible to say which factory or line an employee was on in a past month. Compliance reports filter by **current** location (CB-04), so transferred employees disappear from, or appear in, past reports.
- **Recommendation:** Treat every change of Department, Designation, Grade, Group/Line, Section, Floor or WorkLocation/Factory as a new effective-dated `EmployeeJobAssignmentVersions` row. Introduce a `Factory` reference entity in CompanyService and an `EmployeeFactoryAssignmentVersions` row (or a FactoryId column on the job row). Add `EmployeeHistory` (before/after JSON per change, like `AttendanceRecordHistory`) for personal and employment fields.
- **Migration impact:** Additive. Map existing WorkLocation strings to Factory rows through a reviewed lookup.
- **Tests:** A grade change creates a new row and the old row is unchanged. A report for an earlier month uses the earlier factory.

### DI-09 — History capture is application-only and can be bypassed
- **Severity:** High
- **Files:** `AttendanceDbContext.cs:136-165`, `PayrollDbContext.cs:84-118`, `BuildingBlocks/CommonSecurity/EntityHistory.cs`
- **Current behaviour:** History rows are added in `SaveChanges`. `ExecuteUpdate`, `ExecuteDelete`, raw SQL, SSMS, the Go services and the restore endpoint all bypass it. The history tables themselves have no append-only trigger. `AttendanceDbContext.SaveChangesAsync(CancellationToken)` (line 168) is overridden to call base directly. That still reaches the `(bool, token)` overload, so the capture runs today, but the override is fragile and should be removed. Only `EmployeePayroll` is tracked: not earnings, deductions, runs, salary records or HR.
- **Risk:** Any path other than the EF context changes facts with no trace.
- **Recommendation:** Keep the EF capture for rich context (actor, reason). Add SQL Server **temporal tables** (`SYSTEM_VERSIONING = ON`) on DailyAttendances, EmployeePayrolls, PayrollEarnings, PayrollDeductions, EmployeeSalaryInfos and EmployeeJobInfos, so every write path is versioned by the engine. Add append-only triggers on every `*History` table. Add a nightly `IntegrityVerificationLogs` job that compares EF history with temporal history and flags writes that lack an EF history row.
- **Migration impact:** Turning on system versioning is additive (period columns plus a history table). It needs SQL Server 2016 or later, including Express.
- **Tests:** `ExecuteUpdate` on DailyAttendances is still captured in temporal history. DELETE on `AttendanceRecordHistory` fails.

### DI-10 — Payroll lock, approve and unlock policies exist but no endpoint enforces them
- **Severity:** High
- **Files:** `Platform.Host/Program.cs:268-271` (policies `PayrollLock`, `PayrollUnlock`, `PayrollApprove`); search for `PayrollPermissions.PayrollLock|PayrollUnlock|PayrollApprove` outside Program.cs finds **no usages**. `HrOps.IsLocked` derives "locked" from status strings (`HrOpsFeature.cs:185`).
- **Current behaviour:** There is no explicit finalise, lock or unlock state transition with an actor and timestamp. "Locked" is inferred from `Status` values that the code sets elsewhere, or nothing sets.
- **Recommendation:** Add an explicit `PayrollRun` state machine (Draft → Processed → Approved → Finalized → Paid, plus Superseded) with dedicated endpoints protected by the existing policies, `FinalizedBy/At` and `UnlockReason`, and audit events. Unlock is SuperAdmin-only, needs a reason and creates an adjustment run instead of reopening.
- **Tests:** An approve endpoint without `PayrollApprove` returns 403. A finalised run cannot be reprocessed. Unlock without a reason is rejected.

### DI-11 — The compliance audit chain is not anchored externally
- **Severity:** Medium
- **File:** `ComplianceService.Infrastructure/Services/ComplianceAuditLog.cs`
- **Current behaviour:** SHA-256 chain plus trigger plus verify endpoint. Good, but deleting the **newest** N rows (after `DISABLE TRIGGER`, which `sa` can do) leaves a valid shorter chain, and the verify endpoint would report "valid".
- **Recommendation:** Periodically (hourly) write the current head `(Id, Hash, OccurredAt)` to `IntegrityVerificationLogs` **and** to an external store the ERP database login cannot modify: a WORM or immutable blob, a signed file on a separate host, or an email or ticket to the compliance owner. `VerifyAsync` must compare against the last anchor. Document honestly that the hash chain detects tampering; it does not prevent it.
- **Tests:** Removing the last row is detected against the anchor.

### DI-12 — One `sa` login for everything; no database role separation
- **Severity:** High
- **Files:** All connection strings (RA-01)
- **Current behaviour:** Each service, the Go services and the restore endpoint connect as `sa`.
- **Risk:** Triggers and permissions are meaningless against `sysadmin`. One compromised service can rewrite every other service's history.
- **Recommendation:** Per database: an `app_<service>` login with `db_datareader`/`db_datawriter`, plus `DENY UPDATE, DELETE` on append-only tables and `DENY ALTER` (so it cannot disable triggers). A separate `migrator_<service>` login is used only by `migrate.ps1`. A read-only `report_reader` login is used by ComplianceDataSource when it is split out. The backup job uses `db_backupoperator`.
- **Migration impact:** None to schema. This is deployment script work (`deploy/windows/install.ps1`).
- **Tests:** An integration test with the app login: `DISABLE TRIGGER` fails and `DELETE FROM PunchRecords` fails.

### DI-13 — Database restore through the API with `WITH REPLACE`
- **Severity:** Medium
- **File:** `Platform.Host/Administration/DatabaseBackupController.cs:69-94`
- **Current behaviour:** A single SuperAdmin can `RESTORE DATABASE ... WITH REPLACE` from the API, overwriting all current data, including audit tables, with an older backup.
- **Recommendation:** Remove restore from the online API, or require a second approver and a mandatory pre-restore backup, and write an external audit anchor before and after. Restore should normally be an offline runbook step. Keep backup and verify.
- **Tests:** Restore without a second approval returns 403.

## 3. Required data-integrity tests (Phase 3 backlog)

| Area | Test |
|---|---|
| Punch | Reprocessing a log does not delete. UPDATE/DELETE on raw punches fails. Dedupe is idempotent. UTC conversion preserves order across midnight. |
| Attendance | Multiple IN/OUT, overnight, break intervals, missing punch, re-entry, duplicate badge, OT from actual minutes. An approved correction creates a new revision and the original stays. A correction on a locked day is rejected. The approver comes from the token. |
| HR | A salary revision keeps the old row. Payroll for an earlier month uses the earlier salary. A factory transfer keeps the earlier assignment. Personal field changes produce EmployeeHistory. |
| Payroll | Reprocess of a finalised or paid month is rejected. Reprocess supersedes and does not delete. An adjustment ledger entry needs an approver different from the requester. A fixed-salary line never carries synthetic PresentDays. |
| Bypass | `ExecuteUpdate`, raw SQL and the app login cannot alter append-only tables or disable triggers. Temporal history captures writes outside EF. |
