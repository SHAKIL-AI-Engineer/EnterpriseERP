# Data Integrity Design (Phase 2 — design only)

Closes DI-01 … DI-13 from [../audit/DATA_INTEGRITY_AUDIT.md](../audit/DATA_INTEGRITY_AUDIT.md). Legend: **[existing]**, **[improve]**, **[new]**.

## 0. Conventions used by every table below

| Convention | Rule |
|---|---|
| Keys | `uniqueidentifier` PK (`NEWSEQUENTIALID()` default for new tables) to match the repository, except high-volume append logs, which use `bigint IDENTITY`. |
| Tenancy | Every business row has `CompanyId uniqueidentifier NOT NULL`. Factory-scoped rows also have `FactoryId`. `TenantDbContext` filters **[existing]** apply. |
| Time | New columns: `...Utc datetime2(7)` holding UTC, **or** `datetimeoffset(7)`. Business dates (`WorkDate`, `AttendanceDate`) are a local `date` in the factory's zone (`Asia/Dhaka`). Existing `BusinessTime.Now` columns stay readable and get a UTC companion column (RA-08). |
| Actor | `CreatedBy`/`RequestedBy`/`ApprovedBy` are `uniqueidentifier` Auth user IDs, **always taken from the token** (`ITenantContext.UserId`), never from the request body or query. |
| Revisions | `RevisionNo int NOT NULL` starts at 1 and increments by 1 per approved change. A trigger enforces `inserted.RevisionNo = deleted.RevisionNo + 1` where in-place head updates are allowed. |
| Correlation | `CorrelationId` is the request trace ID (`CorrelationIdMiddleware` **[existing]**). |
| Policy classes | **A** = append-only: no UPDATE or DELETE ever. **R** = revisioned head: the current row may be updated only through the revision workflow, and each change writes an A-class revision row. **F** = freezable: mutable until finalised, then A-class. |

---

## 1. Raw biometric punches — `PunchDataDB.dbo.PunchRecords` **[improve]** (logical name *RawPunchEvents*)

| Item | Design |
|---|---|
| Purpose | The original device event, exactly as received. This is the evidence base for attendance. |
| PK | `Id uniqueidentifier` **[existing]** (`nvarchar(36)` today; keep as is, see migration plan). |
| FK | `LogFileId → PunchLogFiles.Id` **[existing]**. `IngestBatchId → PunchIngestBatches.Id` **[new]**. |
| Columns (existing) | `CompanyId int`, `PunchNumber`, `DeviceId`, `PunchTime` (device wall-clock), `Source`, `CreatedAt`. |
| Columns (new) | `PunchTimeUtc datetime2`, `DeviceTimeZone varchar(64) DEFAULT 'Asia/Dhaka'`, `ReceivedAtUtc`, `SourceRowHash char(64)` (SHA-256 of the raw line or remote row), `IngestBatchId`, `IsSuperseded bit DEFAULT 0`, `SupersededReason nvarchar(500)`, `SupersededBy`, `SupersededAtUtc`. |
| Constraints | Existing dedupe unique `ux_punch_dedupe (CompanyId, PunchNumber, DeviceId, PunchTime)` **[existing]**. `CHECK (IsSuperseded = 0 OR SupersededReason IS NOT NULL)`. |
| Indexes | Existing `idx_punch_company_time`, `idx_punch_emp_time`. New `IX_Punch_Utc (CompanyId, PunchTimeUtc)`. |
| Ownership | PunchDataService (Go). Attendance reads only. |
| Update/delete | **Class A.** `INSTEAD OF DELETE` trigger always raises an error. `INSTEAD OF UPDATE` only allows `IsSuperseded`, `Superseded*` to go from 0 to 1, and only when `SESSION_CONTEXT('erp.supersede') = 1` (set by `dbo.usp_SupersedePunch`). |
| Revision strategy | None. Punches are facts. A wrong device read is **superseded** with a reason, never edited. Corrections live in the attendance layer. |
| Write-path change | `DeletePunchRecordsForLog` is removed. Reprocess = `INSERT … WHERE NOT EXISTS` on the dedupe key (GORM `OnConflict{DoNothing:true}` cannot be used with SQL Server; use `MERGE … WHEN NOT MATCHED THEN INSERT`). |

