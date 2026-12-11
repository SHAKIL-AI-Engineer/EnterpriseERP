# Buyer / Auditor Mode and Compliance Engine: Design

Status: implemented incrementally (see §8). Audience: developers, HR, compliance administrators.

## 1. What this module is, and what it is not

Buyer / Auditor Mode gives buyer auditors read-only access to the factory's **real** attendance, job card,
overtime, payroll and leave records. Next to those records it shows compliance warnings from a configurable
rules engine.

It is **not** a second set of books. Auditor reports read the same tables as the internal reports through
the same queries. No code path reduces, caps, hides or rewrites hours, overtime or pay for an auditor. The
only difference between an internal and an auditor report is who may see it, the layout, and the warnings.

Automated tests in `ComplianceService.Tests` guard these properties:

- Auditor totals equal internal totals, and overtime is never capped.
- Published rule versions cannot be edited.
- Audit log rows cannot be updated or deleted.
- A finding is never marked Confirmed when its data is incomplete.

## 2. Legal and buyer requirements: research and verification status

Thresholds are **data, not code**. Each one is seeded as a rule in a **Draft** rule-set version. Its
verification status is `Unverified`, and it carries the citation and the source it came from. The engine
evaluates only **Published** versions. A compliance administrator must check each rule against the
official gazette or the buyer's current code, mark it Verified, and then publish the version. Until that
is done, the pre-audit dashboard reports "no published rule set" instead of guessing.

What I found while preparing the seed data (December 2026):

| Topic | Value seeded (Draft) | Source and confidence | Open questions for the compliance admin |
|---|---|---|---|
| Daily hours | ≤ 10 h total (8 normal + OT) | BLA 2006 s.100 and s.108; consistent across secondary sources | The government has repeatedly granted export RMG factories **2 extra OT hours** (up to 12 h/day) for 6-month periods (2020, 2022 reports). Whether an exemption is in force now is **unverified**. Add it as an effective-dated rule only with the gazette reference. |
| Weekly hours | ≤ 60 h total | BLA s.102 | — |
| Annual average | ≤ 56 h/week averaged over a year | BLA s.102 | Needs ≥ 52 weeks of data, otherwise reported as insufficient data |
| Weekly holiday | One full day per week (factories) | BLA s.103 | Substituted holidays (s.104) are not modelled. Days worked in a row are measured instead. |
| OT pay | 2× the ordinary rate of basic + dearness + ad-hoc pay | BLA s.108 | The **÷ 208** hourly divisor is industry practice, not statute. It is a parameter. |
| Wage payment | Before the end of the 7th working day after the wage period | BLA s.123(1) | Final settlement is due within 30 working days (s.123(2)); not evaluated yet |
| Minimum wage (RMG) | Gross ≥ ৳12,500, effective 1 Dec 2023 | Wage board gazette, Nov 2023 | Sources disagree on the entry grade's **basic** (৳6,700 or ৳6,900) and on grade numbering. Only the gross is seeded; basic per grade is left for the admin. |
| Maternity leave | 120 days for leave starting on or after 17 Nov 2025; 112 days before | Labour (Amendment) Ordinance No. 65 of 2025 (gazetted 17 Nov 2025), replaced by Act No. 43 of 2026 | The wage basis for maternity pay changed too; the payroll formula is not verified |
| Night work, women | Work between 22:00 and 06:00 needs written consent | BLA s.109 | Consent is not stored in the ERP, so findings are always **Indicative** |
| Minimum age | Under 14: prohibited. 14–17: adolescent with conditions. | BLA s.34 and following | Fitness certificates are not stored, so adolescent findings are Indicative |
| amfori BSCI | Regular ≤ 48 h/week, OT ≤ 12 h/week, one rest day in 7 | Older BSCI code text (2009) and auditor FAQs | The current amfori Code (2021+) wording was **not retrieved**. Verify before publishing. |
| WRAP | Principle 6 (hours of work): legal limits and one day off in seven. Principle 7: OT paid at legal premium | WRAP 12 Principles | Exact current wording not retrieved |
| SLCP | **No thresholds**: SLCP collects verified data and does not pass or fail | SLCP CAF documentation | Seeded only with data-readiness checks (missing punches, corrections without reasons, payroll coverage) |
| Accord / RSC | **No HR-data rules**: RSC covers building, fire and electrical safety, and OSH | RSC manuals | The rule set exists, with no rules and a scope note. It cannot be assessed from HR data. |

Sources consulted:

- BLA 2006 text: FAOLEX.
- Overtime exemptions: Dhaka Tribune, Financial Express.
- Minimum wage: bdnews24 and Financial Express gazette reports.
- 2025/2026 amendments: TBS, Mondaq, BD Law Digest.
- amfori BSCI: QIMA, TÜV.
- WRAP and SLCP: their own sites.
- Accord: RSC fire safety manual.

