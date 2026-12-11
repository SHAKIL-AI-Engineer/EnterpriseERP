# System Architecture — Current and Target (Phase 2 design)

> **Status: DESIGN ONLY.** Nothing here is implemented unless it is marked **[existing]**. Evidence for every existing item is in `docs/audit/*`. Decisions are numbered ADR-nnn in [ARCHITECTURE_DECISION_RECORDS.md](ARCHITECTURE_DECISION_RECORDS.md).

Legend: **[existing]** is in the code today · **[improve]** means the existing item is kept and changed · **[new]** is proposed.

---

## 1. Current architecture (summary)

See [CURRENT_ARCHITECTURE.md](CURRENT_ARCHITECTURE.md) for the diagrams. Key facts:

- Production is a **modular monolith**: `Platform.Host` hosts Auth, Company, HR, Attendance, Shift, Leave, Payroll, Compliance, Finishing, Quality, Security and Accounts in one process, with **one SQL Server database per module**.
- Go services: PunchDataService (biometric), ImportExportService (Excel, Asynq/Redis) and NotificationService.
- Standalone .NET APIs for the merchandising and production chain, with RabbitMQ publish and consume and no outbox.
- One `sa` login for all databases. Startup auto-migrates.

## 2. Target architecture

### 2.1 Decision: keep the modular monolith and harden its boundaries (ADR-001)

We do **not** split HR, Attendance, Payroll, Compliance or Buyer into separate network services. The requirements (independence, isolation, integrity) are met by:

1. a separate **module** (assembly), **DbContext**, **database** and **SQL login** per bounded context;
2. a **read-only Fact Provider** contract as the only way Compliance and Buyer read operational data;
3. **separate authorization audiences and route groups** for internal, compliance and buyer users;
4. an **outbox** per database for events.

New network services would add latency, distributed transactions and deployment cost for a team of this size, with no integrity benefit that database permissions do not already give.

### 2.2 Component view

```mermaid
flowchart TB
  subgraph Clients
    IW["Internal web app<br/>Next.js (existing)"]
    BP["Buyer Portal<br/>Next.js route group /buyer-portal (new)"]
  end

  GW["API Gateway — YARP (existing, improve: per-audience routes, rate limits)"]

  subgraph PH["Platform.Host (existing modular monolith)"]
    direction TB
    AUTH["Auth module (existing, improve: UserType, audiences, scope claims)"]
    ORG["Company/Org module (existing, improve: Factory entity)"]
    HR["HR module (improve: assignment versions, EmployeeHistory)"]
    SHIFT["Shift module (existing, improve: policy versions)"]
    ATT["Attendance module (improve: revisions, intervals, corrections)"]
    PAY["Payroll module (improve: run versions, adjustment ledger, run snapshots)"]
    FACT["Fact Provider (new) — read-only, as-of-date queries over HR/ATT/PAY/Leave"]
    CMP["Compliance module (improve: Legal only, scopes, assessments, findings, CAP)"]
    BUY["Buyer module (new): organisations, auditors, scopes, rules, templates"]
    SNAP["Report Snapshot service (new) — generate, finalise, compare, render"]
    AUD["Audit module (new, from ComplianceAuditLog) — hash-chained AuditEvents"]
    VER["Version registries (new)"]
    OBX["Outbox relay (new, hosted service)"]
  end

  subgraph GoSvc["Go services (existing)"]
    PD["PunchDataService (improve: append-only, UTC, versioned SQL migrations)"]
    IE["ImportExportService (existing)"]
    NT["NotificationService (existing)"]
  end

  MQ[("RabbitMQ (existing)")]
  RD[("Redis (existing) — cache + Asynq only")]
  ANC[("External immutable anchor (new): WORM blob / separate host")]

  IW --> GW
  BP --> GW
  GW --> PH
  GW --> GoSvc
  PD -- "raw punches (read by ATT)" --> ATT
  HR & ATT & PAY --> FACT
  FACT --> CMP & BUY
  CMP & BUY & PAY --> SNAP
  AUTH & HR & ATT & PAY & CMP & BUY & SNAP --> AUD
  AUD -- hourly head hash --> ANC
  HR & ATT & PAY & CMP & BUY --> OBX --> MQ
  IE --> RD
```