The Attendance copy `AttendanceServiceDB.AttendancePunches` **[existing]** is treated as a **cache** keyed by `RawPunchLogId`. It is class A as well, and `DeviceLogs` **[existing]** gets the same trigger.

## 2. Attendance work intervals — `AttendanceWorkIntervals` **[new]**

| Item | Design |
|---|---|
| Purpose | Pairs IN/OUT punches into work and break intervals for one attendance revision (DI-07). |
| PK | `Id uniqueidentifier`. |
| FK | `AttendanceDailyRevisionId → AttendanceDailyRevisions.Id` (cascade not allowed). `InPunchId`, `OutPunchId → AttendancePunches.Id` (nullable for missing punches or manual intervals). |
| Columns | `CompanyId`, `Seq smallint`, `Kind varchar(10) CHECK IN ('Work','Break')`, `StartUtc`, `EndUtc NULL`, `Minutes int` (computed persisted `DATEDIFF(minute, StartUtc, EndUtc)`), `Source varchar(20) CHECK IN ('Device','Correction','Policy')`, `Flags varchar(200)` (MissingIn, MissingOut, Duplicate, ReEntry). |
| Constraints | Unique `(AttendanceDailyRevisionId, Seq)`. `CHECK (EndUtc IS NULL OR EndUtc > StartUtc)`. |
| Indexes | `(CompanyId, AttendanceDailyRevisionId)`. |
| Ownership | Attendance. |
| Update/delete | **Class A.** Written once together with its revision. |
| Revision strategy | Intervals belong to a revision. A new revision writes a new interval set. |

**Engine v2 pairing rule (design):** sort punches in the shift window; drop duplicates within `DuplicateSkip` (30 s for device double-reads, configurable; the 30-minute IN debounce **[existing]** becomes a policy parameter); alternate IN and OUT; an odd remainder raises a `MissingOut`/`MissingIn` flag, and no minutes are credited for an unpaired edge; gaps between work intervals become `Break` intervals; `WorkedMinutes = Σ Work`; `BreakMinutes = Σ Break`. Then the policy `MinimumBreakDeduction` applies only if `BreakMinutes` is less than the statutory minimum, and the adjustment is recorded as a `Policy` interval, never hidden. Overnight shifts are handled because the window is in UTC and `WorkDate` is the local date of the shift start.

Worked example (requirement): IN 10:00, OUT 13:00, IN 14:00, OUT 02:00 (+1 day) gives Work 3 h + 12 h = 15 h, Break 1 h, `WorkDate` = the start date.

## 3. Attendance revisions — `AttendanceDailyRevisions` **[new]** + `DailyAttendances` **[improve]**

`DailyAttendances` **[existing]** stays the **current head** (unique `(CompanyId, EmployeeId, AttendanceDate)` **[existing]**), so existing queries and payroll keep working.

