# Enterprise ERP — Target ERD (Phase 2 — design only)

Naming: physical table names are used where a table already exists (for example `EmployeeJobInfos`). The requirement's logical name is given in the notes (for example *EmployeeJobAssignmentVersions*), so no concept is duplicated. Relationships that cross databases are **logical** (no SQL FK). They are enforced by the application and checked by the verification job. Each diagram is grouped by owning database.

Legend in notes: **E** = existing table, **E+** = existing table with new columns, **N** = new table.

## 1. Organisation and HR (CompanyServiceDB, HRServiceDB, PayrollServiceDB salary)

```mermaid
erDiagram
  COMPANY ||--o{ FACTORY : has
  COMPANY ||--o{ DEPARTMENT : has
  COMPANY ||--o{ EMPLOYEE : employs
  FACTORY ||--o{ EMPLOYEE_JOB_INFO : "assigned in"
  DEPARTMENT ||--o{ EMPLOYEE_JOB_INFO : "assigned in"
  DESIGNATION ||--o{ EMPLOYEE_JOB_INFO : "assigned as"
  GRADE ||--o{ EMPLOYEE_JOB_INFO : graded
  LINE ||--o{ EMPLOYEE_JOB_INFO : "works on"
  EMPLOYEE ||--o{ EMPLOYEE_JOB_INFO : "assignment versions"
  EMPLOYEE ||--o{ EMPLOYEE_HISTORY : "field history"
  EMPLOYEE ||--o{ EMPLOYEE_SALARY : "salary versions"
  EMPLOYEE ||--o{ SALARY_INCREMENT_REQUEST : requests
  SALARY_INCREMENT_REQUEST |o--o| EMPLOYEE_SALARY : "produces"
  EMPLOYEE_SALARY |o--o| EMPLOYEE_SALARY : supersedes
  EMPLOYEE_JOB_INFO |o--o| EMPLOYEE_JOB_INFO : supersedes
  EMPLOYEE ||--o{ EMPLOYEE_TRANSFER : "transfer documents"
  EMPLOYEE_TRANSFER |o--o| EMPLOYEE_JOB_INFO : "resulting version"

  COMPANY {
    uuid Id PK "E"
    string CompanyNameEn
  }
  FACTORY {
    uuid Id PK "N"
    uuid CompanyId FK
    string Code "unique per company"
    string TimeZone "Asia/Dhaka"
    string LegacyWorkLocation
    bool IsActive
  }
  DEPARTMENT {
    uuid Id PK "E"
    uuid CompanyId FK
  }
  DESIGNATION {
    uuid Id PK "E"
  }
  GRADE {
    uuid Id PK "E"
  }
  LINE {
    uuid Id PK "E"
    uuid SectionId FK
  }
  EMPLOYEE {
    uuid Id PK "E+"
    uuid CompanyId FK
    string EmployeeID
    int PunchNumber
    int RevisionNo "N col"
  }
  EMPLOYEE_JOB_INFO {
    uuid Id PK "E+ logical EmployeeJobAssignmentVersions"
    uuid EmployeeId FK
    uuid FactoryId FK "N col"
    uuid DepartmentId FK
    uuid DesignationId FK
    uuid GradeId FK
    uuid LineId FK "N col"
    date EffectiveFrom
    date EffectiveTo
    bool IsCurrent "filtered unique"
    int RevisionNo "N col"
    string ChangeKind "N col"
    uuid SupersedesId "N col"
  }
  EMPLOYEE_HISTORY {
    bigint Id PK "N"
    uuid EmployeeId FK
    int RevisionNo
    string BeforeJson
    string AfterJson
    uuid ChangedBy
    datetime ChangedAtUtc
  }
  EMPLOYEE_SALARY {
    uuid Id PK "E+ Payroll.EmployeeSalaries = salary of record"
    uuid EmployeeId FK
    decimal GrossSalary
    decimal BasicSalary
    date EffectiveFrom
    date EffectiveTo
    bool IsCurrent
    int RevisionNo "N col"
    uuid ChangeRequestId FK "N col"
    uuid SupersedesId "N col"
  }
  SALARY_INCREMENT_REQUEST {
    uuid Id PK "E"
    uuid EmployeeId FK
    string Status
    uuid ApprovedBy
  }
  EMPLOYEE_TRANSFER {
    uuid Id PK "E+"
    uuid EmployeeId FK
    uuid ResultingJobInfoId FK "N col"
  }
```

## 2. Punches and attendance (PunchDataDB, AttendanceServiceDB)