These are secondary sources. Primary gazette text must be checked before publishing.

## 3. Module architecture

```
web (Next.js)
  /compliance/auditor/*      Buyer Auditor views (job card, attendance, OT, payroll, leave, findings, export)
  /compliance/pre-audit      internal dashboard (HR / Admin / Compliance)
  /compliance/rules          rule sets, versions, verify and publish
  /compliance/auditors       grant / revoke auditor scopes
  /compliance/audit-log      immutable log viewer
        │  axios + JWT + X-Company-Id
        ▼
Platform.Host (single process)
  BuyerAuditorGuardMiddleware   role "Buyer Auditor" → allow-list of GET routes only; anything else 403 + audit
  ComplianceService.Api         ComplianceController (auditor, pre-audit, rules, scopes, audit log)
  ComplianceService.Application rules engine, evaluators, report composers, ports
  ComplianceService.Infrastructure ComplianceDbContext (schema "compliance"), audit writer, seed
  Integration/ComplianceDataSource   adapter: reads Attendance, Payroll, HR, Leave DbContexts (AsNoTracking)
        │
        ├── AttendanceDb : DailyAttendances, ExtraOtEntries, AttendanceRecordHistory (new)
        ├── PayrollDb    : EmployeePayrolls, PayrollRuns, SalaryPayments, PayrollRecordHistory (new)
        ├── HrDb         : Employees, JobInfos (WorkLocation = factory/unit), SalaryInfos
        ├── LeaveDb      : LeaveApplications + LeaveTypes
        └── ComplianceDb : rule sets/versions/rules, auditor scopes, audit events
```

**Reuse, no duplication.**

- **Data:** the Compliance module stores no copy of attendance, payroll or HR data. It reads it through one
  port, `IComplianceDataSource`, which the host implements with the existing DbContexts. Their tenant query
  filters still apply.
- **Exports:** go through the existing `IReportExportClient`, the Go ImportExport service.
- **Permissions:** use the existing Auth permission catalog, roles and `Permission:` policies.
- **Error envelope:** the existing `ApiResponse<T>`, with errors mapped from `BusinessRuleException`.

**Factory.** The ERP has no factory entity. A company is the legal unit, and the only per-employee site
attribute is `EmployeeJobInfo.WorkLocation`. Factory-level scope therefore means **company plus an optional
list of work-location values**. An auditor scope with no work locations covers the whole company.

### Rules engine

- A **rule set** is a standard: `BD_LABOUR` (Legal) or `AMFORI_BSCI`, `WRAP`, `SLCP`, `RSC` (Buyer). Its
  `Category` makes legal versus buyer requirements explicit on every finding.
- A **rule set version** is Draft, Published or Retired, with `EffectiveFrom` and `EffectiveTo`.
  - Published versions are immutable. Editing means cloning to a new Draft.
  - Publishing a version retires the previously published one on the day before the new version's
    effective date.
  - Each version stores a SHA-256 hash of its rules.
- A **rule** has:
  - `Kind`, the evaluator name, and `ParametersJson`, validated by that evaluator when saved.
  - `Severity`: Critical, High, Medium or Low.
  - `Citation`, `SourceUrl` and verification status (who verified it, and when).
  - Optional effective dates of its own, for changes inside a version such as maternity 112 → 120 days.
- **Evaluators** are pure functions over facts: `DailyHoursMax`, `WeeklyHoursMax`, `WeeklyRegularHoursMax`,
  `WeeklyOvertimeMax`, `AnnualAverageWeeklyHoursMax`, `MaxConsecutiveWorkDays`, `OvertimeRateMin`,
  `WagePaymentDeadline`, `MinimumWage`, `MaternityLeaveMinDays`, `NightWorkWomen`, `MinimumAge`,
  `MissingPunch`, `UnexplainedCorrection` and `PayrollCoverage`.
- A **finding** contains:
  - The rule, standard, category and severity.
  - **Confidence**:
    - `Confirmed`: the data is complete and breaches the threshold.
    - `Indicative`: a possible breach, where the evidence is partial or depends on records the ERP does not
      hold (such as consent).
    - `InsufficientData`: the rule cannot be evaluated.
  - Employee, dates, the observed value, the threshold, the evidence, and the rule version id.
- **Hours.**
  - Worked time per day is computed from punches: out − in − break. The existing `WorkingMinutes` and
    `OvertimeMinutes` fields mean different things on rest days and when OT is disabled, so they are not
    used.
  - A day without both punches is not evaluated, but counts as a data gap.
  - Manual extra-OT entries are added on top. A breach caused only by manual entries is `Indicative`.
  - A weekly total over incomplete days is a lower bound. If the lower bound already breaches, the finding is
    Confirmed. Otherwise the week is listed as a data gap.