| Item | Design |
|---|---|
| Purpose | An immutable record of every computed or corrected state of an attendance day. |
| PK | `Id uniqueidentifier`. |
| FK | `DailyAttendanceId → DailyAttendances.Id`. `CorrectionRequestId → AttendanceCorrectionRequests.Id` (NULL for engine runs). `ProcessBatchId → AttendanceProcessBatches.Id` **[existing table]**. |
| Columns | `CompanyId`, `FactoryId`, `EmployeeId`, `WorkDate date`, `RevisionNo`, `ShiftId`, `ShiftPolicyVersionId`, `CalculationVersion varchar(40)` (for example `attendance-calc/1.0.0`), `Status`, `DayType`, `FirstInUtc`, `LastOutUtc`, `WorkedMinutes`, `BreakMinutes`, `OvertimeMinutes`, `LateMinutes`, `EarlyOutMinutes`, `MissingPunch bit`, `Basis varchar(20) CHECK IN ('Device','Corrected','Manual','Leave','Holiday')`, `InputHash char(64)` (hash of the punch IDs and policy version used), `CreatedAtUtc`, `CreatedBy`, `Reason`. |
| Constraints | Unique `(DailyAttendanceId, RevisionNo)`. `CHECK (Basis <> 'Corrected' OR CorrectionRequestId IS NOT NULL)`. |
| Indexes | `(CompanyId, EmployeeId, WorkDate, RevisionNo DESC)`, `(CompanyId, WorkDate)`. |
| Ownership | Attendance. |
| Update/delete | **Class A** (trigger). |
| Revision strategy | Every reprocess or approved correction inserts revision N+1 and then updates the head row's projected columns plus `CurrentRevisionNo` and `CurrentRevisionId` (new head columns), all in one transaction. A day with `IsPayrollLocked = 1` **[existing column]** rejects new revisions. Post-lock changes go to the payroll adjustment ledger (§9). |
| Head row policy | **Class R.** A trigger on `DailyAttendances` rejects an UPDATE unless `inserted.CurrentRevisionNo = deleted.CurrentRevisionNo + 1` **and** a revision row with that number exists. It rejects every DELETE (DI-06). |

`AttendanceRecordHistory` **[existing]** is kept for continuity (EF before/after JSON). Once temporal tables are on, it becomes redundant for new writes but stays readable.

## 4. Attendance correction approval — `AttendanceAdjustments` **[improve]** (logical name *AttendanceCorrectionRequests*)

The entity already has OldIn/Out, NewIn/Out, Old/NewStatus, Reason, ApprovalStatus, RequestedBy/At, ApprovedBy/At and RejectedBy/At/Reason **[existing]**. Improvements:

| Item | Design |
|---|---|
| New columns | `RequestNo` (per company sequence), `BaseRevisionNo int` (the revision the request was made against), `ProposedIntervalsJson`, `EvidenceFileId` (optional), `AppliedRevisionId`, `RevisionNo` (of the request itself), `CorrelationId`. |
| Constraints | `CHECK (ApprovedBy IS NULL OR ApprovedBy <> RequestedBy)` (segregation of duties). `CHECK (ApprovalStatus <> 'Approved' OR ApprovedAt IS NOT NULL)`. Filtered unique index: one Pending request per `(DailyAttendanceId)`. |
| Workflow | `Pending → Approved → Applied` or `Pending → Rejected`. Applying is done by the system: it creates `AttendanceDailyRevisions` with `Basis='Corrected'`. If the head has moved past `BaseRevisionNo`, the request goes back to `Stale` and must be re-reviewed. |
| Update/delete | **Class F.** It is editable only while Pending and only by the requester. After a decision it is append-only (trigger). |
| API | `POST /attendance/corrections`, `POST /attendance/corrections/{id}/approve`, `.../reject`. The legacy `PATCH /attendance/adjust`, `PATCH /{id}/approve?adminId=` and `DELETE /attendance/{id}` (DI-05/06) are deprecated, then removed. |

## 5. Employee history — `EmployeeHistory` **[new]**

| Item | Design |
|---|---|
| Purpose | Field-level history of personal and employment fields on `Employees` (name, NID, DOB, phone, status, join date, and so on). |
| PK | `Id bigint IDENTITY`. |
| FK | `EmployeeId → Employees.Id`. |
| Columns | `CompanyId`, `RevisionNo`, `ChangeType (Created/Updated/StatusChanged/Separated)`, `ChangedFields`, `BeforeJson`, `AfterJson`, `Reason`, `ChangedBy`, `ChangedAtUtc`, `Source (UI/Import/System)`, `CorrelationId`. |
| Constraints | Unique `(EmployeeId, RevisionNo)`. |
| Update/delete | **Class A.** |
| Revision strategy | Captured by an EF interceptor (the same pattern as `EntityHistory.Capture` **[existing]**). `Employees` gets `RevisionNo` and system versioning, so non-EF writes are still captured. Sensitive fields (NID, phone) are stored in history **encrypted** (Always Encrypted or app-level AES) because history outlives the employee's consent window. |

