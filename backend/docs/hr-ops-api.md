# HR Operations — API Reference

Base URL: `http://localhost:5000` (Platform.Host). Every endpoint needs `Authorization: Bearer <jwt>`. Send `X-Company-Id` for the active company, or pass `companyId`; see the per-service notes in §1.4.

JSON is camelCase. Dates are `yyyy-MM-dd`, times `HH:mm`, money is a number in ৳.

Design and rules are in [hr-ops-system-design.md](hr-ops-system-design.md) and [hr-ops-hld.md](hr-ops-hld.md).

---

## 1. Conventions

### 1.1 Envelope: Attendance and HR

```json
{
  "success": true,
  "traceId": "0HN8K2Q3J1V5A:00000004",
  "data": { },
  "errors": null
}
```

### 1.2 Envelope: Payroll

Payroll keeps its own existing envelope:

```json
{
  "success": true,
  "message": "Success",
  "data": { },
  "errors": []
}
```

A failure that a handler reports (not an exception) looks like this:

```json
{ "success": false, "message": "Payment not found.", "data": null, "errors": ["NOT_FOUND"] }
```

### 1.3 Error codes

A business-rule violation in **any** of the three services returns **400**:

```json
{
  "success": false,
  "traceId": "0HN8K2Q3J1V5A:0000000B",
  "data": null,
  "errors": [{ "code": "PAYROLL_LOCKED", "message": "Payroll for this month is already approved; early deduction cannot change." }]
}
```

| HTTP | When |
|---|---|
| 400 | Validation or business rule (`errors[].code` below) |
| 401 | Missing or invalid token |
| 403 | Missing permission policy, or no company context |
| 404 | Resource not found (`NOT_FOUND`, `EMPLOYEE_NOT_FOUND`) |
| 409 | Unique-index conflict from a concurrent write |

| Code | Endpoint(s) |
|---|---|
| `INVALID_MONTH` | monthly-sheet, early-minutes, all payroll month endpoints |
| `NO_RECORDS` | early-departures/approve |
| `INVALID_HOURS`, `REASON_REQUIRED`, `DUPLICATE`, `PAYROLL_LOCKED`, `EMPLOYEE_NOT_FOUND` | extra-ot (POST) |
| `NO_CHANGES`, `TOO_MANY` | roster (PUT); `TOO_MANY` also salary-payments (POST) |
| `INVALID_STAGE`, `ALREADY_ISSUED`, `PREVIOUS_STAGE_MISSING` | absence-letters (POST) |
| `INVALID_METHOD`, `INVALID_GRACE`, `INVALID_RATE`, `PAYROLL_LOCKED` | salary-sheet, early-deduction, early-deduction/apply |
| `INVALID_METHOD`, `REFERENCE_REQUIRED`, `NO_EMPLOYEES`, `NOT_PROCESSED`, `OVERPAYMENT`, `NOTHING_DUE` | salary-payments (POST) |
| `INVALID_PERCENTAGE` | bonuses/preview |
| `INVALID_DATES`, `NOT_ELIGIBLE`, `DUPLICATE`, `FIRST_UNPAID`, `ALREADY_PAID`, `INVALID_INSTALLMENT` | maternity-bills |

### 1.4 Attendance filter parameters

These are shared by the attendance report endpoints and come from the existing `AttendanceReportQueryParams`:

| Param | Type | Notes |
|---|---|---|
| `companyId` | guid | Optional. A company outside the user's scope is replaced by the active company. |
| `fromDate`, `toDate` | date | Inclusive range |
| `date` | date | Single day; overrides the range |
| `departmentId`, `sectionId`, `designationId`, `groupId` | guid | Employee filters |
| `lineName`, `employeeID`, `searchTerm` | string | Employee filters |

Payroll endpoints take `companyId` (required) plus `department` (name) and `search` (code or name).

### 1.5 Employee reference objects

Attendance rows embed `EmployeeRefDto`:

```json
{ "employeeId": "6d1c…", "employeeCode": "E-1024", "cardNo": 1024, "name": "Md. Rahim Uddin",
  "department": "Sewing", "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3" }
```

Payroll rows embed `PayEmployeeDto`:

```json
{ "employeeId": "6d1c…", "employeeCode": "E-1024", "name": "Md. Rahim Uddin", "department": "Sewing",
  "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3", "joinDate": "2023-02-14", "bankAccountNo": "0123456789" }
```

---

## 2. AttendanceService: `api/v1/attendance`

### 2.1 `GET /monthly-sheet`

One row per employee with a code for every day of the month.

Query: filter params (§1.4) plus `year`, `month`.

```
GET /api/v1/attendance/monthly-sheet?year=2026&month=11&departmentId=…
```

```json
{
  "success": true,
  "traceId": "…",
  "data": {
    "year": 2026,
    "month": 11,
    "dates": ["2026-11-01", "2026-11-02", "…", "2026-11-30"],
    "rows": [
      {
        "employee": { "employeeId": "6d1c…", "employeeCode": "E-1024", "cardNo": 1024, "name": "Md. Rahim Uddin",
                      "department": "Sewing", "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3" },
        "days": [
          { "date": "2026-11-01", "code": "P", "inTime": "07:56", "outTime": "19:04" },
          { "date": "2026-11-02", "code": "L", "inTime": "08:21", "outTime": "17:02" },
          { "date": "2026-11-06", "code": "W", "inTime": null, "outTime": null },
          { "date": "2026-11-09", "code": "", "inTime": null, "outTime": null }
        ],
        "present": 22, "late": 2, "absent": 0, "leave": 1, "weekend": 4, "holiday": 0, "otHours": 38.5
      }
    ]
  },
  "errors": null
}
```

Codes: `P` present, `L` late, `E` early out, `M` missing punch, `A` absent, `LV` leave, `W` weekly off, `H` holiday, `""` no record.

### 2.2 `GET /late-early` and `GET /early-departures`

`late-early` returns rows with late **or** early minutes. `early-departures` returns early-out rows only.

```
GET /api/v1/attendance/late-early?fromDate=2026-11-01&toDate=2026-11-30
```

```json
{
  "success": true,
  "traceId": "…",
  "data": {
    "summary": { "total": 41, "late": 27, "early": 18, "both": 4, "lateMinutes": 612, "earlyMinutes": 1290, "repeatOffenders": 3 },
    "records": [
      {
        "attendanceId": "a8f2…",
        "employee": { "employeeId": "6d1c…", "employeeCode": "E-1024", "cardNo": 1024, "name": "Md. Rahim Uddin",
                      "department": "Sewing", "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3" },
        "date": "2026-11-03",
        "shiftName": "General",
        "inTime": "08:00",
        "outTime": "16:05",
        "lateMinutes": 0,
        "earlyMinutes": 55,
        "remarks": null,
        "isApproved": true,
        "approvalReason": "Gate pass"
      }
    ]
  },
  "errors": null
}
```

`repeatOffenders` counts employees with 3 or more records in the range.

### 2.3 `POST /early-departures/approve`

Accepts early departures as gate passes; approved minutes are not deducted.

```json
{ "companyId": "4b0e…", "attendanceIds": ["a8f2…", "c113…"], "reason": "Gate pass" }
```

```json
{ "success": true, "traceId": "…", "data": { "approved": 1, "skipped": 1 }, "errors": null }
```

`skipped` counts ids that were already approved, payroll-locked, or had no early minutes.

### 2.4 `GET /early-minutes`

Per-employee early minutes for a month. Payroll uses this for early deduction.

```
GET /api/v1/attendance/early-minutes?year=2026&month=11
```

```json
{
  "success": true,
  "traceId": "…",
  "data": [
    { "employeeId": "6d1c…", "earlyMinutes": 140, "approvedMinutes": 55, "deductibleMinutes": 85 }
  ],
  "errors": null
}
```

### 2.5 `GET /ot-sheet` and `GET /monthly-ot-sheet`

`ot-sheet` returns one row per employee per day. `monthly-ot-sheet` returns one row per employee for the range, with `date`, `inTime` and `outTime` set to `null`.

- `regularOtHours`: machine OT up to 2 h/day.
- `extraOtHours`: machine OT above 2 h plus manual extra OT.
- `otRate`: basic ÷ 208 × 2; `null` when the HR salary is unknown.

```
GET /api/v1/attendance/ot-sheet?fromDate=2026-11-01&toDate=2026-11-30
```