### 2.3 Reuse / improve / separate

| Component | Verdict | Notes |
|---|---|---|
| Platform.Host | **Reuse** | It stays the single deployable for core HR, compliance and buyer work. |
| Gateway.Api (YARP) | **Improve** | Add the `/buyer-portal/api/*` route group mapped to buyer endpoints only, and per-audience rate limits. |
| AuthService module | **Improve** | One identity store (ADR-004). Add `UserType`, a separate token audience for buyers, scope claims (compliance and buyer), shorter buyer token lifetime, and mandatory 2FA for buyer and compliance roles. |
| CompanyService | **Improve** | Add `Factories` (ADR-006). Floor, Line, Section and Group already exist **[existing]**. |
| HRService | **Improve** | `EmployeeJobInfos` becomes the effective-dated assignment version store, plus `EmployeeHistory`. HR salary edits route to Payroll's salary of record (ADR-007). |
| AttendanceService | **Improve** | Add `AttendanceDailyRevisions`, `AttendanceWorkIntervals` and correction requests (reusing `AttendanceAdjustments` **[existing]**). Engine v2 runs behind a flag. |
| PayrollService | **Improve** | Run versioning, state machine, adjustment ledger, run snapshots, and an `AttendanceBasis` flag replacing synthetic attendance. |
| ComplianceService | **Improve and separate** | Legal rule sets only. Buyer rule sets move out. Add explicit scopes, assessments, findings, evidence and CAP. Own `ComplianceServiceDB` (CB-11). |
| Buyer module | **New (separate module and DB)** | `BuyerServiceDB`, its own permissions, endpoints and portal. |
| Fact Provider | **New (extracted)** | Replaces `Platform.Host/Compliance/ComplianceDataSource.cs` **[existing]**. Adds as-of-date semantics and runs under a `report_reader` SQL login. |
| Audit module | **New (extracted)** | Generalises `ComplianceAuditLog` **[existing]** into `AuditDB` with an external anchor. |
| PunchDataService (Go) | **Improve** | Append-only, UTC columns, versioned SQL migrations replacing AutoMigrate. |
| MicroserviceShells | **Leave untouched** | Not hosted. Remove only after owner confirmation (RA-06). |
| Standalone production APIs | **Out of scope** | Outbox adoption later. |

## 3. Frontend architecture

```mermaid
flowchart LR
  subgraph Next["web/ (Next.js 16, existing)"]
    P["proxy.ts (existing): JWT check, route rules"]
    A["(root)/* internal app (existing)"]
    C["(root)/compliance/* (existing, improve)"]
    B["(buyer)/buyer-portal/* (new) — own layout, no internal nav"]
  end
  P --> A & C & B
  A -- "/api/v1/*" --> GW[Gateway]
  C -- "/api/v1/compliance/*" --> GW
  B -- "/api/v1/buyer-portal/*" --> GW
```

- **Route groups:** the Buyer Portal is a separate Next.js route group with its own layout, navigation and login page (`/buyer-portal/login`). It is served from the same build, so no new deployable is needed (ADR-005).
- **Gating:** `proxy.ts` / `access-config.ts` **[existing]** keep doing UX gating only. The API is the authority (SECURITY_AND_AUTHORIZATION §API authorization).
- **Token storage:** move to an HttpOnly, Secure, SameSite=Strict cookie set by the backend, with the token never readable by JS. The current `token` cookie handling should be verified in Phase 3.
- **Downloads:** exports are fetched through short-lived signed download tokens (REPORT_SNAPSHOT_DESIGN §Download security), never by public URL.

## 4. Backend service architecture