`EmployeeStatusHistory` and `EmployeeSeparation` **[existing]** stay and are referenced by `EmployeeHistory.ChangeType`.

## 6. Salary history — salary of record = `Payroll.EmployeeSalaries` **[improve]** (logical name *EmployeeSalaryVersions*)

**Validated fact:** `Payroll.EmployeeSalaries` is already effective-dated and closes and inserts on assignment (`SalaryHandlers.cs`). HR `EmployeeSalaryInfos` overwrites in place (DI-03). Decision (ADR-007): **Payroll owns the salary of record. HR salary fields become a read-through view.**

| Item | Design |
|---|---|
| PK | `Id uniqueidentifier` **[existing]**. |
| FK | `SalaryStructureId → SalaryStructures.Id` **[existing]**. `ChangeRequestId → SalaryIncrementRequests.Id` **[existing table]** (NULL for joining salary). |
| Existing columns | `CompanyId, EmployeeId, SalaryCalculationType, Gross, Basic, HouseRent, Medical, Conveyance, Food, EffectiveFrom (date), EffectiveTo, IsCurrent, CreatedAt, CreatedBy`. |
| New columns | `RevisionNo`, `Reason`, `ApprovedBy`, `ApprovedAtUtc`, `SupersedesId`, `Source (Joining/Increment/Correction/Import/Migration)`, `CreatedAtUtc`. |
| Constraints | Filtered unique `(CompanyId, EmployeeId) WHERE IsCurrent = 1` **[existing]**. **New** non-overlap check: an `AFTER INSERT` trigger rejects overlapping `[EffectiveFrom, EffectiveTo]` per employee. `CHECK (EffectiveTo IS NULL OR EffectiveTo >= EffectiveFrom)`. Unique `(EmployeeId, RevisionNo)`. |
| Update/delete | **Class A** except the close-out: the trigger allows an UPDATE only of `IsCurrent 1→0` and `EffectiveTo NULL→date` on the predecessor in the same transaction as a new insert. No DELETE. |
| Back-dating | A revision whose `EffectiveFrom` falls in a **finalised** payroll month is accepted, but it does not touch the finalised run. It creates a `PayrollAdjustmentLedger` arrears line (§9) for the next run. |
| HR side | `EmployeeSalaryInfos` is frozen. The HR edit form calls the payroll salary command (an `SalaryIncrementRequest` for changes and a direct assign for joining). A one-time migration copies HR-only salaries into `EmployeeSalaries` with `Source='Migration'`. |

## 7. Factory, department and job assignment history — `EmployeeJobInfos` **[improve]** (logical name *EmployeeJobAssignmentVersions*) + `Factories` **[new]**