```json
{
  "success": true,
  "traceId": "…",
  "data": [
    {
      "employee": { "employeeId": "6d1c…", "employeeCode": "E-1024", "cardNo": 1024, "name": "Md. Rahim Uddin",
                    "department": "Sewing", "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3" },
      "date": "2026-11-01",
      "inTime": "07:56",
      "outTime": "20:04",
      "regularOtHours": 2,
      "extraOtHours": 1,
      "otRate": 81.73,
      "amount": 245.19
    }
  ],
  "errors": null
}
```

### 2.6 Extra OT

#### `GET /extra-ot`

Query: `fromDate`, `toDate`.

```json
{
  "success": true,
  "traceId": "…",
  "data": [
    {
      "id": "f0c9…",
      "employee": { "employeeId": "6d1c…", "employeeCode": "E-1024", "cardNo": 1024, "name": "Md. Rahim Uddin",
                    "department": "Sewing", "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3" },
      "date": "2026-11-28",
      "hours": 2,
      "reason": "Shipment urgency",
      "approvedBy": "HR Manager",
      "createdAt": "2026-11-28T18:20:11.512+00:00"
    }
  ],
  "errors": null
}
```

#### `POST /extra-ot`

```json
{ "companyId": "4b0e…", "employeeId": "6d1c…", "date": "2026-11-28", "hours": 2, "reason": "Shipment urgency" }
```

The response is `data`: one `ExtraOtEntryDto`, the same shape as one list item. `approvedBy` is the signed-in user's name.

Rules:

- 0 < hours ≤ 12.
- One entry per employee per day.
- Refused if that day is payroll-locked.

#### `DELETE /extra-ot/{id}?companyId=…`

Soft delete. Returns `data: true`, or 404 `NOT_FOUND`.

### 2.7 Roster

#### `GET /roster`

Query: filter params plus `fromDate` and `days` (1–31, default 7).

```json
{
  "success": true,
  "traceId": "…",
  "data": {
    "fromDate": "2026-12-07",
    "days": 7,
    "employees": [ { "employeeId": "6d1c…", "employeeCode": "E-1024", "cardNo": 1024, "name": "Md. Rahim Uddin",
                     "department": "Sewing", "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3" } ],
    "cells": [
      { "employeeId": "6d1c…", "date": "2026-12-07", "shift": "Night", "isPlanned": true },
      { "employeeId": "6d1c…", "date": "2026-12-11", "shift": "Off", "isPlanned": false }
    ]
  },
  "errors": null
}
```

Unplanned cells (`isPlanned: false`) default to `General`, with Friday as `Off`.

#### `PUT /roster`

Upsert by (employee, date). `shift: "Off"` marks a rest day. At most 5000 cells.

```json
{
  "companyId": "4b0e…",
  "cells": [
    { "employeeId": "6d1c…", "date": "2026-12-07", "shift": "Night" },
    { "employeeId": "6d1c…", "date": "2026-12-08", "shift": "Off" }
  ]
}
```

```json
{ "success": true, "traceId": "…", "data": { "created": 1, "updated": 1 }, "errors": null }
```

### 2.8 Absence (left) letters, Labour Act §27(3A)

#### `GET /absence-letters`

Query: filter params plus `asOf` (default today) and `minAbsentDays` (default 10).

```json
{
  "success": true,
  "traceId": "…",
  "data": [
    {
      "employee": { "employeeId": "9e77…", "employeeCode": "E-2210", "cardNo": 2210, "name": "Shahnaz Akter",
                    "department": "Finishing", "section": "Finishing", "designation": "Folding Man", "line": "" },
      "lastPresentDate": "2026-11-12",
      "absentDays": 14,
      "firstLetter": "2026-11-24",
      "secondLetter": null,
      "finalLetter": null,
      "stage": "1st letter"
    }
  ],
  "errors": null
}
```

`stage` is one of: `Not sent`, `1st letter`, `2nd letter`, `Final (left)`.

#### `POST /absence-letters`

Records that a letter was issued. Stages run 1 → 2 → 3, each once per absence episode.

```json
{ "companyId": "4b0e…", "employeeId": "9e77…", "lastPresentDate": "2026-11-12", "stage": 2, "remarks": "Sent by registered post" }
```