Each module keeps the existing layering **[existing]**: `*.Api` (controllers) → `*.Application` (MediatR handlers, validators) → `*.Domain` (entities) → `*.Infrastructure` (EF Core, SQL Server).

New cross-cutting building blocks (in `backend/BuildingBlocks`):

| Block | Purpose |
|---|---|
| `Erp.BuildingBlocks.Integrity` (new) | `IAppendOnly` / `IRevisioned` markers, `AppendOnlySaveChangesInterceptor`, `BulkWriteGuardInterceptor` (blocks `ExecuteUpdate`/`ExecuteDelete` on protected sets), and canonical JSON and hash helpers. |
| `Erp.BuildingBlocks.Outbox` (new) | `OutboxMessage` entity, a SaveChanges interceptor that writes the outbox row in the same transaction, a relay hosted service and an inbox dedupe. |
| `Erp.BuildingBlocks.Versioning` (new) | `IEngineVersion` and the version-stamp value object used by revisions, runs and snapshots. |
| `Erp.BuildingBlocks.Audit` (new) | Moves `ComplianceAuditLog` (hash chain, app lock) **[existing]** here, parameterised by the DbContext. |

## 5. API Gateway

- Keep YARP **[existing]**. Routes:
  - `/api/v1/*` → Platform.Host (internal audience).
  - `/api/v1/compliance/*` → Platform.Host (requires a compliance scope claim).
  - `/api/v1/buyer-portal/*` → Platform.Host buyer endpoints only (audience `Erp.BuyerPortal`).
  - `/api/v1/punch-data/*`, `/api/v1/import-export/*` → Go services (internal audience only).
- The gateway is **not** the authorization authority (no claims logic in YARP). It adds rate limiting, request size limits and forwarded headers. Each API validates the token audience.

## 6. Authentication and authorization

See [SECURITY_AND_AUTHORIZATION.md](SECURITY_AND_AUTHORIZATION.md). Summary:

- One ASP.NET Identity store **[existing]**, with `UserType ∈ {Internal, BuyerAuditor, Service}`.
- JWT audiences: `Erp.Platform` (internal, existing audience string) and `Erp.BuyerPortal` (new). Every API declares which audiences it accepts.
- Permission policies (`Permission:*`) **[existing]** stay the RBAC mechanism. Role-list policies in `Program.cs` migrate to permission codes.
- Scope enforcement (company → factory → work location, plus buyer and compliance scopes) happens in a single `IScopeResolver` used by the Fact Provider, Snapshot service and controllers.

## 7. Database ownership

```mermaid
flowchart LR
  subgraph SQL["SQL Server instance"]
    AuthDB[(AuthServiceDB)]:::own
    CompanyDB[(CompanyServiceDB)]:::own
    HRDB[(HRServiceDB)]:::own
    ShiftDB[(ShiftServiceDB)]:::own
    AttDB[(AttendanceServiceDB)]:::own
    PunchDB[(PunchDataDB)]:::own
    LeaveDB[(LeaveServiceDB)]:::own
    PayDB[(PayrollServiceDB)]:::own
    CmpDB[(ComplianceServiceDB — new, from compliance schema)]:::new
    BuyDB[(BuyerServiceDB — new)]:::new
    AudDB[(AuditDB — new: audit + ver schemas)]:::new
  end
  classDef own fill:#eef,stroke:#669
  classDef new fill:#efe,stroke:#393
```

| Database | Owner module | Writers (SQL login) | Readers |
|---|---|---|---|
| PunchDataDB | PunchData | `app_punch` (INSERT only on raw punches) | `app_attendance` (SELECT), `report_reader` |
| AttendanceServiceDB | Attendance | `app_attendance` | `report_reader`, `app_payroll` (SELECT on approved summary view) |
| HRServiceDB | HR | `app_hr` | `report_reader`, others via in-process clients |
| PayrollServiceDB | Payroll | `app_payroll` | `report_reader` |
| ComplianceServiceDB | Compliance | `app_compliance` | — |
| BuyerServiceDB | Buyer | `app_buyer` | — |
| AuditDB | Audit | `app_audit` (INSERT only) | `audit_reader` |