| Item | Design |
|---|---|
| `Factories` (CompanyServiceDB) | PK `Id`; `CompanyId FK → Companies.Id`; `Code` (unique per company); `Name`; `Address`; `TimeZone DEFAULT 'Asia/Dhaka'`; `IsActive`; `LegacyWorkLocation nvarchar(200)` (the string it was mapped from). Unique `(CompanyId, Code)`. Class R (rename audited; never deleted, only deactivated). |
| Assignment row | One row per assignment version. Existing columns: `DepartmentId, SectionId, DesignationId, GradeId, GroupId, SupervisorId, WorkLocation, EffectiveFrom, EffectiveTo, IsCurrent` **[existing]**. New: `FactoryId`, `FloorId`, `LineId`, `RevisionNo`, `ChangeKind (Join/Transfer/Promotion/Regrade/LineChange/Correction)`, `Reason`, `ApprovedBy`, `ApprovedAtUtc`, `SupersedesId`, `CreatedAtUtc`, `CreatedBy`. |
| Constraints | Filtered unique `(EmployeeId) WHERE IsCurrent = 1`. No-overlap trigger. Unique `(EmployeeId, RevisionNo)`. |
| Update/delete | **Class A** with the close-out exception, as for salary. **Every** change of department, designation, grade, group, line, floor, factory or work location creates a new version (DI-08). `currentJob.GradeId = …` and `currentJob.GroupId = …` in `EmployeeService` **[existing]** must be replaced. |
| `EmployeeFactoryAssignmentVersions` | Not a separate table. Factory is a column of the assignment version (ADR-006 avoids duplicating the assignment concept). |
| `EmployeeTransfers` **[existing]** | Kept as the *request/document* (with letters). It links to the assignment version it created through `ResultingJobInfoId` (new). |

## 8. Payroll processing history — `PayrollRuns` **[improve]**, `EmployeePayrolls` **[improve]**, `PayrollEarnings`/`PayrollDeductions` **[existing]**, `PayrollRunSnapshots` **[new]** (logical name *PayrollSnapshots*)

### 8.1 Run state machine (DI-10)

```mermaid
stateDiagram-v2
  [*] --> Processing
  Processing --> Processed: all employees computed
  Processing --> Failed
  Processed --> Superseded: reprocess (new run created)
  Processed --> Approved: PayrollApprove (≠ processor)
  Approved --> Finalized: PayrollLock → snapshot written
  Finalized --> Paid: payments recorded
  Finalized --> Finalized: adjustments via ledger only
  Approved --> Processed: reject (reason)
```

| Table | Changes |
|---|---|
| `PayrollRuns` | Existing: `CompanyId, YearNo, MonthNo, StartDate, EndDate, ProcessingMode, AppliedPolicyCode/Version, RunNo, RunStatus, ProcessedBy` **[existing]**, unique `(CompanyId, YearNo, MonthNo, RunNo)` **[existing]**. New: `RunKind (Regular/OffCycle/Adjustment)`, `SupersedesRunId FK → PayrollRuns.Id`, `IsCurrent bit`, `ApprovedBy/AtUtc`, `FinalizedBy/AtUtc`, `CalculationVersion`, `AttendanceSourceHash`, `SalarySourceHash`, `SnapshotId`. Filtered unique `(CompanyId, YearNo, MonthNo, RunKind) WHERE IsCurrent = 1 AND RunKind='Regular'`. **Class F.** |
| `EmployeePayrolls` | Existing unique `(CompanyId, EmployeeId, YearNo, MonthNo)` **[existing]** blocks multiple runs per month. Expand: add `IsCurrent bit` and a new filtered unique `(CompanyId, EmployeeId, YearNo, MonthNo) WHERE IsCurrent = 1`. Contract: drop the old unique index (MIGRATION plan §5.3). New columns: `AttendanceBasis ('Attendance','NotAttendanceBased')`, `AttendanceRevisionSetHash`, `SalaryVersionId FK → EmployeeSalaries.Id`, `AssignmentVersionId`, `CalculationVersion`. **Class F** (frozen when the run is Finalized). |
| `PayrollEarnings`, `PayrollDeductions` | **Class F** through the parent run status (trigger joins to the run). |
| `PayrollRunSnapshots` | PK `Id`; FK `PayrollRunId` (unique); `CanonicalJson varbinary(max)` (gzip); `InputHash`, `OutputHash`; `VersionEnvelopeJson`; `CreatedAtUtc`, `CreatedBy`. **Class A.** It is written at Finalize. |

**Reprocess (replaces DI-01 behaviour):** allowed only while the current run is `Processed` or `Failed`. It creates a new run (`RunNo+1`, `SupersedesRunId`), new `EmployeePayrolls` rows, and flips `IsCurrent` in one transaction. Old rows are never deleted. Advance installments are linked to the run that consumed them (`SalaryAdvanceInstallments.EmployeePayrollId` **[existing]**). On supersede, the installment is re-pointed **only** if the old run was never Approved.

