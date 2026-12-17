# HR services audit: Attendance, Shift, Payroll, Bills, and UI theme

Date: 17 Dec 2026. Scope: `backend/Services/AttendanceService`, `ShiftService`, `PayrollService` (bills live in
AttendanceService as daily bill sheets and in PayrollService as allowance bills), the Platform.Host security
filters they run behind, and the web app's theme, dark/light mode and sidebar.

This is a code review. Nothing here was changed. Findings were read from the code; none were reproduced against a
running server. Shift processing (`ShiftPunchWindow`, roster/evaluation) and the PayrollService exports were only
skimmed.

## Summary

| # | Severity | Area | Finding |
|---|---|---|---|
| 1 | High | Bills | Processing bills for one department or search deletes every other employee's bills in the date range |
| 2 | High | Attendance ↔ Payroll | Attendance is never payroll-locked, so a month's attendance can be revoked and changed after salary is approved or paid |
| 3 | Medium | Bills | Night bill is given for any overtime, even 30 minutes ending at 17:30; night-shift workers who leave after midnight may be missed |
| 4 | Medium | Attendance | Single-record adjust (`PATCH /attendance/adjust`) and delete (`DELETE /attendance/{id}`) ignore approval |
| 5 | Medium | Bills | Bills can be re-processed or deleted for a month whose salary is already approved or paid |
| 6 | Medium | UI | Theme toggle does nothing on the first click when the theme is "system" and the computer is in dark mode |
| 7 | Medium | UI | The attendance filter card header is `bg-white/50`: a bright bar in dark mode on every attendance page |
| 8 | Medium | UI | Primary-colored text in dark mode is about 2.5:1 contrast (needs 4.5:1) |
| 9 | Low | Attendance | `adminId` comes from the client on approve/adjust (spoofable "approved by"/"updated by") |
| 10 | Low | Bills | Payroll's "bill sheet not processed" warning also fires when a sheet was processed but produced no bills |
| 11 | Low | Bills | Rates for a multi-month range use the policy on the first day only |
| 12 | Low | UI | Sidebar animation is linear and resizes the page on every frame; submenus open with no animation; no reduced-motion support |
| 13 | Low | UI | 15 screens use light-only colours (`bg-white`, `bg-gray-50`, …) with no dark variant |

What is already sound (checked, not a finding):

- **Sign-in and permissions.** Every endpoint requires sign-in (fallback policy, `Platform.Host/Program.cs:245`).
  `HrAccessFilter` requires `attendance.*` / `payroll.*` / `company.*` read or write for every Attendance, Payroll
  and Shift action that has no policy of its own.
- **Company scoping.** All four databases use `TenantDbContext`, which filters every query by the user's company and
  refuses to save rows of another company. `TenantMiddleware` and `HrAccessFilter` also reject a `companyId` in the
  query or body that is not the user's. Deleting or editing by ID (bills, shifts, attendance) therefore cannot reach
  another company's data.
- **Duplicates.** Unique indexes stop duplicate payslips (company, employee, year, month), attendance days
  (company, employee, date) and bills (company, employee, type, date).
- **Payroll reprocessing.** It is refused once any payslip in the month is Approved, Locked, Paid or Disbursed.

## Fix status (17 December 2026)

All 13 findings and the listed improvements are fixed in the working tree (not committed yet).

| # | Fix |
|---|---|
| 1 | Bill processing deletes and recreates only the bills of the employees it covers (department, search and employee type). |
| 2 | A month whose salary is approved, locked, paid or disbursed is read-only for attendance. That covers daily processing, Manual Entry, single and bulk adjust, delete, Extra OT and revoking month approval. Those rows show a lock in Manual Entry, Punch Missing and Custom Attendance. Payroll answers through `IPayrollLockQuery` (`Platform.Host/Integration/PayrollMonthLockQuery.cs`). |
| 3 | A night bill needs an out punch at or after 20:00 on the attendance day, and an out after midnight counts. Overtime alone no longer gives one. |
| 4 | Single adjust and delete refuse approved or locked days, like bulk adjust already did. |
| 5 | Night and holiday bills paid in salary can't be processed or deleted once that month's salary is final. Bills paid daily (tiffin, ifter, and night/holiday in Daily mode) stay editable. |
| 6 | The theme toggle switches what is on screen (resolved theme), so the first click always works. |
| 7 | Filter headers use `bg-muted/40` and inputs `focus:bg-background`. |
| 8 | In dark mode, text in the primary colour uses the lighter sidebar green (about 7:1). Dark `--primary` itself is unchanged because it is locked. |
| 9 | Approve and adjust record the signed-in user, not the id the browser sends. |
| 10 | Each bill processing run is logged (new table `AttendanceBillSheetRuns`), so a sheet that produced no bills still counts as processed. |
| 11 | Each month in a bill range uses its own rate card. |
| 12 | The sidebar width eases out over 250 ms, sub-menus open and close with a height animation, and reduced-motion users get no animation. |
| 13 | Theme colours replace light-only colours on the help, absent-status, daily-input, advance salary sheet and monthly sheet pages, and in the leave filter. Print layouts, the photo lightbox (white on a black overlay) and the slider handle stay white on purpose. |

