# HR Operations — System Design

Covers the 33 HR / attendance / payroll screens under `web/app/(root)/management/` and the backend that serves them: letters, monthly sheets, late/early, OT, extra OT, roster, absence (left) letters, salary top sheet, early deduction, salary payment, bonus, maternity bill and final settlement.

Related documents:

- [hr-ops-hld.md](hr-ops-hld.md): components, layers, deployment and request flow.
- [hr-ops-api.md](hr-ops-api.md): every endpoint with request and response examples.

## 1. Goals and non-goals

**Goals**

- Every screen reads and writes real data through the platform API (`Platform.Host`, port 5000).
- Each piece of data lives in the service that owns it:
  - attendance facts → **AttendanceService**
  - people → **HRService**
  - money → **PayrollService**
- No new microservice, no new database. New tables are added to existing databases through EF Core migrations, which run at host start.
- Statutory rules (Bangladesh Labour Act 2006, 2023 wage structure) are computed on the server, so the browser cannot change an amount.

**Non-goals**

- Rendering letters on the server. Letters are laid out in the browser (A4, SutonnyMJ / Bijoy) and printed through a hidden iframe. The server only supplies the data.
- Changing the existing salary-processing engine. New features feed it through its existing extension point (`PayrollDeductionEntries`).

## 2. Feature map

| # | Screen (sidebar) | Web route | Backend | Service |
|---|---|---|---|---|
| 1–7 | Appointment, Joining, Fitness, Promotion, Increment, Resignation letters | `hr-letters/*` | `GET /api/v1/hr/letters/profile/{id}`, `POST /api/v1/hr/letters/profiles` | HR |
| 8 | Left Letter Report | `hr-letters/left-letter` | `GET`/`POST /api/v1/attendance/absence-letters` | Attendance |
| 9 | Monthly Attendance Sheet | `attendance/monthly-sheet` | `GET /api/v1/attendance/monthly-sheet` | Attendance |
| 10 | Late Attendance & Early Departure Dashboard | `attendance/late-early-dashboard` | `GET /api/v1/attendance/late-early` | Attendance |
| 11 | Early Departure | `attendance/early-departure` | `GET /api/v1/attendance/late-early`, `POST …/early-departures/approve` | Attendance |
| 12 | OT Sheet | `attendance/ot-sheet` | `GET /api/v1/attendance/ot-sheet` | Attendance |
| 13 | Monthly OT Sheet | `attendance/monthly-ot-sheet` | `GET /api/v1/attendance/monthly-ot-sheet` | Attendance |
| 14 | Extra OT Manual | `attendance/extra-ot-manual` | `GET`/`POST`/`DELETE /api/v1/attendance/extra-ot` | Attendance |
| 15 | Roster | `attendance/roster` | `GET`/`PUT /api/v1/attendance/roster` | Attendance |
| 16 | Employee Transfer Report | `human-resource/transfer-report` | `GET /api/v1/hr/employees/transfers` (existing) | HR |
| 17 | Salary Process with Early Deduction | `payroll/salary-process-early-deduction` | `GET /api/v1/payroll/salary-sheet`, `GET …/early-deduction`, `POST …/early-deduction/apply` | Payroll (+ Attendance) |
| 18 | Salary Top Sheet | `payroll/salary-top-sheet` | `GET /api/v1/payroll/salary-sheet`, `GET …/top-sheet` | Payroll |
| 19 | Salary Payment | `payroll/salary-payment` | `GET`/`POST`/`DELETE /api/v1/payroll/salary-payments` | Payroll |
| 20 | Bonus | `payroll/bonus` | `GET /api/v1/payroll/bonuses/preview` (+ existing `process-festival`) | Payroll |
| 21 | Maternity Bill | `payroll/maternity-bill` | `GET`/`POST /api/v1/payroll/maternity-bills`, `PATCH …/{id}/pay` | Payroll |
| 22 | Final Settlement Report | `payroll/final-settlement-report` | `GET /api/v1/payroll/final-settlement-report` | Payroll |
| 23–33 | Punch Missing Info, OT Deduction, Temporary Shift, Leave Application, Leave Monthly Report, Earn Leave, Salary Sheet Summary, Salary Sheet Advance, Festival Bonus, Salary Increment, Separation, Tiffin/Holiday/Night/Ifter bills | existing routes | already wired to existing endpoints; unchanged | various |

## 3. Context

