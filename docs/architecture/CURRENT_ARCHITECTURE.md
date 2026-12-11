# Current Architecture (as found at commit `11aaa44`)

This describes what the code does today. It is evidence for the audit, not a target. See [../audit/REPOSITORY_AUDIT.md](../audit/REPOSITORY_AUDIT.md).

## Runtime topology

```mermaid
flowchart LR
  subgraph Client
    WEB["Next.js 16 web (proxy.ts route gating)"]
  end
  subgraph Edge
    GW["Gateway.Api (YARP) :5000"]
  end
  subgraph PH["Platform.Host (single ASP.NET Core process)"]
    AUTH[Auth module]
    COMP[Company module]
    HR[HR module]
    ATT[Attendance module]
    SH[Shift module]
    LV[Leave module]
    PAY[Payroll module]
    CMP[Compliance module + Buyer Auditor]
    OPS[Finishing / Quality / Security / Accounts]
    ADM[Administration: backup/restore, users, audit middleware]
    RP[YARP proxy]
  end
  subgraph Go
    PD["PunchDataService (GORM)"]
    IE[ImportExportService]
    NT[NotificationService]
  end
  subgraph Standalone[".NET standalone APIs"]
    MER[Merchandising]
    PROD[Cutting / Sewing / Planning / Procurement / Inventory / Store / Shipment]
  end
  DEV[(ZKTeco devices / remote zkteco DB)]
  MQ[(RabbitMQ)]
  RD[(Redis)]
  SQL[("SQL Server — one DB per module, login sa")]

  WEB --> GW --> PH
  GW --> Standalone
  RP --> PD & IE
  DEV --> PD
  PH --> SQL
  PD --> SQL
  IE --> SQL
  IE --> RD
  Standalone --> SQL
  PAY -. publish after SaveChanges .-> MQ
  Standalone <-. publish/consume .-> MQ
  CMP -- "read-only, in-process" --> HR & ATT & PAY & LV & COMP
```

## Module boundaries in practice

- **Process boundary:** Auth, Company, HR, Attendance, Shift, Leave, Payroll and Compliance share one process. Each has its own DbContext and database. Cross-module calls are in-process adapters (`Platform.Host/Integration/*`). `ComplianceDataSource` reads four other modules' DbContexts directly, read-only.
- **Tenancy:** `TenantMiddleware` resolves `X-Company-Id` against the user's company access. `TenantDbContext` applies a CompanyId query filter and validates CompanyId on writes. SuperAdmin and unauthenticated (background) contexts bypass the filter.
- **Authorization:** The fallback policy requires an authenticated user. `Permission:*` policies come from a dynamic policy provider. Payroll, Accounts, Security, Finishing and Quality use role-list policies in `Program.cs:246-345`. `HrAccessFilter` adds a module `.read`/`.write` default for HR, Payroll, Attendance, Leave and Shift controllers lacking an explicit policy. Buyer Auditors are additionally constrained by `BuyerAuditorGuardMiddleware`.
- **Schema management:** EF `MigrateAsync` at startup, `EnsureCreated` (Finishing, Quality), raw DDL (`hr.Operations`, administrator tables, account approval), GORM AutoMigrate (PunchData).
- **Messaging:** Direct RabbitMQ publish with no outbox. Redis is used by ImportExport (Asynq job queue).
- **Audit:** `compliance.AuditEvents` (hash chain + trigger), `AdministratorEvent` (request log of mutations and failures), `AttendanceRecordHistory` and `PayrollRecordHistory` (EF hooks).
- **Deployment:** Windows services through WinSW (`deploy/windows/*`), and docker-compose for local infrastructure. No CI.

## Data lineage for an auditor report

```mermaid
sequenceDiagram
  participant A as Buyer Auditor
  participant G as Guard middleware
  participant C as ComplianceController
  participant S as AuditorScopeService
  participant R as ComplianceReportService
  participant D as ComplianceDataSource
  participant DB as HR/Attendance/Payroll DBs
  A->>G: GET /api/v1/compliance/auditor/payroll
  G->>C: allowed (GET + auditor prefix)
  C->>S: GetAccessAsync(user, company)
  S-->>C: union of active scopes ([] = all)
  C->>R: PayrollAsync(scope, y, m)
  R->>D: employees (current job/salary), days, payroll, leave, corrections
  D->>DB: AsNoTracking queries (live data)
  R-->>C: DTO + rule VersionsUsed (not persisted)
  C-->>A: JSON / export, audit event ReportView/Export
```