### Corrections and original records

- `AttendanceRecordHistory` (AttendanceDb) gets one row per change to a `DailyAttendance`. It is written by
  the DbContext's `SaveChanges`, so every path is covered: manual entry, bulk adjust, update command and
  reprocessing. Each row stores the before and after snapshots of in/out, status, minutes, remarks and the
  manual flags, plus who changed it, when, and the source.
- `PayrollRecordHistory` (PayrollDb) does the same for `EmployeePayroll`. Reprocessing deletes and re-adds
  rows, so the deleted rows' snapshots are kept.
- The original value of a record is its earliest "before" snapshot. Auditor views show a "corrected" marker
  and the full history. Corrections are disclosed, never hidden.

### Immutable audit log

`compliance.AuditEvents` is append-only:

1. The DbContext throws if a tracked `AuditEvent` is modified or deleted.
2. A database trigger (`INSTEAD OF UPDATE, DELETE`) raises an error.
3. Each row stores `Hash = SHA256(PreviousHash + canonical row)`, so tampering at the database level can be
   detected. `GET audit-log/verify` re-checks the chain.

The log records report views, exports, access attempts that were denied, scope grants and revocations, and
rule changes and publications.

## 4. Database changes

**New database `ComplianceDb`** (falls back to `AdministratorDb`, then `AuthDb`). Schema `compliance`, with
migrations history in `compliance.__EFMigrationsHistory`.

| Table | Key columns |
|---|---|
| `RuleSets` | `Id`, `Code` (unique), `Name`, `Category` (Legal/Buyer), `Description`, `ScopeNote`, `SourceUrl` |
| `RuleSetVersions` | `Id`, `RuleSetId`, `VersionNo` (unique per set), `Status`, `EffectiveFrom`, `EffectiveTo`, `Notes`, `ContentHash`, `CreatedBy/At`, `PublishedBy/At`, `RetiredAt` |
| `RuleDefinitions` | `Id`, `RuleSetVersionId`, `Code` (unique per version), `Name`, `Kind`, `ParametersJson`, `Severity`, `Citation`, `SourceUrl`, `EffectiveFrom?`, `EffectiveTo?`, `IsEnabled`, `VerificationStatus`, `VerifiedBy/At`, `VerificationNote` |
| `CompanyRuleSets` | `CompanyId` + `RuleSetId` (PK), `IsEnabled`: which standards apply to a company |
| `AuditorScopes` | `Id`, `UserId`, `UserName`, `CompanyId`, `WorkLocationsJson`, `RuleSetCodesJson`, `ValidFrom`, `ValidTo`, `Reason`, `GrantedBy/At`, `RevokedBy/At`, `RevokeReason` |
| `AuditEvents` | `Id` (bigint identity), `OccurredAt`, `ActorUserId`, `ActorName`, `ActorRoles`, `Action`, `ResourceType`, `ResourceId`, `CompanyId`, `WorkLocation`, `PeriodFrom`, `PeriodTo`, `Outcome`, `IpAddress`, `UserAgent`, `TraceId`, `DetailsJson`, `PreviousHash`, `Hash` |

**AttendanceDb:** `AttendanceRecordHistory`, with columns `Id`, `CompanyId`, `DailyAttendanceId`,
`EmployeeId`, `AttendanceDate`, `ChangeType` (Created/Updated/Deleted), `BeforeJson`, `AfterJson`,
`ChangedFields`, `ChangedBy`, `ChangedAt`, `Source`.

**PayrollDb:** `PayrollRecordHistory`, with the same columns keyed by `EmployeePayrollId`, `YearNo` and
`MonthNo`.

**AuthDb:** no schema change. The seeder adds the permissions and roles below.

## 5. Permission matrix

| Permission | Buyer Auditor | Compliance Officer | Compliance Admin | HR | Admin | SuperAdmin |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `compliance.auditor.read`: auditor reports in own scope | ✔ | ✔ | ✔ | | ✔ | ✔ |
| `compliance.auditor.export`: PDF/Excel export | ✔ | ✔ | ✔ | | ✔ | ✔ |
| `compliance.corrections.read`: correction history | ✔ (in scope) | ✔ | ✔ | ✔ | ✔ | ✔ |
| `compliance.preaudit.read`: pre-audit dashboard | | ✔ | ✔ | ✔ | ✔ | ✔ |
| `compliance.rules.read` | | ✔ | ✔ | ✔ | ✔ | ✔ |
| `compliance.rules.manage`: drafts, verify | | ✔ | ✔ | | ✔ | ✔ |
| `compliance.rules.publish` | | | ✔ | | ✔ | ✔ |
| `compliance.auditors.manage`: grant/revoke scopes | | | ✔ | | ✔ | ✔ |
| `compliance.auditlog.read` | | | ✔ | | ✔ | ✔ |

