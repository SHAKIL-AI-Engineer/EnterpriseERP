# Payroll allowance scales: high-level design

## 1. Problem

Gross salary is split into Basic, House Rent and three fixed allowances
(Medical, Transport, Food). The fixed amounts change by government wage
gazette, so each payroll month must use the amounts that were valid **in that
month**, not today's.

Today there is exactly one set of amounts per payroll policy
(`FixedMedical`/`FixedFood`/`FixedConveyance` on `PayrollPolicyTemplate`) and a
second hard-coded copy in the web form (`lib/payroll/salary-from-gross.ts`).
Processing an old month uses the new amounts, and a gazette change needs a code
or policy edit.

## 2. Formula (unchanged, now driven by data)

```
Allowance  = Medical + Transport + Food
Basic      = (Gross - Allowance) / BasicDivisor        BasicDivisor = 1.5
House Rent = Gross - Basic - Allowance                 (= 50% of Basic)
```

Worked check against the gazette sheet:

| Scale from | Salary in last     | Gross  | Medical | Transport | Food | Allowance | Basic | House rent |
|------------|--------------------|--------|---------|-----------|------|-----------|-------|------------|
| 2018       | November 2024      | 8,000  | 600     | 350       | 900  | 1,850     | 4,100 | 2,050      |
| Dec 2024   | November 2026      | 12,500 | 750     | 450       | 1250 | 2,450     | 6,700 | 3,350      |
| Dec 2026   | running            | 17,000 | 1000    | 730       | 1500 | 3,230     | 9,180 | 4,590      |

## 3. Concepts

**Allowance scale**: one row of the sheet: the fixed amounts plus the basic
divisor, valid from a month (`EffectiveFrom`) up to and including its
**Salary in last** month (`EffectiveTo`).

**Scope**: a scale either applies to every company (`CompanyId = null`) or to
one company. A company scale overrides the all-company scale for the months it
covers.

**Timeline**: the scales of one scope sorted by `EffectiveFrom`. It has no gaps
and no overlaps, and the newest scale is open-ended ("running").

## 4. Auto update with record

`EffectiveTo` is never typed by a user. After every create, edit, activate or
deactivate the timeline of that scope is recalculated:

* each active scale ends on the day before the next active scale starts
  (its "Salary in last" month);
* the newest active scale is open (`EffectiveTo = null`, shown as "running").

Every change, including each automatic close or reopen, writes a row to
`PayrollAllowanceScaleHistory` (action, version, full JSON snapshot, user,
time). Example: adding the Dec 2026 scale records `Created` for it and
`AutoClosed` on the Dec 2024 scale with "Salary in last: November 2026".

Two scales of one scope may not start in the same month. Edits carry
`ExpectedVersion`; a stale edit is rejected ("changed by someone else").

## 5. Use in salary process

```
ProcessPayroll(company, year, month)
  policy  = PolicyResolver.Resolve(company, monthStart)          (unchanged)
  scale   = AllowanceScaleResolver.Resolve(company, monthStart)
              1. active company scale covering monthStart
              2. else active all-company scale covering monthStart
              3. else policy fixed amounts (backward compatible)
  for each employee:
      structure = SalaryStructureCalculator.Calculate(gross, scale)
```

* The applied scale (code, from, to, amounts) is stored in the payslip's policy
  snapshot JSON, so every payslip records which scale produced it.
* Months already **approved or paid** cannot be reprocessed (existing rule), so
  editing a scale never changes paid salary. Unapproved months pick up the new
  amounts on reprocess.
* Policy test-calculate (which has a year and month) uses the same resolver.
  The policy editor's live preview has no month, so it shows the policy's own
  fixed amounts; the Allowance scales tab has its own "Try a salary" check that
  calls the resolve endpoint.

## 6. API (PayrollService, permission `PayrollPolicyManage`)

| Method | Route | Purpose |
|--------|-------|---------|
| GET    | `/api/v1/admin/payroll/allowance-scales?companyId=&includeInactive=` | Timeline for a scope |
| POST   | `/api/v1/admin/payroll/allowance-scales` | Create; timeline auto-updates |
| PUT    | `/api/v1/admin/payroll/allowance-scales/{id}` | Edit (with `expectedVersion`) |
| POST   | `/api/v1/admin/payroll/allowance-scales/{id}/status` | Activate or deactivate |
| GET    | `/api/v1/admin/payroll/allowance-scales/{id}/history` | Change record |
| GET    | `/api/v1/payroll/allowance-scales/resolve?companyId=&date=&gross=` | Scale in force on a date and the breakup of a gross (used by the employee form) |

## 7. Data model

`PayrollAllowanceScales`: `Id`, `CompanyId` (null = all), `Code`, `Name`,
`EffectiveFrom` (first of month), `EffectiveTo` (computed), `MedicalAllowance`,
`ConveyanceAllowance` (Transport), `FoodAllowance`, `BasicDivisor`, `Status`,
`Notes`, `Version`, `CreatedAt/By`, `UpdatedAt/By`.
Unique index on (`CompanyId`, `EffectiveFrom`) for active rows is enforced in
the handler.

`PayrollAllowanceScaleHistory`: `ScaleId`, `Code`, `Version`, `Action`,
`SnapshotJson`, `ChangedBy`, `ChangedAt`.

Seed: the three gazette scales above as all-company scales. The 2018 scale's
start month is set to December 2018 (the sheet only says "2018"); it only
matters for payroll months before December 2024 and can be edited.

## 8. Screens

**Administrator > Payroll Policies > Allowance scales** tab:

* timeline table laid out like the gazette sheet: Year/From, Salary in last,
  Medical, Transport, Food, Allowance total, Basic divisor, status;
* a worked example column (Basic and House Rent for a chosen gross);
* create/edit sheet with a live breakup calculator;
* history dialog listing every change, including automatic closes.

**Employee form**: the gross-to-breakup helper asks the resolve endpoint for
the scale in force on the salary's effective date instead of using hard-coded
amounts.

## 9. Out of scope / later

* Rewriting salary breakups already stored on HR employee records. Payroll
  recalculates the breakup from gross every month, so pay is correct without
  it; a "recalculate stored breakups" tool can be added later.
* Grade-specific scales (different amounts per grade).
