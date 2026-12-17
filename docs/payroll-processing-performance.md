# Salary processing performance

## Baseline (measured)

Request log (`AuthServiceDB.administrator.Events`), 16 Dec 2026, about 1,000 employees per month:

| Run | Duration |
|---|---|
| reprocess | 177.4 s |
| reprocess | 189.1 s |
| reprocess | 178.1 s |

About **180 ms per employee**. Data size: 5.2 million daily attendance rows, about 11,500 salary records.

## Why it was slow

`ProcessPayrollHandler` handled one employee at a time and fetched that employee's data on its own:

| Per employee | Kind | Cost |
|---|---|---|
| Payroll already exists? | SQL | 1 query |
| Salary in force | SQL | 1 query |
| Monthly attendance summary | HTTP to the Attendance API | 1 request through the full auth pipeline |
| … inside it: the whole company's employee list from HR | SQL | **one full load per employee, so O(N²) rows** |
| … and the employee's attendance month | SQL | 1 query |
| Advance installment | SQL | 1 query (+1 to mark it deducted) |
| Deduction entries | SQL | 1 query |
| Leave encashment | HTTP | 1 request |
| Tiffin and night bills | SQL | 2 queries |

So there were about 10 round trips per employee, or roughly 10,000 for 1,000 employees. On top of that:

- Every query re-scanned EF's change tracker. That tracker grows by about 10 entities per processed employee, which makes the run quadratic again.
- Reprocessing ran 3 queries per old payslip to delete it.
- The attendance table had no `(CompanyId, AttendanceDate)` index, so a month for one company meant a scan of the company's whole history.

## Design: load once, compute in memory, write once

```
1. Policy, allowance scale, run number                       (unchanged, O(1))
2. Roster: employees employed in the period                  1 call
3. Bulk prefetch, each one query, each turned into a hash map keyed by EmployeeId:
     salaries in force       Dictionary<EmployeeId, EmployeeSalary>   latest EffectiveFrom wins
     attendance summaries    Dictionary<EmployeeId, AttendanceSummary> 1 bulk call to Attendance
     advance installments    ILookup<EmployeeId, Installment>
     deduction entries       ILookup<EmployeeId, Entry>
     tiffin / night bills    Dictionary<(EmployeeId, Type), decimal>
     leave encashment        Dictionary<EmployeeId, decimal>           1 bulk call
     existing payslips       HashSet<EmployeeId>
4. Loop over the roster: O(1) lookups and pure calculation, with no I/O
5. One SaveChanges: EF batches the inserts
```

- **Complexity:** O(N) work and O(1) round trips, down from O(N) round trips plus O(N²) row reads.
- **Attendance bulk endpoint** `POST /api/v1/attendance/monthly-summary/approved/bulk`:
  - Reads the company's month once, using only the columns the summary needs. This is served by the new `(CompanyId, AttendanceDate)` index.
  - Groups the rows by employee in one pass and loads the HR directory once.
  - Applies each employee's own employment window (join or separation inside the month), exactly as the single-employee endpoint does. Both endpoints share the same summary code.
- **Reprocess:** the month's old payslips, earnings, deductions and linked installments are each loaded in one set-based query.
  - This also fixes a defect. Installments were reset to *Pending* only in memory, but then re-read from the database, where they were still *Deducted*. A reprocess therefore dropped advance deductions. The prefetched set now includes them.
- **Fallbacks stay per employee,** because they are rare: the HR salary lookup runs only for employees with no payroll salary (1–8 per run in the log).
- **Same results:** the calculation code (`PayrollCalculationService`, `SalaryStructureCalculator`, proration) is unchanged. Only the way data reaches it changed.

## Not changed

- The salary rules, rounding and policy resolution.
- The single-employee attendance and leave endpoints, which other callers still use.
- Leave encashment: payroll calls `/api/v1/leaves/encashment/approved`, which the Leave service does not provide, so the amount has always been 0. The bulk call keeps that behaviour (one failed request instead of one per employee). Connecting it properly is a separate business change.