```json
{
  "success": true,
  "traceId": "…",
  "data": { "id": "51aa…", "employeeId": "9e77…", "lastPresentDate": "2026-11-12", "stage": 2, "issuedOn": "2026-12-09" },
  "errors": null
}
```

---

## 3. HRService: `api/v1/hr`

### 3.1 `GET /letters/profile/{employeeId}?companyId=…`

Policy: `Permission:hr.employees.read`. Returns 404 `EMPLOYEE_NOT_FOUND` when the employee does not exist.

Bangla fields are returned **as stored** (Bijoy / SutonnyMJ encoding).

```json
{
  "success": true,
  "traceId": "…",
  "data": {
    "employeeId": "6d1c…",
    "companyId": "4b0e…",
    "employeeCode": "E-1024",
    "cardNo": 1024,
    "name": "Md. Rahim Uddin",
    "nameBn": "‡gvt iwng DwÏb",
    "fatherName": "Abdul Majid",
    "fatherNameBn": "Avãyj gwRw`",
    "motherName": "Rahima Begum",
    "motherNameBn": "iwngv ‡eMg",
    "gender": "Male",
    "religion": "Islam",
    "dateOfBirth": "1996-04-02T00:00:00",
    "nationalId": "1990…",
    "phone": "017…",
    "joinDate": "2023-02-14T00:00:00",
    "employmentType": "Permanent",
    "status": "Active",
    "department": "Sewing",
    "section": "Sewing-A",
    "designation": "Sewing Operator",
    "grade": "Grade-4",
    "presentAddress": "Konabari, Gazipur Sadar, Gazipur",
    "permanentAddress": "Vill. Charpara, Sadar, Mymensingh",
    "salary": {
      "gross": 13300,
      "basic": 7233.33,
      "houseRent": 3616.67,
      "medical": 750,
      "conveyance": 450,
      "food": 1250,
      "otRate": 69.55,
      "effectiveFrom": "2025-12-01T00:00:00"
    }
  },
  "errors": null
}
```

### 3.2 `POST /letters/profiles`

Bulk version for printing many letters: up to 500 ids, returned in the order given.

```json
{ "companyId": "4b0e…", "employeeIds": ["6d1c…", "9e77…"] }
```

The response is `data`: an array of the profile objects shown in §3.1.

### 3.3 `GET /employees/transfers` (existing)

Used by the Employee Transfer Report.

Query: `companyId`, `employeeId`, `fromDate`, `toDate`, `page`, `pageSize`, `getAll`.

```json
{
  "success": true,
  "message": "",
  "traceId": "…",
  "data": [
    {
      "id": "77c0…",
      "employeeEntityId": "6d1c…",
      "employeeCode": "E-1024",
      "fullName": "Md. Rahim Uddin",
      "fromDepartmentId": "…",
      "fromDepartmentName": "Sewing",
      "toDepartmentId": "…",
      "toDepartmentName": "Finishing",
      "effectiveDate": "2026-11-15T00:00:00",
      "reason": "Production requirement",
      "createdAt": "2026-11-14T10:02:00+06:00"
    }
  ],
  "pagination": { "page": 1, "pageSize": 50, "totalCount": 1, "totalPages": 1, "hasNextPage": false, "hasPreviousPage": false, "getAll": true }
}
```

---

## 4. PayrollService: `api/v1/payroll`

Reads require `SALARY_SHEET_VIEW`; writes require `PAYROLL_PROCESS`. Every request needs `companyId`.

### 4.1 `GET /salary-sheet`

Processed salary rows for a month. The response also includes an early-deduction *preview* calculated with the rule passed in.

| Param | Notes |
|---|---|
| `year`, `month` | Required |
| `method` | `BasicPerMinute` (default) · `GrossPerMinute` · `FixedPerMinute` · `HalfDayPer4Hours` |
| `graceMinutes` | 0–600, default 0 |
| `ratePerMinute` | Required for `FixedPerMinute` (0 < rate ≤ 100) |
| `department`, `search` | Optional filters |

```
GET /api/v1/payroll/salary-sheet?companyId=4b0e…&year=2026&month=11&method=BasicPerMinute&graceMinutes=15
```

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "year": 2026,
    "month": 11,
    "processed": true,
    "rule": { "method": "BasicPerMinute", "graceMinutes": 15, "ratePerMinute": 0 },
    "rows": [
      {
        "employee": { "employeeId": "6d1c…", "employeeCode": "E-1024", "name": "Md. Rahim Uddin", "department": "Sewing",
                      "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3", "joinDate": "2023-02-14", "bankAccountNo": null },
        "gross": 13300, "basic": 7233.33, "houseRent": 3616.67, "medical": 750, "conveyance": 450, "food": 1250,
        "workingDays": 26, "presentDays": 25, "absentDays": 1, "leaveDays": 0, "absentDeduction": 241,
        "otHours": 38.5, "otRate": 69.55, "otAmount": 2677.68, "attendanceBonus": 0,
        "advanceDeduction": 1000, "stamp": 10, "otherDeduction": 0,
        "earlyMinutes": 85, "earlyDeduction": 35, "appliedEarlyDeduction": null,
        "netBeforeEarlyDeduction": 14726.68, "netPayable": 14726.68,
        "status": "Draft"
      }
    ],
    "totals": { "employees": 1, "gross": 13300, "otAmount": 2677.68, "deductions": 1251, "earlyDeduction": 0, "netPayable": 14726.68 }
  },
  "errors": []
}
```

