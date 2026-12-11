# HR Operations — High-Level Design

How the HR operations features are put together: components, layers, files, integration and runtime. Business rules and data are covered in [hr-ops-system-design.md](hr-ops-system-design.md), endpoints in [hr-ops-api.md](hr-ops-api.md).

## 1. Component view

```mermaid
flowchart TB
    subgraph Web[Next.js web]
        Pages[33 pages under app/(root)/management]
        Kit[components/hr-kit<br/>KitTable · KitFilter · EmployeePicker · print]
        Svc[lib/services/hr-kit.ts<br/>types + sample data]
        Live[lib/services/hr-kit-live.ts<br/>live client + mappers]
        Pages --> Kit --> Svc
        Pages --> Svc
        Svc -->|hrKitApi| Live
    end

    Live -->|axios · JWT · X-Company-Id| Host

    subgraph Host[Platform.Host :5000]
        MW[CorrelationId → Audit → PlatformExceptionHandling → Auth → Tenant]
        subgraph Att[AttendanceService]
            WC[WorkforceController<br/>api/v1/attendance/*]
            WF[Features/Workforce<br/>MediatR handlers]
            OTR[HrSalaryOtRateProvider]
            ADB[(AttendanceDbContext)]
            HRR[(HrReadDbContext)]
            WC --> WF --> ADB
            WF --> HRR
            WF --> OTR --> HRR
        end
        subgraph HR[HRService]
            LC[LettersController<br/>api/v1/hr/letters/*]
            EC[EmployeesController<br/>api/v1/hr/employees/transfers]
            LPS[LetterProfileService]
            HDB[(HrDbContext)]
            LC --> LPS --> HDB
            EC --> HDB
        end
        subgraph Pay[PayrollService]
            PC[PayrollHrOpsController<br/>api/v1/payroll/*]
            PH[HrOps handlers]
            PDB[(PayrollDbContext)]
            PC --> PH --> PDB
        end
        INT[Integration adapters<br/>PayrollInProcessEarlyMinutesClient<br/>PayrollInProcessEmployeeClient]
        PH --> INT
        INT -->|MediatR GetEarlyMinutesQuery| WF
        INT --> HDB
        MW --> WC & LC & EC & PC
    end
```

## 2. Layers and files

Every service follows the existing Domain → Application → Infrastructure → Api split.

### AttendanceService

| Layer | File | Contents |
|---|---|---|
| Domain | `Domain/Entities/WorkforceEntities.cs` | `ExtraOtEntry`, `RosterAssignment`, `EarlyDepartureApproval`, `AbsenceLetter` (all `AuditableEntity`) |
| Application | `Application/Features/Workforce/WorkforceDtos.cs` | Response and request records |
| Application | `Application/Features/Workforce/WorkforceFeature.cs` | Queries and commands with handlers: monthly sheet, late/early, approve early, early minutes, OT sheet, extra OT CRUD, roster get/save, absence letters. Also `IEmployeeOtRateProvider` and `WorkforceValidationException` |
| Application | `Common/Interfaces/IAttendanceDbContext.cs` | Four new DbSets |
| Infrastructure | `Persistence/AttendanceDbContext.cs` | Table, index and filter config |
| Infrastructure | `Persistence/HrRead/*` | Read model `HrEmployeeSalaryInfoEntity` → `EmployeeSalaryInfos` |
| Infrastructure | `Services/HrSalaryOtRateProvider.cs` | OT rate from HR basic |
| Infrastructure | `Persistence/Migrations/*_AttendanceWorkforce.cs` | Creates the 4 tables |
| Api | `Controllers/WorkforceController.cs` | 14 endpoints |

### HRService

| Layer | File | Contents |
|---|---|---|
| Application | `Letters/ILetterProfileService.cs` | `LetterProfileDto`, `LetterSalaryDto`, `LetterProfilesRequest`, interface |
| Infrastructure | `Services/LetterProfileService.cs` | One split query for employees, current job and salary, and addresses; sections resolved in batch |
| Api | `Controllers/LettersController.cs` | `profile/{id}`, `profiles` |

No schema change.

### PayrollService

| Layer | File | Contents |
|---|---|---|
| Domain | `Domain/Entities/PayrollEntities.cs` | `SalaryPayment`, `MaternityBill` |
| Application | `HrOps/HrOpsFeature.cs` | DTOs; `IAttendanceEarlyMinutesClient`; handlers for salary sheet, top sheet, early deduction preview/apply, salary payments, bonus preview, maternity bills and the final settlement report |
| Application | `Abstractions.cs` | Two new `IQueryable`s on `IPayrollDbContext` |
| Infrastructure | `Persistence/PayrollDbContext.cs`, `Configurations/PayrollEntityConfiguration.cs` | DbSets and config |
| Infrastructure | `ExternalServices/ExternalServiceClients.cs` | `AttendanceEarlyMinutesHttpClient` (standalone mode) |
| Infrastructure | `Persistence/Migrations/*_PayrollHrOps.cs` | Creates the 2 tables |
| Api | `Controllers/PayrollHrOpsController.cs` | 12 endpoints |