**Additional enforcement for Buyer Auditors**, which applies even if an admin mistakenly grants them more
permissions:

- `BuyerAuditorGuardMiddleware` allows only `GET /api/v1/compliance/auditor/**` and the auth session
  endpoints (login, refresh, logout, me, change own password).
- Every other request returns 403 and is logged as `AccessDenied`.
- Every auditor request also needs an **active scope**: inside the validity window, not revoked, for the
  active company, and for a permitted work location and standard.
- Users with the Buyer Auditor role never see the pre-audit dashboard, even if they hold the HR role too.

## 6. API surface (`/api/v1/compliance`)

| Method and path | Permission | Purpose |
|---|---|---|
| `GET auditor/scopes/mine` | auditor.read | My active scopes |
| `GET auditor/job-card?employeeId&from&to` | auditor.read | Per-day punches, hours, OT (regular and extra, uncapped), status, correction markers, findings |
| `GET auditor/attendance-summary?from&to&workLocation` | auditor.read | Per employee: days present, absent, leave, rest days worked, total hours, total OT |
| `GET auditor/overtime?from&to&workLocation` | auditor.read | Per employee per week: hours and OT, with findings |
| `GET auditor/payroll?year&month&workLocation` | auditor.read | Payroll register from `EmployeePayrolls`, with payment dates |
| `GET auditor/leave?from&to&workLocation` | auditor.read | Approved leave, including maternity |
| `GET auditor/findings?from&to&standard&workLocation` | auditor.read | Compliance warnings |
| `GET auditor/corrections?from&to&employeeId` | corrections.read | Correction history |
| `GET auditor/export?report&format&…` | auditor.export | PDF or Excel with generation time, company, factory, period and rule versions |
| `GET pre-audit/dashboard?from&to&workLocation` | preaudit.read | Totals by severity, standard and rule; data gaps; top employees |
| `GET rules/sets`, `GET rules/versions/{id}` | rules.read | Browse |
| `POST rules/sets/{code}/versions` | rules.manage | Clone the latest version into a new Draft |
| `PUT rules/versions/{id}/rules/{ruleId}` | rules.manage | Edit a Draft rule (rejected on Published versions) |
| `POST rules/versions/{id}/rules`, `DELETE …/rules/{ruleId}` | rules.manage | Add or remove a Draft rule |
| `POST rules/versions/{id}/rules/{ruleId}/verify` | rules.manage | Mark verified, with a note |
| `POST rules/versions/{id}/publish` | rules.publish | Publish (every enabled rule must be Verified) |
| `PUT rules/companies/{companyId}` | rules.manage | Which standards apply to a company |
| `GET/POST auditors/scopes`, `POST auditors/scopes/{id}/revoke` | auditors.manage | Scope administration |
| `GET audit-log`, `GET audit-log/verify` | auditlog.read | Log viewer and hash-chain check |

## 7. Report period and export metadata

Every report response and export carries:

- `generatedAt` (Asia/Dhaka), `generatedBy`, company name and id, work locations, `periodFrom` and
  `periodTo`.
- The rule-set versions used (code, version number, status) and the data-coverage counts.

Exports put these in the ImportExport `Meta` block, which prints them in the PDF header and the Excel
summary sheet.

## 8. Implementation plan

1. **Auth:** add the permissions and the roles Buyer Auditor, Compliance Officer and Compliance Admin. Ensure
   the new permissions on Admin and HR.
2. **Compliance module:** domain, DbContext, migration with the audit trigger, seeded Draft rule sets, audit
   writer with hash chain.
3. **Rules engine:** evaluators and fact model, with unit tests for every evaluator, the confidence rules and
   effective dates.
4. **Correction history:** SaveChanges hooks and migrations in Attendance and Payroll.
5. **Host:** data-source adapter, auditor guard middleware, controller, registration, migrations at startup.
6. **Reports and export:** composers and export meta.
7. **Web:** auditor views, pre-audit dashboard, rule admin, scope admin, audit log; route rules and sidebar.
8. **Build, test, document:** the API reference in `compliance-audit-api.md`.

## 9. Known limits

- No consent, fitness-certificate or substituted-holiday records exist, so the related findings are at most
  Indicative.
- Working days for the wage-payment deadline exclude the company's configured weekly-off days and approved
  holidays from LeaveService. Holidays the ERP does not know about (such as ad-hoc government closures) make
  the result approximate, which the finding states.
- The rule texts must be verified by a person before publishing. The ERP cannot verify law.