**Rule:** No module writes another module's database. Today's in-process cross-module **reads** stay, but they go through the Fact Provider under `report_reader`, a SQL login with SELECT on whitelisted views only (ADR-003).

## 8. Event-driven communication

- **[existing]** RabbitMQ topic exchanges and direct publish.
- **[new]** Transactional outbox per database: `OutboxMessages(Id, OccurredAtUtc, Type, PayloadJson, CorrelationId, PublishedAtUtc, Attempts)`, written by an interceptor in the same transaction. The relay publishes with publisher confirms. Consumers record `InboxMessages(MessageId PK, ConsumedAtUtc)`.
- Events used by this design: `PunchIngested`, `AttendanceRevisionApproved`, `AttendanceMonthApproved`, `SalaryRevisionApproved`, `AssignmentVersionCreated`, `PayrollRunFinalized`, `PayrollRunSuperseded`, `RuleVersionPublished`, `SnapshotFinalized`, `ScopeGranted/Revoked`.
- **Audit events do not depend on RabbitMQ.** The Audit module is in-process: modules write to their outbox, and the relay delivers to the Audit writer in-process first, then to RabbitMQ. A broker outage cannot lose audit records (ADR-009).

## 9. Reporting architecture

```mermaid
flowchart LR
  OPS[(Operational DBs)] -->|report_reader views, as-of| FP[Fact Provider]
  FP --> ENG["Engines: Compliance (Legal), Buyer"]
  ENG --> SNAP["Snapshot service: canonical JSON, input/output hash, version envelope"]
  SNAP --> ST[("Compliance/BuyerReportSnapshots (append-only)")]
  ST --> RENDER["Renderer: PDF/Excel (existing ReportExport block)"]
  RENDER --> DL["Signed short-lived download"]
  ST --> CMPR[Compare service]
```

- **Live views** (pre-audit dashboard) stay possible for internal compliance users. They are marked "Live — not a record".
- **Anything given to a buyer or used as evidence is a snapshot.** Auditors can only read snapshots (ADR-010).
- Rendering uses `Erp.BuildingBlocks.ReportExport` **[existing]**.

## 10. Audit architecture

Layered, from the inside out (DATA_INTEGRITY_DESIGN §10):

1. Domain history rows (before/after JSON, reason, actor, revision). **[existing]** for attendance and payroll, extended to HR, salary and assignments.
2. SQL Server **temporal tables** on mutable operational tables, which catch every write path.
3. Append-only **AuditEvents** (hash chain), generalised from compliance **[existing]**.
4. **Least-privilege logins** so the app cannot disable triggers or alter history.
5. A **verification job** writing `IntegrityVerificationLogs`.
6. An **external anchor** of the hash-chain head.

## 11. Deployment architecture

```mermaid
flowchart LR
  DEV[Developer] --> CI["CI (new): build, test, ef has-pending-model-changes, secret scan, idempotent SQL scripts as artefacts"]
  CI --> ART[Versioned artefact zip + migration scripts + SHA]
  ART --> STG["Staging Windows host: restore prod backup → apply scripts → verification suite"]
  STG -->|sign-off| PRD["Production Windows host (WinSW services, existing)"]
  PRD --> BK["Pre-deploy full backup + verify (existing BACKUP ... WITH CHECKSUM)"]
```

- Keep the WinSW-based Windows deployment **[existing]** (`deploy/windows/*`).
- `PlatformHost:SkipServiceDatabaseMigrations` defaults to `true` in Production. `migrate.ps1` **[existing]** applies reviewed scripts with the `migrator_*` logins.
- Secrets come from environment or DPAPI-protected config on the host, never from tracked files.
- The build stamps `InformationalVersion = semver+gitsha`, which is exposed on `/health` and in snapshots.