**Improvements:**
- Audit and Compliance can view shifts but can't change them (`ShiftWriteRoles`).
- Bill `CreatedAt` uses business time.
- Missing punches and Custom Attendance load at most 62 days; bill processing covers at most 62 days per run.

**Tests:** `AttendanceService.Tests/BillAndPayrollLockTests.cs` covers 1, 2, 3, 5, 10 and 11.

**Needs:** the database migration `20261217121743_AttendanceBillSheetRuns` (applied by `run-watch.ps1`) and a backend restart.

## Findings

### 1. High: processing bills for a filtered group deletes everyone else's bills

`AttendanceService.Infrastructure/Services/AttendanceBillService.cs`, `ProcessAsync`.

The sheet is rebuilt for the employees matching the request's department, search term and employee type. But the
delete before it removes all existing bills of that type and date range for the whole company:

```csharp
var existing = await db.AttendanceBillRecords
    .Where(b => b.CompanyId == request.CompanyId && b.BillType == type && b.BillDate >= from && b.BillDate <= to)
```

Example: process the night bill for Cutting for December. Every other department's December night bills are deleted
and not recreated. If the night bill is paid in salary, the next salary run pays those employees nothing.

**Fix:** delete only the rows of the employees being processed
(`&& employeeIds.Contains(b.EmployeeId)`, plus the employee-type filter).

### 2. High: attendance is never locked by payroll

`DailyAttendance.IsPayrollLocked` is read in many places (processing, manual entry, bulk adjust, month-approval
revoke, OT) but nothing ever sets it to `true`. As a result:

- `POST /attendance/month-approval/revoke` can un-approve a month whose salary is already approved or paid. The
  days can then be reprocessed or edited, and attendance no longer matches the paid salary.
- Every "skip locked" check only ever skips approved days.

**Fix:** when payroll for a month moves to Approved / Locked / Paid, set `IsPayrollLocked = true` on that month's
attendance (and clear it if the payroll is reopened). Alternatively, have the revoke command ask payroll whether
the month is locked, as payroll already does in reverse.

### 3. Medium: night bill rule

`AttendanceBillService.EvaluateRow`:

```csharp
"Night" when IsPresent(row.Status) && row.OvertimeMinutes > 0 => include
"Night" when IsPresent(row.Status) && row.OutTime.Value.Hour >= 20 => include
```

- Any overtime qualifies, so someone with 30 minutes of OT who leaves at 17:30 gets a night bill.
- An out punch after midnight (e.g. 02:00) has `Hour = 2`, so it only qualifies through the OT rule.

**Fix (confirm the factory rule first):** qualify on the out time reaching a cut-off. Compare the full out timestamp
against the attendance date plus the cut-off (e.g. 20:00 or 22:00), so next-day outs count. Put the cut-off in the
payroll policy next to the night bill rate.

Also confirm two related rules:
- **Tiffin** is paid for every present day. Usually it's only paid when working late.
- **Holiday bill** counts declared holidays only, not weekly-off days worked.

### 4. Medium: single adjust and delete ignore approval

- `PATCH /api/v1/attendance/adjust` → `ManualAdjustmentCommand`: no check of `IsApproved` / `IsPayrollLocked`.
  Bulk adjust (used by Punch Missing Info and Custom Attendance) and Manual Entry already refuse locked days.
- `DELETE /api/v1/attendance/{id}`: deletes approved days.

**Fix:** move the lock check into `ManualAdjustmentCommand` and the delete handler, so every path enforces it.

### 5. Medium: bills can change after salary is final

Bill process, delete and delete-multiple do not check whether the month's salary is approved or paid. When the night
or holiday bill is paid in salary, changing the sheet afterwards makes it disagree with the payslips.