```mermaid
erDiagram
  PUNCH_INGEST_BATCH ||--o{ PUNCH_RECORD : contains
  PUNCH_LOG_FILE ||--o{ PUNCH_RECORD : "parsed into"
  PUNCH_RECORD ||--o| ATTENDANCE_PUNCH : "cached as"
  DAILY_ATTENDANCE ||--|{ ATTENDANCE_DAILY_REVISION : "revisions"
  DAILY_ATTENDANCE ||--o| ATTENDANCE_DAILY_REVISION : "current revision"
  ATTENDANCE_DAILY_REVISION ||--o{ ATTENDANCE_WORK_INTERVAL : "intervals"
  ATTENDANCE_PUNCH |o--o{ ATTENDANCE_WORK_INTERVAL : "in punch"
  ATTENDANCE_PUNCH |o--o{ ATTENDANCE_WORK_INTERVAL : "out punch"
  DAILY_ATTENDANCE ||--o{ ATTENDANCE_ADJUSTMENT : "correction requests"
  ATTENDANCE_ADJUSTMENT |o--o| ATTENDANCE_DAILY_REVISION : "applied as"
  ATTENDANCE_PROCESS_BATCH ||--o{ ATTENDANCE_DAILY_REVISION : "computed by"
  DAILY_ATTENDANCE ||--o{ ATTENDANCE_RECORD_HISTORY : "legacy EF history"

  PUNCH_INGEST_BATCH {
    uuid Id PK "N"
    string Source
    datetime ReceivedAtUtc
    int RowCount
  }
  PUNCH_LOG_FILE {
    uuid Id PK "E"
  }
  PUNCH_RECORD {
    uuid Id PK "E+ logical RawPunchEvents, append-only"
    int CompanyId "dedupe key part"
    int PunchNumber
    string DeviceId
    datetime PunchTime "device wall-clock"
    datetime PunchTimeUtc "N col"
    string DeviceTimeZone "N col"
    string SourceRowHash "N col"
    bool IsSuperseded "N col"
  }
  ATTENDANCE_PUNCH {
    uuid Id PK "E append-only cache"
    uuid EmployeeId
    datetime PunchTime
    uuid RawPunchLogId FK
  }
  DAILY_ATTENDANCE {
    uuid Id PK "E+ current head"
    uuid CompanyId
    uuid EmployeeId
    date AttendanceDate "unique with Company+Employee"
    int CurrentRevisionNo "N col"
    uuid CurrentRevisionId FK "N col"
    bool IsPayrollLocked
  }
  ATTENDANCE_DAILY_REVISION {
    uuid Id PK "N append-only"
    uuid DailyAttendanceId FK
    int RevisionNo
    uuid FactoryId
    date WorkDate
    string CalculationVersion
    uuid ShiftPolicyVersionId
    int WorkedMinutes
    int BreakMinutes
    int OvertimeMinutes
    string Basis
    uuid CorrectionRequestId FK
    string InputHash
  }
  ATTENDANCE_WORK_INTERVAL {
    uuid Id PK "N append-only"
    uuid AttendanceDailyRevisionId FK
    int Seq
    string Kind "Work or Break"
    datetime StartUtc
    datetime EndUtc
    uuid InPunchId FK
    uuid OutPunchId FK
  }
  ATTENDANCE_ADJUSTMENT {
    uuid Id PK "E+ logical AttendanceCorrectionRequests"
    uuid DailyAttendanceId FK
    int BaseRevisionNo "N col"
    string Reason
    string ApprovalStatus
    uuid RequestedBy
    uuid ApprovedBy "must differ"
    uuid AppliedRevisionId FK "N col"
  }
  ATTENDANCE_PROCESS_BATCH {
    uuid Id PK "E"
  }
  ATTENDANCE_RECORD_HISTORY {
    bigint Id PK "E"
    uuid DailyAttendanceId
  }
```

## 3. Payroll (PayrollServiceDB)