Field meanings:

| Field | Meaning |
|---|---|
| `earlyMinutes` | Deductible minutes: early minutes minus approved gate passes |
| `earlyDeduction` | Preview by the requested rule |
| `appliedEarlyDeduction` | Amount saved with `early-deduction/apply` |
| `netBeforeEarlyDeduction` | Net after stamp, with any applied early deduction added back |
| `netPayable` | `netBeforeEarlyDeduction − appliedEarlyDeduction` |
| `totals.earlyDeduction` | Sum of applied (saved) early deductions |

### 4.2 `GET /top-sheet`

Department-wise totals of the processed month. Query: `year`, `month`.

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "year": 2026,
    "month": 11,
    "rows": [
      { "department": "Cutting", "employees": 42, "gross": 571200, "basic": 297800, "otHours": 1610, "otAmount": 115020, "attendanceBonus": 21000, "deductions": 18400, "netPayable": 688820 },
      { "department": "Sewing", "employees": 310, "gross": 4123000, "basic": 2152600, "otHours": 12044, "otAmount": 838210, "attendanceBonus": 147000, "deductions": 120310, "netPayable": 4987900 }
    ],
    "total": { "department": "Total", "employees": 352, "gross": 4694200, "basic": 2450400, "otHours": 13654, "otAmount": 953230, "attendanceBonus": 168000, "deductions": 138710, "netPayable": 5676720 }
  },
  "errors": []
}
```

### 4.3 `GET /early-deduction`

Preview based on attendance, even before salary is processed. It takes the same rule parameters as §4.1.

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "year": 2026,
    "month": 11,
    "rule": { "method": "HalfDayPer4Hours", "graceMinutes": 0, "ratePerMinute": 0 },
    "payrollLocked": false,
    "rows": [
      {
        "employee": { "employeeId": "6d1c…", "employeeCode": "E-1024", "name": "Md. Rahim Uddin", "department": "Sewing",
                      "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3", "joinDate": "2023-02-14", "bankAccountNo": null },
        "basic": 7233.33,
        "earlyMinutes": 300,
        "approvedMinutes": 55,
        "chargeableMinutes": 245,
        "ratePerMinute": 121,
        "amount": 121,
        "appliedAmount": null
      }
    ],
    "totalAmount": 121
  },
  "errors": []
}
```

For `HalfDayPer4Hours`, `ratePerMinute` holds the half-day amount instead of a per-minute rate.

### 4.4 `POST /early-deduction/apply`

Saves one approved `EarlyDeparture` deduction entry per employee: created, updated, or removed when the amount is 0. **Re-process salary** for the month to include them.

Pass `employeeIds: null` to cover all employees. Refused with `PAYROLL_LOCKED` once the month is approved, locked or paid.

```json
{ "companyId": "4b0e…", "yearNo": 2026, "monthNo": 11, "method": "BasicPerMinute", "graceMinutes": 15, "ratePerMinute": 0, "employeeIds": null }
```

```json
{
  "success": true,
  "message": "Early deduction saved. Re-process salary for the month to include it.",
  "data": { "created": 37, "updated": 4, "removed": 1, "totalAmount": 5120 },
  "errors": []
}
```

