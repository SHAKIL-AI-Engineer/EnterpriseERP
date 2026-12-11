# Field Visibility Design (design only)

## 1. Two separate questions

| Question | Controlled by | Example |
|---|---|---|
| **Data access**: may the user read this record at all? | Permission + scope (company, factory, location, period) | `attendance.daily.read` in mode BUYER for Factory F1 |
| **Field visibility**: which fields of a readable record may they see? | Field policy per role and mode | NID hidden, salary banded, name visible |

A field policy can never grant access to a record the user cannot read. A record permission never implies sensitive fields.

## 2. Field catalogue

`FieldCatalog (FieldCode, Resource, JsonPath, DataType, Classification, DefaultVisibility, MaskStrategy)` **[new]**, populated from code attributes:

```csharp
public sealed record EmployeeDto(
    [property: ErpField("employee.code", FieldClass.Basic)] string EmployeeCode,
    [property: ErpField("employee.name", FieldClass.Basic)] string FullName,
    [property: ErpField("employee.nid", FieldClass.Pii, Mask.Last4)] string? NationalId,
    [property: ErpField("employee.mobile", FieldClass.Pii, Mask.Last3)] string? Mobile,
    [property: ErpField("employee.bankAccount", FieldClass.Bank, Mask.Last4)] string? BankAccount,
    [property: ErpField("salary.gross", FieldClass.Salary, Mask.Band)] decimal? GrossSalary);
```

| Classification | Fields (examples from the request) | Sensitive permission needed for Visible |
|---|---|---|
| Basic | Employee name, Employee ID, designation, department, factory | — |
| Pii | NID, mobile number, address, date of birth | `field.pii.view` |
| Bank | Bank account | `field.bank.view` |
| Salary | Salary, basic salary, gross salary, components | `field.salary.view` |
| Attendance | Attendance, in/out times, worked minutes, overtime | `field.attendance.view` |
| Payroll | Deductions, payroll details, net pay | `field.payroll.view` |

## 3. Policies

`FieldPolicies (AccessPolicyVersionId, RoleId, ModeCode, FieldCode or Classification, Visibility, MaskStrategy NULL)`

- `Visibility ∈ {Visible, Masked, Hidden}`.
- Mask strategies are a fixed list: `Last4`, `Last3`, `Initials`, `Band` (e.g. salary → "15,000–20,000"), `Redacted`. No custom mask code.
- Resolution for one request (user, active mode):
  1. Collect policies for the user's roles **in the active mode**, field-level before classification-level.
  2. Take the most visible result across roles (Visible > Masked > Hidden) …
  3. … but `Visible` on a sensitive class also requires the class permission; otherwise downgrade to `Masked` (if a mask exists) or `Hidden`.
  4. No policy → the field's `DefaultVisibility` (Basic = Visible; everything sensitive = Hidden).
- Mode upper bounds (code constants): BUYER can never see Pii or Bank as Visible; AUDIT can see Pii only Masked unless the audit role has `field.pii.view`.

Example published policy (Buyer Auditor, BUYER mode):

| Field | Visibility |
|---|---|
| employee.name, employee.code, designation, factory | Visible |
| employee.nid, employee.mobile, employee.bankAccount | Hidden |
| salary.gross | Masked (Band) |
| attendance.*, overtime.* | Visible |
| payroll.deductions | Visible (aggregated per template) |

## 4. Enforcement on the server

```mermaid
flowchart LR
  H[Handler returns full DTO] --> R["ErpFieldJsonResolver (System.Text.Json TypeInfo modifier)"]
  R --> D{"Field decision (cached per user+mode+policy version)"}
  D -- Visible --> OUT[serialise value]
  D -- Masked --> M[apply mask strategy] --> OUT
  D -- Hidden --> X[property omitted from JSON]
```

- Implemented once as a `System.Text.Json` contract modifier registered in `Platform.Host`: for each property with `[ErpField]`, it consults the request's field decision. **Hidden fields are not serialised at all** (absent from the response, not `null`, so their existence is not leaked by a null value).
- The same decision object is passed to exporters (`Erp.BuildingBlocks.ReportExport` **[existing]**) and the snapshot builder, so Excel/PDF/CSV follow the same rules.
- Queries for list pages may also skip loading hidden columns (performance), but correctness does not depend on it.
- Search and filters: a user cannot filter or sort by a field that is Hidden for them (the API rejects it), otherwise values could be inferred.
- Aggregates: totals over a Hidden field are also hidden unless the policy grants `AggregateOnly`.

## 5. Frontend

`GET /auth/context` returns the field decisions for the active mode. The UI hides columns and form inputs accordingly, but this is presentation only; the API is the authority (§4).

## 6. Tests

- For each role × mode pair in the matrix: request an employee and assert hidden keys are absent and masked values match the mask.
- Export the same list and assert the same.
- Filter/sort by a hidden field → 400.
- A policy edit in a Draft version has no effect until published.