```mermaid
erDiagram
  PAYROLL_RUN ||--o{ EMPLOYEE_PAYROLL : "line headers"
  PAYROLL_RUN |o--o| PAYROLL_RUN : supersedes
  PAYROLL_RUN ||--o| PAYROLL_RUN_SNAPSHOT : "finalised as"
  EMPLOYEE_PAYROLL ||--o{ PAYROLL_EARNING : earnings
  EMPLOYEE_PAYROLL ||--o{ PAYROLL_DEDUCTION : deductions
  EMPLOYEE_PAYROLL }o--|| EMPLOYEE_SALARY : "salary version used"
  EMPLOYEE_PAYROLL ||--o{ PAYROLL_ADJUSTMENT_LEDGER : "corrected by"
  PAYROLL_RUN |o--o{ PAYROLL_ADJUSTMENT_LEDGER : "applied in"
  PAYROLL_ADJUSTMENT_LEDGER |o--o| PAYROLL_ADJUSTMENT_LEDGER : reverses
  EMPLOYEE_PAYROLL ||--o{ PAYROLL_RECORD_HISTORY : "legacy EF history"
  EMPLOYEE_PAYROLL ||--o{ SALARY_PAYMENT : "paid by"

  PAYROLL_RUN {
    uuid Id PK "E+"
    uuid CompanyId
    int YearNo
    int MonthNo
    int RunNo "unique per month"
    string RunStatus "state machine"
    string RunKind "N col"
    uuid SupersedesRunId FK "N col"
    bool IsCurrent "N col"
    string AppliedPolicyCode
    int AppliedPolicyVersion
    string CalculationVersion "N col"
    uuid FinalizedBy "N col"
  }
  EMPLOYEE_PAYROLL {
    uuid Id PK "E+ logical PayrollLineItems header"
    uuid PayrollRunId FK
    uuid EmployeeId
    bool IsCurrent "N col, filtered unique"
    string AttendanceBasis "N col"
    uuid SalaryVersionId FK "N col"
    uuid AssignmentVersionId "N col"
    string AttendanceRevisionSetHash "N col"
    decimal NetSalary
  }
  PAYROLL_EARNING {
    uuid Id PK "E"
    uuid EmployeePayrollId FK
    string EarningCode
    decimal Amount
  }
  PAYROLL_DEDUCTION {
    uuid Id PK "E"
    uuid EmployeePayrollId FK
    decimal Amount
  }
  EMPLOYEE_SALARY {
    uuid Id PK "see diagram 1"
  }
  PAYROLL_ADJUSTMENT_LEDGER {
    uuid Id PK "N"
    uuid EmployeeId
    uuid OriginalEmployeePayrollId FK
    uuid AppliedInRunId FK
    uuid ReversesEntryId FK
    string Kind
    decimal Amount
    string Reason
    uuid RequestedBy
    uuid ApprovedBy "must differ"
  }
  PAYROLL_RUN_SNAPSHOT {
    uuid Id PK "N logical PayrollSnapshots"
    uuid PayrollRunId FK "unique"
    string InputHash
    string OutputHash
    string VersionEnvelopeJson
  }
  PAYROLL_RECORD_HISTORY {
    bigint Id PK "E"
  }
  SALARY_PAYMENT {
    uuid Id PK "E"
  }
```

## 4. Compliance (ComplianceServiceDB)

```mermaid
erDiagram
  RULE_SET ||--|{ RULE_SET_VERSION : versions
  RULE_SET_VERSION ||--o{ RULE_DEFINITION : rules
  COMPANY_RULE_SET }o--|| RULE_SET : "enabled for company"
  COMPLIANCE_ACCESS_SCOPE }o--|| APP_USER : "granted to"
  COMPLIANCE_ASSESSMENT }o--o{ RULE_SET_VERSION : "evaluated with"
  COMPLIANCE_ASSESSMENT |o--o| COMPLIANCE_ASSESSMENT : supersedes
  COMPLIANCE_ASSESSMENT ||--o{ COMPLIANCE_FINDING : produces
  COMPLIANCE_ASSESSMENT ||--o| COMPLIANCE_REPORT_SNAPSHOT : "finalised as"
  COMPLIANCE_FINDING }o--|| RULE_SET_VERSION : "violates rule in"
  COMPLIANCE_FINDING ||--o{ COMPLIANCE_FINDING_EVENT : "status history"
  COMPLIANCE_FINDING ||--o{ COMPLIANCE_EVIDENCE : evidence
  CORRECTIVE_ACTION_PLAN }o--o{ COMPLIANCE_FINDING : addresses
  CORRECTIVE_ACTION_PLAN ||--o{ COMPLIANCE_EVIDENCE : evidence
  COMPLIANCE_REPORT_SNAPSHOT |o--o| COMPLIANCE_REPORT_SNAPSHOT : supersedes

  RULE_SET {
    uuid Id PK "E Category=Legal only"
    string Code "unique"
  }
  RULE_SET_VERSION {
    uuid Id PK "E immutable after publish"
    uuid RuleSetId FK
    int VersionNo
    string Status
    string ContentHash
    date EffectiveFrom
  }
  RULE_DEFINITION {
    uuid Id PK "E"
    uuid RuleSetVersionId FK
    string Code
    string Kind
  }
  COMPANY_RULE_SET {
    uuid CompanyId PK "E"
    uuid RuleSetId PK
  }
  APP_USER {
    uuid Id PK "AuthServiceDB"
    string UserType "N col"
  }
  COMPLIANCE_ACCESS_SCOPE {
    uuid Id PK "N"
    uuid UserId
    uuid CompanyId
    string FactoryIdsJson "non-empty unless AllFactories"
    bool AllFactories
    date ValidToDate
  }
  COMPLIANCE_ASSESSMENT {
    uuid Id PK "N"
    uuid CompanyId
    date PeriodFrom
    date PeriodTo
    int RevisionNo
    string Status
    string EngineVersion
    string FactInputHash
  }
  COMPLIANCE_FINDING {
    uuid Id PK "N"
    uuid AssessmentId FK
    uuid RuleSetVersionId FK
    string RuleCode
    string Severity
    string FactRefJson
    string Status
  }
  COMPLIANCE_FINDING_EVENT {
    bigint Id PK "N"
    uuid FindingId FK
  }
  COMPLIANCE_EVIDENCE {
    uuid Id PK "N"
    uuid FindingId FK
    uuid CapId FK
    string Sha256
  }
  CORRECTIVE_ACTION_PLAN {
    uuid Id PK "N"
    string Status
    uuid VerifiedBy
  }
  COMPLIANCE_REPORT_SNAPSHOT {
    uuid Id PK "N append-only"
    int RevisionNo
    string InputHash
    string OutputHash
  }
```