### 4.5 Salary payments

#### `GET /salary-payments`

Query: `year`, `month`, `department`, `search`. Returns per-employee status and the payment history.

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "year": 2026,
    "month": 11,
    "rows": [
      { "employee": { "employeeId": "6d1c…", "employeeCode": "E-1024", "name": "Md. Rahim Uddin", "department": "Sewing",
                      "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3", "joinDate": "2023-02-14", "bankAccountNo": null },
        "netPayable": 14726.68, "paid": 10000, "due": 4726.68, "status": "Partial" }
    ],
    "payments": [
      { "id": "c2d1…", "employeeId": "6d1c…", "employeeCode": "E-1024", "name": "Md. Rahim Uddin",
        "yearNo": 2026, "monthNo": 11, "amount": 10000, "method": "Mobile Banking", "reference": "TRX8800151", "paidOn": "2026-12-07" }
    ]
  },
  "errors": []
}
```

`status` is one of `Unpaid`, `Partial`, `Paid`. `netPayable` here is the processed net salary minus the ৳10 stamp, the same value as `netBeforeEarlyDeduction` in §4.1 when no early deduction is applied.

#### `POST /salary-payments`

Records one or many payments.

- `method`: `Cash` · `Bank` · `Mobile Banking`.
- `reference`: required unless `Cash`.
- An item with `"amount": null` pays the full due.
- At most 2000 items.

```json
{
  "companyId": "4b0e…",
  "yearNo": 2026,
  "monthNo": 11,
  "method": "Bank",
  "reference": "CHQ-004512",
  "paidOn": "2026-12-07",
  "items": [
    { "employeeId": "6d1c…", "amount": 4726.68 },
    { "employeeId": "9e77…", "amount": null }
  ]
}
```

```json
{
  "success": true,
  "message": "2 payment(s) recorded.",
  "data": [
    { "id": "e1a0…", "employeeId": "6d1c…", "employeeCode": "E-1024", "name": "Md. Rahim Uddin", "yearNo": 2026, "monthNo": 11,
      "amount": 4726.68, "method": "Bank", "reference": "CHQ-004512", "paidOn": "2026-12-07" },
    { "id": "e1a1…", "employeeId": "9e77…", "employeeCode": "E-2210", "name": "Shahnaz Akter", "yearNo": 2026, "monthNo": 11,
      "amount": 12890, "method": "Bank", "reference": "CHQ-004512", "paidOn": "2026-12-07" }
  ],
  "errors": []
}
```

#### `DELETE /salary-payments/{id}?companyId=…`

Voids the payment; the row is kept for audit. Returns `data: true`, or 404 with `errors: ["NOT_FOUND"]`.

### 4.6 `GET /bonuses/preview`

Shows what `POST /api/v1/payroll/bonuses/process-festival` would pay, per active employee.

| Param | Notes |
|---|---|
| `bonusType` | Label, default `Festival` |
| `asOf` | Bonus date; the month is used, default today |
| `baseOn` | `Basic` (default) or `Gross` |
| `percentage` | 0 = service rule (≥12 m → ½, ≥6 m → ¼, else 0); otherwise base × % |
| `department`, `search` | Optional filters |

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "bonusType": "Eid-ul-Adha",
    "asOf": "2026-05-20",
    "baseOn": "Basic",
    "percentage": 100,
    "rows": [
      { "employee": { "employeeId": "6d1c…", "employeeCode": "E-1024", "name": "Md. Rahim Uddin", "department": "Sewing",
                      "section": "Sewing-A", "designation": "Sewing Operator", "line": "Line-3", "joinDate": "2023-02-14", "bankAccountNo": null },
        "basic": 7233.33, "gross": 13300, "serviceMonths": 39, "percent": 100, "amount": 7233.33, "stamp": 10, "net": 7223.33 }
    ],
    "totalAmount": 7233.33
  },
  "errors": []
}
```

### 4.7 Maternity bills (Labour Act §46–48)

#### `GET /maternity-bills`

Query: `status` (`Pending` · `First Paid` · `Fully Paid`) and `search`.