**NonCompliance (DI-02):** `SalaryProcessingModeProfiles.SyntheticFullMonthAttendance` **[existing]** is retired. Fixed-salary employees are computed with `AttendanceBasis='NotAttendanceBased'`; `PresentDays`, `AbsentDays` and `LeaveDays` are stored **NULL**, not 30/0/0; and nothing claims `IsApproved`. The mode is renamed `FixedSalary` in the UI. Existing enum values are kept for compatibility.

## 9. Payroll adjustment ledger — `PayrollAdjustmentLedger` **[new]**

| Item | Design |
|---|---|
| Purpose | The only way to change money after a run is Finalized: arrears, recoveries, reversals and corrections. |
| PK | `Id uniqueidentifier`. |
| FK | `CompanyId`; `EmployeeId`; `OriginalRunId → PayrollRuns.Id`; `OriginalEmployeePayrollId → EmployeePayrolls.Id`; `AppliedInRunId → PayrollRuns.Id` (NULL until picked up); `ReversesEntryId → PayrollAdjustmentLedger.Id`; `SourceSalaryVersionId`, `SourceAttendanceRevisionId` (what caused it). |
| Columns | `EntryNo` (sequence), `PeriodYear/Month` (the period corrected), `Kind (Arrear/Recovery/Reversal/Correction)`, `Component (Basic/OT/…)`, `Amount decimal(18,2)` (signed), `Reason nvarchar(1000) NOT NULL`, `RequestedBy`, `RequestedAtUtc`, `ApprovedBy`, `ApprovedAtUtc`, `Status (Pending/Approved/Rejected/Applied)`, `RevisionNo`, `CorrelationId`. |
| Constraints | `CHECK (ApprovedBy <> RequestedBy)`. `CHECK (Status <> 'Applied' OR AppliedInRunId IS NOT NULL)`. Unique `(CompanyId, EntryNo)`. |
| Indexes | `(CompanyId, EmployeeId, PeriodYear, PeriodMonth)`, `(CompanyId, Status)`. |
| Update/delete | **Class F**: Pending rows are editable by the requester. Approved and Applied rows are append-only. A mistake is fixed with a `Reversal` entry. |

## 10. Audit events — `AuditDB.audit.AuditEvents` **[new, generalised from `compliance.AuditEvents`]**

| Item | Design |
|---|---|
| Purpose | One append-only, hash-chained log of security- and business-relevant actions across modules. |
| PK | `Id bigint IDENTITY` **[existing pattern]**. |
| Columns | The existing set (`OccurredAt, ActorUserId, ActorName, ActorRoles, Action, ResourceType, ResourceId, CompanyId, WorkLocation, PeriodFrom/To, Outcome, IpAddress, UserAgent, TraceId, DetailsJson, PreviousHash, Hash`) **[existing]**. New: `Module`, `FactoryId`, `ActorUserType`, `RecordRevisionNo`, `OldValueJson`, `NewValueJson`, `Reason`, `ApprovalRef`, `Source (UI/API/Import/System/Job)`, `CorrelationId`, `ChainId` (one chain per module, so modules do not contend for the global applock). |
| Constraints | `INSTEAD OF UPDATE, DELETE` trigger **[existing pattern]**. Unique `(ChainId, Id)`. |
| Indexes | Existing `(OccurredAt)`, `(CompanyId, OccurredAt)`, `(ActorUserId, OccurredAt)`. New: `(Module, ResourceType, ResourceId)`. |
| Write path | Modules write an outbox row in their own transaction. The in-process relay appends to AuditDB using the existing `sp_getapplock` chain algorithm **[existing]**. A failed relay retries, and the outbox guarantees at-least-once delivery. Dedupe uses `UNIQUE (SourceMessageId)`. |
| Anchoring | Hourly: `IntegrityVerificationLogs` row plus an external copy of `(ChainId, Id, Hash, UtcNow)` (DI-11). |
| Existing `compliance.AuditEvents` | Remains readable as chain `compliance-legacy`, verified once, and its head is anchored before the cut-over. |