## 5. Buyer (BuyerServiceDB)

```mermaid
erDiagram
  BUYER_ORGANIZATION ||--o{ BUYER_COMPANY_RELATIONSHIP : supplies
  BUYER_ORGANIZATION ||--o{ BUYER_AUDITOR_USER : employs
  BUYER_AUDITOR_USER ||--o{ BUYER_ACCESS_SCOPE : "granted"
  BUYER_ORGANIZATION ||--o{ BUYER_RULE_SET : owns
  BUYER_RULE_SET ||--|{ BUYER_RULE_VERSION : versions
  BUYER_RULE_VERSION ||--o{ BUYER_RULE_DEFINITION : rules
  BUYER_ORGANIZATION ||--o{ BUYER_REPORT_TEMPLATE : owns
  BUYER_REPORT_TEMPLATE ||--|{ BUYER_FIELD_MAPPING : maps
  BUYER_REPORT_TEMPLATE ||--o{ BUYER_REPORT_SNAPSHOT : renders
  BUYER_REPORT_SNAPSHOT }o--o{ BUYER_RULE_VERSION : "evaluated with"
  BUYER_REPORT_SNAPSHOT |o--o| BUYER_REPORT_SNAPSHOT : supersedes
  BUYER_REPORT_SNAPSHOT ||--o{ BUYER_REPORT_ACCESS_LOG : "accessed"
  BUYER_AUDITOR_USER ||--o{ BUYER_REPORT_ACCESS_LOG : "performed"
  BUYER_AUDITOR_USER ||--o{ BUYER_SNAPSHOT_REQUEST : requests

  BUYER_ORGANIZATION {
    uuid Id PK "N"
    string Code "unique"
    string Programme
    string Status
  }
  BUYER_COMPANY_RELATIONSHIP {
    uuid BuyerId PK "N"
    uuid CompanyId PK
    date ValidFrom
    date ValidTo
  }
  BUYER_AUDITOR_USER {
    uuid Id PK "N"
    uuid UserId "unique, AuthServiceDB"
    uuid BuyerId FK
    date AccountExpiresOn
  }
  BUYER_ACCESS_SCOPE {
    uuid Id PK "N replaces AuditorScopes"
    uuid BuyerAuditorUserId FK
    uuid CompanyId
    string FactoryIdsJson "required non-empty"
    string ReportTypesJson "required non-empty"
    string BuyerRuleSetIdsJson "required non-empty"
    bool CanExport
    date ValidFromDate
    date ValidToDate
    datetime RevokedAtUtc
  }
  BUYER_RULE_SET {
    uuid Id PK "N"
    uuid BuyerId FK
    string Code
  }
  BUYER_RULE_VERSION {
    uuid Id PK "N immutable after publish"
    uuid BuyerRuleSetId FK
    int VersionNo
    string ContentHash
  }
  BUYER_RULE_DEFINITION {
    uuid Id PK "N"
    uuid BuyerRuleVersionId FK
    string Kind
  }
  BUYER_REPORT_TEMPLATE {
    uuid Id PK "N one row per template version"
    uuid BuyerId FK
    string Code
    int VersionNo
    string ReportType
    string Status
  }
  BUYER_FIELD_MAPPING {
    uuid Id PK "N"
    uuid TemplateVersionId FK
    string SourceField "catalogue only"
    string Transform "presentational only"
  }
  BUYER_REPORT_SNAPSHOT {
    uuid Id PK "N append-only"
    uuid BuyerId
    uuid TemplateVersionId FK
    int RevisionNo
    string InputHash
    string OutputHash
  }
  BUYER_REPORT_ACCESS_LOG {
    bigint Id PK "N append-only"
    uuid SnapshotId FK
    string Action
  }
  BUYER_SNAPSHOT_REQUEST {
    uuid Id PK "N"
  }
```