```mermaid
flowchart LR
    U[HR / Payroll user] -->|HTTPS, JWT, X-Company-Id| W[Next.js web<br/>hrKitApi]
    W -->|/api/v1/*| H[Platform.Host :5000]
    subgraph H[Platform.Host - one process]
        A[AttendanceService module]
        R[HRService module]
        P[PayrollService module]
    end
    A --> ADB[(AttendanceDb)]
    A -. read-only .-> HDB
    R --> HDB[(HrDb)]
    P --> PDB[(PayrollDb)]
    P -->|in-process client| A
    P -->|in-process client| R
```

- Attendance reads HR tables read-only through `HrReadDbContext`: employees, job info, departments, designations, and now `EmployeeSalaryInfos` for OT rates.
- Payroll reaches Attendance (early minutes) and HR (employee snapshots) through interfaces. Inside `Platform.Host` these resolve to in-process adapters that call MediatR or the HR service directly. In a split deployment they resolve to HTTP clients. See [hr-ops-hld.md §4](hr-ops-hld.md#4-cross-service-integration).

## 4. Data model (new tables)

```mermaid
erDiagram
    DailyAttendances ||--o| EarlyDepartureApprovals : "gate pass"
    ExtraOtEntries {
        guid Id PK
        guid CompanyId
        guid HrEmployeeId
        int PunchNumber
        string EmployeeID
        date WorkDate
        int Minutes
        string Reason
        string ApprovedBy
        bool IsDeleted
    }
    RosterAssignments {
        guid Id PK
        guid CompanyId
        guid HrEmployeeId
        date RosterDate
        string ShiftName
        bool IsOffDay
    }
    EarlyDepartureApprovals {
        guid Id PK
        guid CompanyId
        guid DailyAttendanceId FK
        guid HrEmployeeId
        date AttendanceDate
        string Reason
        datetimeoffset ApprovedAt
    }
    AbsenceLetters {
        guid Id PK
        guid CompanyId
        guid HrEmployeeId
        date LastPresentDate
        int Stage
        date IssuedOn
    }
    SalaryPayments {
        guid Id PK
        guid CompanyId
        guid EmployeeId
        int YearNo
        int MonthNo
        decimal Amount
        string Method
        string Reference
        date PaidOn
        bool IsVoided
    }
    MaternityBills {
        guid Id PK
        guid CompanyId
        guid EmployeeId
        date ApplicationDate
        date ExpectedDelivery
        date LeaveFrom
        date LeaveTo
        int BenefitDays
        decimal AvgDailyWage
        decimal FirstInstallment
        decimal SecondInstallment
        date FirstPaidOn
        date SecondPaidOn
        string Status
    }
```

| Table | Database | Migration | Keys and indexes |
|---|---|---|---|
| `ExtraOtEntries` | AttendanceDb | `AttendanceWorkforce` | unique (CompanyId, HrEmployeeId, WorkDate) where not deleted; (CompanyId, WorkDate); soft delete |
| `RosterAssignments` | AttendanceDb | `AttendanceWorkforce` | unique (CompanyId, HrEmployeeId, RosterDate); (CompanyId, RosterDate) |
| `EarlyDepartureApprovals` | AttendanceDb | `AttendanceWorkforce` | unique (CompanyId, DailyAttendanceId); (CompanyId, AttendanceDate) |
| `AbsenceLetters` | AttendanceDb | `AttendanceWorkforce` | unique (CompanyId, HrEmployeeId, LastPresentDate, Stage) |
| `SalaryPayments` | PayrollDb | `PayrollHrOps` | (CompanyId, YearNo, MonthNo); (CompanyId, EmployeeId, YearNo, MonthNo); voided rows hidden by a query filter |
| `MaternityBills` | PayrollDb | `PayrollHrOps` | unique (CompanyId, EmployeeId, ExpectedDelivery) |

All new entities carry `CompanyId`. `TenantDbContext.ApplyCompanyFilters` adds the company query filter, and `SaveChanges` rejects writes for a company outside the caller's scope.

Existing tables reused as-is:

- `DailyAttendances`: status, in/out, late, early and OT minutes.
- `EmployeeTransfers`, `Employees`, `EmployeeJobInfos`, `EmployeeSalaryInfos`, `EmployeeAddresses`.
- `EmployeePayrolls`: the processed salary sheet.
- `EmployeeSalaries`, `PayrollDeductionEntries`, `FinalSettlements`.

## 5. Business rules

| Rule | Where | Detail |
|---|---|---|
| Day codes | `Workforce.DayCode` | P (present, manual present, holiday or weekly-off present, half day), L late, E early out, M missing punch, A absent, LV leave or LWP, W weekly off, H holiday, empty = no record. Present count = P + E + M. |
| OT split | `Workforce.SplitOt` | Machine OT up to **2 h/day** is *regular* (compliance) OT; the rest plus manual extra OT is *extra* OT. OT respects the employee's `IsOtEnabled`. |
| OT rate | `HrSalaryOtRateProvider` | basic ÷ 208 × 2 (§108), from the current HR salary. If HR is not configured, rate and amount are `null`. |
| Extra OT | `CreateExtraOtCommandHandler` | 0 < hours ≤ 12; reason required; one entry per employee per day; refused if the day is payroll-locked. |
| Gate pass | `ApproveEarlyDeparturesCommandHandler` | Only rows with early-out minutes. Idempotent: an already-approved row is skipped. A payroll-locked day is skipped. Approved minutes are not deducted. |
| Early deduction | `HrOps.EarlyDeduction` | chargeable = max(0, deductible minutes − grace). `BasicPerMinute`: basic ÷ 30 ÷ 480; `GrossPerMinute`: gross ÷ 30 ÷ 480; `FixedPerMinute`: ৳ rate; `HalfDayPer4Hours`: ⌊min ÷ 240⌋ × round(basic ÷ 30 ÷ 2). Amounts round to whole taka. The web page uses the same formulas for its live preview. |
| Applying early deduction | `ApplyEarlyDeductionCommand` | Upserts one approved `PayrollDeductionEntries` row (`DeductionType = EarlyDeparture`) per employee and removes it when the amount drops to 0. The existing salary process already adds approved deduction entries to `OtherDeduction`, so **re-processing the month applies it**. Refused when the month's payroll is Approved / Locked / Paid / Disbursed. |
| Stamp | `HrOps.Stamp` | ৳10 revenue stamp on a salary or bonus that pays out (> 0). |
| Salary payment | `SalaryPaymentHandlers` | Method must be Cash / Bank / Mobile Banking. A reference is required for Bank and Mobile Banking. Payable = net salary − stamp. A payment cannot exceed the remaining due. An item without an amount pays the full due. Status is Unpaid / Partial / Paid. A payment is voided, never deleted. |
| Festival bonus preview | `BonusPreviewHandler` | Same as `process-festival`. If `percentage` > 0: base × % (Basic or Gross). Otherwise the service-based rule: ≥ 12 months → ½ base, ≥ 6 months → ¼ base, less → 0. |
| Maternity | `MaternityBillHandlers` | §46: at least 6 months of service before the expected delivery. §47–48: 112 days, 56 before and 56 from delivery, at the average daily wage = (earnings of the 3 months before application, less festival bonus) ÷ days worked. If no processed months exist, gross ÷ 30. Two equal installments; the 2nd only after the 1st. |
| Absence letter | `GetAbsenceLettersQueryHandler` | Looks back 90 days. An employee is listed when their last present day is followed only by absent / weekly-off / holiday days and the absent days ≥ `minAbsentDays` (default 10, §27(3A)). Letters go in order 1 → 2 → 3 (final, deemed resigned). Each stage is issued once per absence episode. |
| Roster | `SaveRosterCommandHandler` | Upsert per (employee, date). The shift `Off` marks a rest day. At most 5000 cells per call. Unplanned days read as General, with Friday off. |

## 6. Key flows

### 6.1 Early deduction to salary

```mermaid
sequenceDiagram
    actor HR
    participant Web as Web (early-deduction page)
    participant Pay as PayrollHrOpsController
    participant Att as Attendance (in-process)
    participant DB as PayrollDb
    HR->>Web: choose month, method, grace
    Web->>Pay: GET /payroll/salary-sheet?year&month
    Pay->>DB: EmployeePayrolls (month)
    Pay->>Att: GetEarlyMinutesQuery(company, year, month)
    Att-->>Pay: early, approved (gate pass), deductible minutes
    Pay-->>Web: rows (netBeforeEarlyDeduction, earlyMinutes)
    Note over Web: live preview uses the same formula as the server
    HR->>Web: Save early deduction
    Web->>Pay: POST /payroll/early-deduction/apply
    Pay->>DB: upsert PayrollDeductionEntries (EarlyDeparture, Approved)
    Pay-->>Web: created / updated / removed / total
    HR->>Web: re-process salary (existing Salary Process screen)
    Note over DB: processing adds approved entries to OtherDeduction
```

`netBeforeEarlyDeduction` adds back a saved early deduction only when the processed row is newer than the deduction entry, which means the salary was processed after the entry was saved. This keeps the preview from subtracting the same deduction twice.

### 6.2 Letters

1. The letter page searches employees: `GET /hr/employees?search` (paged) gives ids.
2. It then fetches profiles: `POST /hr/letters/profiles`, for up to 500 ids, in the order given.
3. Each profile holds the Bangla name, father and mother names (stored Bijoy-encoded, returned unchanged), designation, department, section, grade, join date, addresses and the salary breakup with OT rate.
4. The browser lays out the letter and prints it. No letter content is stored. The *absence* letter stage is recorded with `POST /attendance/absence-letters`, before printing.

### 6.3 Salary payment

1. `GET /payroll/salary-payments?year&month` returns two things: per-employee status (net payable, paid, due) and the payment history.
2. `POST` records one or many payments. Amounts are checked against the due within the same request.
3. `DELETE /{id}` voids a payment. The row stays in the database for audit; a query filter hides it.

## 7. Security and tenancy

- Every controller is `[Authorize]` (JWT).
- Payroll endpoints add policies:
  - `SALARY_SHEET_VIEW` for reads.
  - `PAYROLL_PROCESS` for writes.
- HR letter endpoints require `Permission:hr.employees.read`.
- Company scope has two layers:
  - Attendance and HR controllers resolve `companyId` with `TenantCompanyResolver.ResolveCompanyId(tenant, requested)`. A requested company outside the user's allowed set, or an empty value, is replaced by the active company (`X-Company-Id`). Without one, the call fails with 403.
  - Every DbContext is a `TenantDbContext`, whose company query filter and write validation stop cross-company reads and writes even if a handler forgets a `CompanyId` predicate.
- No new PII is collected. Letter profiles expose data the HR employee endpoint already returns, behind the same permission.

## 8. Errors

- Validation and business-rule failures raise `BusinessRuleException(code, message)`, defined in `Erp.BuildingBlocks.SharedKernel`.
- `PlatformExceptionHandlingMiddleware` maps it to **400** with `errors: [{ code, message }]`.
- Codes are stable strings such as `INVALID_MONTH`, `DUPLICATE`, `PAYROLL_LOCKED`, `OVERPAYMENT`, `NOT_ELIGIBLE` and `PREVIOUS_STAGE_MISSING`. The full list is in [hr-ops-api.md §1.3](hr-ops-api.md#13-error-codes).
- Unique-index violations from concurrent writes surface as **409** through the existing `DbUpdateException` handler.

## 9. Performance and limits

| Concern | Handling |
|---|---|
| Month-sized reads | Attendance queries hit `(CompanyId, AttendanceDate)`-indexed rows once and group in memory. Employee filters are resolved to id sets first, as the existing reports do. |
| Batch sizes | Letter profiles: 500 per call; roster: 5000 cells; salary payments: 2000 items. |
| Employee lookups in Payroll | One call for active employees, plus single lookups only for ids missing from it (resigned or left). |
| Absence scan | 90-day window per call. |

## 10. Frontend integration

- `web/lib/services/hr-kit.ts` keeps the kit types and the sample data.
- `hrKitApi` is the live client in `hr-kit-live.ts`. Set `NEXT_PUBLIC_HR_KIT_SAMPLE=1` to switch back to sample data for demos. The "Sample data" badge appears only in that mode.
- Mappers convert server DTOs to the kit types, so pages did not change shape.
- Writes are explicit functions: `createExtraOt`, `deleteExtraOt`, `saveRoster`, `approveEarlyDepartures`, `issueLeftLetter`, `createMaternityBill`, `payMaternityInstallment`, `recordSalaryPayment`, `applyEarlyDeduction`. Each page shows the server's error message in a toast.
- Calls without an explicit company use the active company (`erp.activeCompanyId`).

## 11. Known gaps

| Gap | Effect | Suggested fix |
|---|---|---|
| HR transfers store only department from/to | Transfer report shows no section, line or transfer type | Add `FromSectionId/ToSectionId/FromLine/ToLine/TransferType` to `EmployeeTransfer` |
| `FinalSettlements` has no separation type, notice pay, earn-leave days or OT | Report shows these as "Resignation" / 0 | Extend the entity and `GenerateFinalSettlementCommand` |
| `process-festival` with `percentage` > 0 ignores length of service | Preview mirrors it, so an employee with < 6 months still gets a bonus | Apply the service rule before the percentage in both handlers |
| Payroll filters by department *name*; the kit filter sends department *id* | Payroll screens ignore the department filter | Add department ids to `EmployeeSnapshot` |
| Roster is planning data only | Attendance processing still evaluates shifts from ShiftService | Let `ShiftInProcessClient` prefer a roster assignment |
| No Bangla designation in HR | Letters use a built-in English→Bangla map, which is blank for unknown titles | Add `NameBn` to `Designation` |
| No automated tests for the new handlers | Rules are verified by build and review only | Add handler tests next to `AttendanceService.Tests` |