**Fix:** refuse processing or deleting bills for a month whose payroll is locked (same check as #2).

### 6. Medium: theme toggle first click does nothing

`web/components/mode-toggle.tsx`:

```tsx
onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
```

The default theme is `"system"`. On a computer in dark mode, the first click sets `"dark"`, which is already shown,
so nothing changes. **Fix:** toggle on the resolved theme (`resolvedTheme === "dark" ? "light" : "dark"`), or offer
Light / Dark / System.

### 7. Medium: white bar in dark mode on attendance pages

`web/components/attendance/attendance-company-filter.tsx:177` and `components/attendance/advanced-filter.tsx:191`
use `bg-white/50` on the filter card header. In dark mode that is a translucent white strip. The component is shared
by Manual Entry, Punch Missing Info, Custom Attendance and the attendance reports. **Fix:** `bg-muted/40` (or
`bg-card/50`). Also `advanced-filter.tsx:396` `focus:bg-white` → `focus:bg-background`.

### 8. Medium: primary text contrast in dark mode

`app/globals.css`: dark `--primary` is `oklch(0.432 0.095 166.9)` on a dark `--background` of `oklch(0.145 0 0)`,
about 2.5:1. Primary-coloured text is hard to read in dark mode. This covers employee ID links, the "Manual" tags,
selected chips and `text-primary` labels. It's fine as a button fill with white text. **Fix:** add a lighter
dark-mode text shade (e.g. L ≈ 0.72), either as `--primary` for text uses or as a separate token used by
`text-primary`.

### 9. Low: client-supplied admin id

`PATCH /attendance/{id}/approve?adminId=` and the adjust body's `AdminId` are written to `ApprovedBy` / `UpdatedBy`
as sent. The change history uses the signed-in user, so the audit log is right. The row fields can still be spoofed.
**Fix:** use `tenant.UserId`, as bulk-adjust already does.

### 10. Low: false "bill sheet not processed" warning

`GetMonthlyTotalsAsync` reports a bill type as processed only if at least one bill row exists. A month that was
processed and genuinely had no night work shows the "process that bill sheet" warning on salary processing.
**Fix:** record that the sheet was processed (e.g. a per-month process log) rather than inferring it from rows.

### 11. Low: rate card date

`ProcessAsync` loads the rate card for `from` only. For a range spanning a policy change, later days use the old
rates. Processing one month at a time avoids it; otherwise resolve the card per month.

### 12. Low: sidebar animation

`web/components/ui/sidebar.tsx`:

- **Collapse/expand:** uses `transition-[width] duration-200 ease-linear`. Linear easing feels mechanical. Animating
  the placeholder's width also re-lays out the whole page every frame, which stutters on large tables.
  - Use an ease-out curve, e.g. `ease-[cubic-bezier(0.32,0.72,0,1)]` at about 250 ms.
  - Better still, slide the fixed sidebar with `transform` and change the content's margin once.
- **Submenus:** `nav-group.tsx` opens them with a plain `CollapsibleContent`, so they appear and disappear instantly.
  Add height animation, using `--radix-collapsible-content-height` keyframes or Base UI's
  `--collapsible-panel-height`.
- **Reduced motion:** add `motion-reduce:transition-none` for users who ask for less motion.

### 13. Low: light-only colours

These files use light colours with no `dark:` variant:
- **Pages:** help, absent-status, daily-input, leave export, advance-salary-sheet (bank-sheet, entry, report,
  summary), payroll monthly-sheet.
- **Components:** attendance filters (#7), leave advanced filter, profile image lightbox, hr-kit print, slider.

Print pages can stay white. On screen pages, use the theme tokens (`bg-card`, `bg-muted`, `text-foreground`) or
add `dark:` variants. Example: the payroll monthly sheet's "Draft" badge `bg-gray-100 text-gray-700`.

## Improvements (not bugs)

- **Explicit permissions.** Give Shift endpoints their own permission instead of the generic `company.read/write`
  `HrAccessFilter` assigns them, and an explicit `[Authorize(Policy = …)]` on each action, as the newer endpoints
  have. It makes the rules readable and survives a change to the filter.
- **Shift edits.** `ShiftsController` uses a role list that includes Audit and Compliance on write actions
  (create, update, activate/deactivate). Read-only roles probably shouldn't change shifts.
- **Times.** Bill records use `DateTime.UtcNow` while the rest of the module uses `BusinessTime`; use one clock.
- **Large ranges.** Missing entries, Custom Attendance and bill processing load the whole date range into memory.
  Cap the range (e.g. 31 days) or page on the server for large companies.
- **Tests.** Add tests for #1 (filtered processing keeps other employees' bills) and #2 (revoke refused after
  payroll approval) when they are fixed.