## 6. Audit and version registries (AuditDB: schemas `audit`, `ver`)

```mermaid
erDiagram
  AUDIT_EVENT }o--|| AUDIT_CHAIN : "belongs to"
  AUDIT_CHAIN ||--o{ INTEGRITY_VERIFICATION_LOG : "verified by"
  REPORT_SNAPSHOT_REGISTRY }o--o{ POLICY_VERSION_REGISTRY : "uses policy"
  REPORT_SNAPSHOT_REGISTRY }o--o{ CALCULATION_VERSION_REGISTRY : "uses engine"
  REPORT_SNAPSHOT_REGISTRY }o--o{ SCHEMA_VERSION_REGISTRY : "uses schema"
  REPORT_SNAPSHOT_REGISTRY }o--o{ BUSINESS_DATA_REVISION_REGISTRY : "uses checkpoint"

  AUDIT_CHAIN {
    string ChainId PK "N e.g. hr, attendance, payroll, compliance, buyer, compliance-legacy"
    string HeadHash
    bigint HeadId
  }
  AUDIT_EVENT {
    bigint Id PK "N generalised from compliance.AuditEvents"
    string ChainId FK
    datetime OccurredAt
    string Module
    string Action
    string ResourceType
    string ResourceId
    uuid CompanyId
    uuid FactoryId
    string OldValueJson
    string NewValueJson
    string Reason
    string CorrelationId
    string PreviousHash
    string Hash
  }
  INTEGRITY_VERIFICATION_LOG {
    bigint Id PK "N"
    string CheckName
    string Result
    string AnchorRef
  }
  SCHEMA_VERSION_REGISTRY {
    bigint Id PK "N"
    string DatabaseName
    string MigrationId
    string ScriptSha256
  }
  POLICY_VERSION_REGISTRY {
    uuid Id PK "N"
    string PolicyType
    uuid PolicyId
    int VersionNo
    string ContentHash
  }
  CALCULATION_VERSION_REGISTRY {
    uuid Id PK "N"
    string Engine
    string Version
    string GitSha
  }
  BUSINESS_DATA_REVISION_REGISTRY {
    bigint Id PK "N checkpoints"
    string TableName
    bigint HighWaterId
    string RollingHash
  }
  REPORT_SNAPSHOT_REGISTRY {
    uuid SnapshotId PK "N cross-domain index"
    string Domain
    int RevisionNo
    string InputHash
    string OutputHash
  }
```

## 7. Cross-diagram consistency notes

| Concept | Single home | Not duplicated as |
|---|---|---|
| Salary versions | `Payroll.EmployeeSalaries` | HR `EmployeeSalaryInfos` (frozen, read-only legacy) |
| Job / factory / department assignment versions | `HR.EmployeeJobInfos` (+FactoryId, LineId) | a separate factory-assignment table |
| Correction requests | `Attendance.AttendanceAdjustments` | a new `AttendanceCorrectionRequests` table |
| Raw punches | `PunchData.PunchRecords` | `AttendancePunches` (cache only) |
| Audit events | `AuditDB.audit.AuditEvents` | per-module audit tables (`PayrollAuditLogs` **E** stays readable and new writes go to AuditEvents) |
| Report access logs | per domain: `ReportAccessLogs` (ComplianceServiceDB), `BuyerReportAccessLogs` (BuyerServiceDB), each mirrored to `AuditEvents` | a central access-log table |
| Factory access for internal users | `UserFactoryAccess (UserId, CompanyId, FactoryId, ValidFrom, ValidTo)` in AuthServiceDB, next to the existing `UserCompanyAccess` | per-module factory grants |
| Rule model | Compliance: `RuleSets`… (Legal). Buyer: `BuyerRuleSets`… | — (two domains, same pattern by design) |