### Shared and host

| File | Change |
|---|---|
| `BuildingBlocks/Erp.BuildingBlocks.SharedKernel/BusinessRuleException.cs` | New `BusinessRuleException(code, message)` |
| `Platform.Host/Middleware/PlatformExceptionHandlingMiddleware.cs` | Maps it to 400 `{ errors: [{ code, message }] }` |
| `Platform.Host/Integration/PayrollInProcessEarlyMinutesClient.cs` | Payroll → Attendance via MediatR |
| `Platform.Host/Program.cs` | Registers the in-process early-minutes client |

### Web

| File | Change |
|---|---|
| `web/lib/services/hr-kit-live.ts` | New live client |
| `web/lib/services/hr-kit.ts` | Sample object renamed `hrKitSample`; `hrKitApi` switches on `NEXT_PUBLIC_HR_KIT_SAMPLE`; typed write functions; `designationBnFor` |
| Pages | `extra-ot-manual`, `roster`, `early-departure`, `left-letter`, `maternity-bill` (adds a "New bill" dialog), `salary-payment`, `salary-process-early-deduction`, `monthly-sheet` (M / blank codes) |
| `components/hr-kit/kit-ui.tsx` | `SampleBadge` shows only in sample mode |

## 3. Request lifecycle

```mermaid
sequenceDiagram
    participant B as Browser
    participant MW as Host middleware
    participant C as Controller
    participant M as MediatR handler
    participant D as TenantDbContext
    B->>MW: GET /api/v1/attendance/ot-sheet?fromDate&toDate (Bearer, X-Company-Id)
    MW->>MW: correlation id, audit, JWT, tenant context
    MW->>C: authorized request
    C->>C: TenantCompanyResolver.ResolveCompanyId
    C->>M: Send(GetOtSheetQuery(filter, perDay))
    M->>D: LINQ (company filter added automatically)
    D-->>M: rows
    M-->>C: DTOs
    C-->>B: 200 ApiResponse { success, traceId, data }
    Note over MW,B: BusinessRuleException → 400 { success:false, errors:[{code,message}] }
```

## 4. Cross-service integration

| Consumer | Needs | Contract | In `Platform.Host` | Standalone |
|---|---|---|---|---|
| Payroll | Early-out minutes per employee per month | `IAttendanceEarlyMinutesClient` | `PayrollInProcessEarlyMinutesClient` → MediatR `GetEarlyMinutesQuery` | `AttendanceEarlyMinutesHttpClient` → `GET /api/v1/attendance/early-minutes` (forwards the bearer token) |
| Payroll | Employee name, code, department, join date | `IEmployeeServiceClient` (existing) | `PayrollInProcessEmployeeClient` | `EmployeeServiceClient` (HTTP) |
| Attendance | OT rate | `IEmployeeOtRateProvider` | `HrSalaryOtRateProvider` (HR read model) | `NullEmployeeOtRateProvider` when `ConnectionStrings:HrDb` is missing |
| Attendance | Employee profiles and filters | `IAttendanceEmployeeQuery` (existing) | HR read model | same |

The direction is deliberate: Payroll depends on Attendance and HR, and never the other way round. Attendance reads HR only through its read-only context.

## 5. Deployment and configuration

- **One process:** all three modules run inside `Platform.Host`, and controllers are discovered through `AddApplicationPart` of each `*.Api` assembly.
- **Migrations:** at startup the host runs `attendanceDb.Database.MigrateAsync()` and `payrollDb.Database.MigrateAsync()`, which apply `AttendanceWorkforce` and `PayrollHrOps`. HR has no schema change.
- **Configuration:** no new keys.
  - `ConnectionStrings:HrDb` already enables the HR read model; OT rates are `null` without it.
  - `Services:AttendanceService` is used only when Payroll runs on its own.
- **Web:** `NEXT_PUBLIC_HR_KIT_SAMPLE=1` turns on sample data (off by default).

To regenerate migrations, use the service's own Api project as startup (the host does not reference `EntityFrameworkCore.Design`):

```powershell
dotnet ef migrations add <Name> -p AttendanceService.Infrastructure -s AttendanceService.Api -c AttendanceDbContext -o Persistence/Migrations
```

## 6. Quality attributes

| Attribute | Approach |
|---|---|
| Correctness | Money and statutory rules are computed only on the server. The early-deduction preview in the browser uses the same formulas as the server so the numbers match. |
| Idempotency | Gate-pass approval skips rows already approved. Early-deduction apply is an upsert. Roster save is an upsert per (employee, date). Unique indexes back each of these. |
| Auditability | Every new entity carries created and updated audit columns. Payments are voided, not deleted. Deduction entries carry a remarks line with the minutes, rate and method. |
| Tenancy | Two layers: the controller resolves the company and `TenantDbContext` filters and validates writes. |
| Extensibility | New deductions reach payroll through `PayrollDeductionEntries`, so the processing engine is unchanged. |
| Observability | Business-rule failures are logged as warnings with their code. Attendance and HR responses, and every error response, carry the request's `traceId`. |