## 11. Preventing bypass of audit controls

| Write path | Control |
|---|---|
| EF `SaveChanges` | `AppendOnlySaveChangesInterceptor`: throws if a tracked `IAppendOnly` entity is Modified or Deleted, or an `IRevisioned` head changes without a matching new revision in the same unit of work. This generalises `ComplianceDbContext.GuardImmutableAsync` **[existing]**. |
| EF `ExecuteUpdate` / `ExecuteDelete` | `BulkWriteGuardInterceptor` (a `DbCommandInterceptor`) inspects generated UPDATE/DELETE SQL against a registry of protected tables and throws. An architecture test (NetArchTest or Roslyn analyser) forbids `ExecuteUpdate`/`ExecuteDelete`/`ExecuteSqlRaw` on protected `DbSet`s outside the `*.Infrastructure.Integrity` namespace. |
| Raw SQL from the app | The same command interceptor. In addition, the app SQL login has `DENY UPDATE, DELETE` on class-A tables. |
| SSMS / ad-hoc SQL by staff | Triggers (class A, R and F rules), plus temporal tables recording every change with the period, plus personal logins (no shared `sa`) so `ORIGINAL_LOGIN()` is meaningful. A trigger that raises an error rolls back its own transaction, so it cannot log the attempt to a table. Blocked attempts are therefore recorded by **SQL Server Audit** (`UPDATE`/`DELETE` action groups on protected tables), as below. |
| Disabling triggers | App logins lack `ALTER` on the schema, so they cannot `DISABLE TRIGGER`. A server-level **SQL Server Audit** (available in all editions since 2016 SP1 for database-level audit specs) records `SCHEMA_OBJECT_CHANGE_GROUP` and `DATABASE_OBJECT_CHANGE_GROUP` to a file outside the data directory. |
| Go services | Their own logins with INSERT and SELECT only on raw punch tables. |
| Restore over live data | Restore is removed from the online API (DI-13) and runs from the runbook with a pre-restore anchor. After a restore, the verify job compares the chain head with the external anchor and raises an alert on rollback. |
| `sa` / sysadmin | Cannot be prevented technically. It is **detected**: the external anchor, SQL Server Audit to a separate host, and the temporal history comparison job. Documented as residual risk (ADR-011). |

### Integrity verification job **[new]** → `IntegrityVerificationLogs`

Runs nightly and on demand:

1. Verify each audit chain against the last external anchor.
2. Recompute `ContentHash` of every published rule version (CB-07).
3. Recompute `OutputHash` of N random finalised snapshots.
4. Compare temporal history row counts with domain revision counts per table for the day. Any temporal change without a domain revision is a bypass suspect.
5. Check that no punch row's `SourceRowHash` duplicates exist, and that punch counts per batch match the batch header.

Each check writes `(Id, CheckName, StartedAtUtc, FinishedAtUtc, Result OK/Failed, Details, AnchorRef)`. Failures raise a Notification (NotificationService **[existing]**).

## 12. Backup strategy (integrity view)

- Full backup nightly, differential every 4 h and log backup every 15 min (full recovery model) for PunchData, Attendance, HR, Payroll, Compliance, Buyer and Audit. `WITH CHECKSUM` plus `RESTORE VERIFYONLY` **[existing pattern in `DatabaseBackupController`]**.
- Copy to a second host or offline media. Keep 35 days, plus month-end backups for 7 years (payroll and labour record retention; confirm with legal).
- AuditDB log backups go to immutable storage.
- A restore drill is run quarterly and recorded in `IntegrityVerificationLogs`.