```json
{
  "success": true,
  "message": "Success",
  "data": [
    {
      "id": "5f3b…",
      "employee": { "employeeId": "9e77…", "employeeCode": "E-2210", "name": "Shahnaz Akter", "department": "Finishing",
                    "section": "Finishing", "designation": "Folding Man", "line": "", "joinDate": "2022-08-01", "bankAccountNo": null },
      "applicationDate": "2026-10-01",
      "expectedDelivery": "2026-12-10",
      "leaveFrom": "2026-10-15",
      "leaveTo": "2027-02-03",
      "benefitDays": 112,
      "avgDailyWage": 512.4,
      "firstInstallment": 28694,
      "secondInstallment": 28694,
      "firstPaidOn": "2026-10-14",
      "secondPaidOn": null,
      "status": "First Paid",
      "remarks": null
    }
  ],
  "errors": []
}
```

#### `POST /maternity-bills`

Calculates the average daily wage and both installments on the server.

```json
{ "companyId": "4b0e…", "employeeId": "9e77…", "applicationDate": "2026-10-01", "expectedDelivery": "2026-12-10", "remarks": null }
```

The response is `data`: one bill, with `message: "Maternity bill created."`.

Rules:

- `NOT_ELIGIBLE` if service before the delivery date is under 6 months.
- `DUPLICATE` if a bill already exists for that delivery.

#### `PATCH /maternity-bills/{id}/pay?companyId=…`

```json
{ "installment": 2, "paidOn": "2026-12-12" }
```

The response is `data`: the updated bill, with `status: "Fully Paid"`. The 2nd installment requires the 1st (`FIRST_UNPAID`), and an installment can be paid only once (`ALREADY_PAID`).

### 4.8 `GET /final-settlement-report`

Query: `from`, `to` (filter on last working date), `status`, `search`.

```json
{
  "success": true,
  "message": "Success",
  "data": {
    "rows": [
      {
        "id": "8a04…",
        "employee": { "employeeId": "31be…", "employeeCode": "E-0877", "name": "Md. Karim Hossain", "department": "Cutting",
                      "section": "Cutting", "designation": "Cutter Man", "line": "", "joinDate": "2019-03-10", "bankAccountNo": null },
        "settlementDate": "2026-11-30",
        "lastWorkingDate": "2026-11-15",
        "serviceYears": 7,
        "salaryPayable": 6930,
        "earnLeaveAmount": 4620,
        "serviceBenefitAmount": 34440,
        "gratuityAmount": 0,
        "advanceDeduction": 0,
        "otherDeduction": 0,
        "netPayable": 45990,
        "status": "Approved"
      }
    ],
    "totalNetPayable": 45990
  },
  "errors": []
}
```

Settlements are created and approved with the existing `POST /api/v1/final-settlements` and `PATCH /api/v1/final-settlements/{id}/approve`.

---

## 5. Web client mapping

`web/lib/services/hr-kit-live.ts` (`hrKitApi`):

| `hrKitApi` function | Endpoint |
|---|---|
| `searchEmployees` | `GET /hr/employees` + `POST /hr/letters/profiles` |
| `getMonthlyAttendance` | `GET /attendance/monthly-sheet` |
| `getLateEarly` | `GET /attendance/late-early` |
| `approveEarlyDepartures` | `POST /attendance/early-departures/approve` |
| `getOtRows(q, true/false)` | `GET /attendance/ot-sheet` / `monthly-ot-sheet` |
| `getExtraOtEntries`, `createExtraOt`, `deleteExtraOt` | `/attendance/extra-ot` |
| `getRoster`, `saveRoster` | `GET` / `PUT /attendance/roster` |
| `getLeftLetters`, `issueLeftLetter` | `GET` / `POST /attendance/absence-letters` (+ profiles) |
| `getTransfers` | `GET /hr/employees/transfers` (+ profiles) |
| `getSalaryRows` | `GET /payroll/salary-sheet` |
| `applyEarlyDeduction` | `POST /payroll/early-deduction/apply` |
| `getSalaryPayments`, `recordSalaryPayment` | `GET` / `POST /payroll/salary-payments` |
| `getBonusRows` | `GET /payroll/bonuses/preview` |
| `getMaternityBills`, `createMaternityBill`, `payMaternityInstallment` | `/payroll/maternity-bills` (+ profiles) |
| `getFinalSettlements` | `GET /payroll/final-settlement-report` (+ profiles) |
