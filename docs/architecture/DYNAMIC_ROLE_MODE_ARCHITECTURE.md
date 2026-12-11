# Dynamic Role and Mode Architecture (design only)

Status: **Proposed**, awaiting approval. No application code, migrations or data were changed.
Builds on the Phase 1 audit (`docs/audit/*`) and Phase 2 design (`SYSTEM_ARCHITECTURE.md`, `SECURITY_AND_AUTHORIZATION.md`, `REPORT_SNAPSHOT_DESIGN.md`). **[existing]** means the code has it today (checked at commit `11aaa44` plus the working tree). **[new]** means proposed.

## 1. Goal in one paragraph

Every authorised user opens the **same Management Module**. What they see and can do is decided on the server by five things: their **roles**, their **active mode**, their **scope** (company, factory, work location, period), the **field policy**, and the **record state**. Modes never change stored data: they decide *which layer* of data a user reads (actual facts, derived assessments, simulations), *which actions* are possible, and *which rules and calculation profiles* are applied to produce derived results. The Administrator configures all of this through data, not code.

## 2. Gap analysis against the current repository

| Area | What exists **[existing]** | What must improve | What is missing |
|---|---|---|---|
| Roles and permissions | ASP.NET Identity roles (`AppRole`), `Permissions`, `RolePermissions`, role CRUD and permission assignment (`RolesController`, `PermissionsController`, `/administrator/permissions` page). `Permission:<code>` policies (`PermissionAuthorizationPolicyProvider`). | Many endpoints use **role-list** policies hard-coded in `Program.cs` (for example `PayrollReprocess`) instead of permission codes. Roles have no description, active flag or priority. | Role → company / factory binding, role priority, role-based dashboard. |
| Route and menu access | `RoutePermissions` table (module, route pattern, method, permission, menu flag) and `GET /auth/access-matrix`. | **The web app does not use it.** Routes are hard-coded in `web/lib/auth/access-config.ts` and the menu in `web/components/layout/data/sidebar-data.ts` (role names in code). | Server-driven navigation and dashboards. |
| Company isolation | `UserCompanyAccess`, `TenantMiddleware`, `TenantDbContext` query filters. | SuperAdmin bypasses filters. | Factory and work-location scope (Phase 2 adds `Factories`, `UserFactoryAccess`). |
| Read-only lock | `BuyerAuditorGuardMiddleware` + `AuditorRouteAllowList` (role-based, hard-coded routes). | Tied to one role name; a route list in code. | A general "read-only mode" enforced for every non-real mode. |
| Rules | Compliance `RuleSet` → `RuleSetVersion` (Draft/Published/Retired, ContentHash, immutable-after-publish trigger) → `RuleDefinition` (Kind + typed `ParametersJson`). 13 code-registered evaluators (`Evaluators.cs`: `DailyHoursMax`, `WeeklyOvertimeMax`, `MinimumWage`, …). | No Approved state, no rule priority or conflict policy, no module/mode applicability, Buyer rules share tables with Legal rules. | `RuleCondition`, `RuleAction`, role/mode assignment. |
| Calculation profiles | `PayrollPolicyTemplate` (PolicyCode, Version, Status, ComplianceMode, OT base/divisor/multiplier, absent base…) + `CompanyPayrollPolicyAssignment`. `PolicyResolver` maps them to `PayrollCalculationSettings`. | Templates are editable rows, not immutable versions. A template's `ComplianceMode` changes how **actual** payroll is calculated (§6). | Profiles usable for simulation without writing actual payroll. |
| Field visibility | None. Full DTOs are returned to anyone with the read permission. | — | Field catalogue, policies, server-side projection. |
| Modes | None as a concept. "Buyer view" is a separate page (`/compliance/auditor`). | — | Everything in this document. |
| Audit trail | Compliance hash-chained `AuditEvents`; `AdministratorAuditMiddleware` request log; EF history tables for attendance and payroll. | Generalise to AuditDB (Phase 2). | Mode-switch and policy-change events. |

### Reusable as-is
- Identity users and roles, `Permissions`, `RolePermissions`, permission policy provider.
- `RoutePermissions` and `access-matrix` (becomes the navigation source).
- The compliance evaluator pattern (allowlisted `Kind` + validated parameters) → foundation of the Function Registry and Condition Engine.
- `RuleSetVersion` publish/immutability pattern → applied to every versioned configuration.
- `PayrollCalculator` and `PolicyResolver` → used by both actual payroll and simulation, with different output targets.
- Management pages under `web/app/(root)/management/*` → one UI, rendered from the server-issued context.

### Security risks found while comparing
1. **Synthetic attendance in actual payroll (high).** With a NonCompliance policy, `PayrollHandlers.ProcessAsync` (line ~161) falls back to `SyntheticFullMonthAttendance` (30 present days, 0 absences, `IsApproved: true`) when no approved summary exists, and stores the result as real `EmployeePayrolls`. Any user or report reading payroll then sees attendance that never happened. See §6.
2. **Menu-only enforcement risk.** Frontend route rules are the only place some menus are restricted; the API relies on module `.read`/`.write` defaults (`HrAccessFilter`). A mode that is "read-only" only in the UI would not be read-only.
3. **Empty scope = everything** for auditor scopes (Phase 1 CB-01), and the scope-grant form says so. Must become deny.
4. **SuperAdmin bypass** of company filters and, since today's change, of account review. Mode design keeps SuperAdmin powerful in configuration but subject to field policy logging and mode rules for data.
5. **Role-name string checks** spread across backend and frontend (`"Buyer Auditor"`, `"SuperAdmin"`), so renaming or adding a role silently changes access.

## 3. Core concepts

| Concept | Meaning | Stored in |
|---|---|---|
| **Role** | A job function (HR Officer, Compliance Auditor, Buyer Auditor…). Grants permissions *per mode*. | AuthServiceDB `AspNetRoles` **[existing]** + `access.RoleProfiles` **[new]** |
| **Mode** | An operating context: REAL, AUDIT, COMPLIANCE, ALT_CALC, BUYER, SIMULATION. Decides data layer, default action set, rule sets and labelling. | `access.Modes` **[new]** |
| **Mode assignment** | Which roles (or, exceptionally, users) may use a mode, and the default mode. | `access.RoleModes`, `access.UserModeOverrides` **[new]** |
| **Permission** | `module.resource.action` code, e.g. `payroll.run.approve`. | `Permissions` **[existing]**, extended with `Category`, `IsSensitive` |
| **Mode permission** | A permission granted to a role *only while in a given mode*. | `access.RoleModePermissions` **[new]** (replaces direct `RolePermissions` use over time) |
| **Scope** | Company, factory, work location, period, report types, rule sets. | `UserCompanyAccess` **[existing]**, `UserFactoryAccess`, `ComplianceAccessScopes`, `BuyerAccessScopes` (Phase 2) |
| **Field policy** | Visible / Masked / Hidden per field, role and mode. | `access.FieldPolicies` |
| **Condition** | A typed, allowlisted predicate (e.g. *Role = Buyer Auditor AND scope expired → Deny*). | `access.AccessConditions` |
| **Function** | A code-registered, versioned capability (Calculate Overtime, Evaluate Buyer Rules…) that can be enabled per mode and role. | `access.FunctionCatalog`, `access.FunctionAssignments` |
| **Rule set / Calculation profile** | Versioned business rules and calculation parameters used by functions. | Domain databases (§5 of RULE_ENGINE_DESIGN) |

## 4. The six modes

| Mode code | Display name | Who | Data layers read | Writes allowed | Label on screen |
|---|---|---|---|---|---|
| `REAL` | Real Management | Internal managers, HR, payroll, attendance officers | L1 actual, L2 derived | L1 through business workflows (permission-controlled) | none |
| `AUDIT` | Audit | Internal / external audit users | L1 actual incl. revision history, L2 audit findings | L2 audit findings, evidence, comments only | "AUDIT VIEW – read-only records" |
| `COMPLIANCE` | Compliance | Compliance officers, managers, auditors | L1 actual, L2 compliance assessments | L2 assessments, findings, CAPs (by permission) | "COMPLIANCE VIEW" |
| `ALT_CALC` | Alternative Calculation (replaces the "Non-Compliance" label) | Authorised internal management only | L1 actual (input), L3 results | L3 only | "ALTERNATIVE CALCULATION – not actual records" on every value |
| `BUYER` | Buyer | Buyer Auditor users | L1 actual, scoped and field-filtered; L2 buyer assessments; snapshots | L2 buyer comments / requests only | "BUYER VIEW – read-only" |
| `SIMULATION` | Simulation | Authorised internal management | L1 actual (input), L3 results | L3 only | "SIMULATION" watermark |

Rules that hold for every mode:
- **No mode writes to L1 except `REAL`**, and in `REAL` only through the existing business commands (correction workflows, payroll runs…). Enforced in three places: the access decision (§7), the `ReadOnlyModeGuard` middleware (generalising `BuyerAuditorGuardMiddleware`), and database logins (L3 logins have no write grant on L1 tables).
- **L3 values are never shown in an L1 column.** API DTOs carry `dataLayer` per block, and the UI renders L3 in a separate, labelled column (see MULTI_MODE_DATA_FLOW.md §4).
- **`BUYER` and `AUDIT` can never read L3.** This is a hard rule in code, not a configurable option.
- Switching modes changes **nothing** in any database except an audit event and the session's active mode.

## 5. Architecture

```mermaid
flowchart TB
  subgraph Browser["Next.js — one Management Module"]
    UI["Pages, tables, forms rendered from SessionContext"]
    MS["Mode switcher (only allowed modes)"]
  end
  subgraph Host["Platform.Host"]
    AUTH["Auth: login, POST /auth/mode → re-issued token"]
    CTX["SessionContext builder: GET /auth/context"]
    PDP["Access Decision Service (PDP): RBAC + ABAC + conditions"]
    GUARD["ReadOnlyModeGuard middleware"]
    FP["Field Policy filter (JSON projection)"]
    MODS["HR, Attendance, Payroll APIs (L1)"]
    ASSESS["Assessment APIs: Compliance, Audit, Buyer (L2)"]
    SIM["Simulation / Alt-Calc API (L3)"]
    FR["Function Registry (code) + Rule engine"]
  end
  subgraph Data
    AUTHDB[("AuthServiceDB: access.* config")]
    L1[("HR / Attendance / Payroll / PunchData DBs — L1")]
    L2[("ComplianceServiceDB / BuyerServiceDB — L2")]
    L3[("AnalysisDB sim.* — L3")]
    AUD[("AuditDB")]
  end
  UI --> AUTH & CTX
  MS --> AUTH
  UI --> GUARD --> PDP
  PDP --> AUTHDB
  GUARD --> MODS & ASSESS & SIM
  MODS --> FP
  ASSESS --> FP
  SIM --> FP
  MODS --> L1
  ASSESS --> FR --> L2
  SIM --> FR --> L3
  FR -. "read-only login" .-> L1
  AUTH & PDP & SIM & ASSESS --> AUD
```

### How the active mode is carried (never trusted from the browser)

1. At login the server picks the **default mode** for the user (highest-priority role that has a default mode, see ADMIN_CONTROL_CENTER_DESIGN §3.3) and puts `amode` (mode code) and `amv` (mode-config version) claims into the **signed** access token.
2. To switch, the browser calls `POST /api/v1/auth/mode { "mode": "COMPLIANCE" }`. The server checks that the user is allowed that mode **now** (roles, user overrides, conditions, expiry), writes a `ModeSwitched` audit event, and returns a new access token. Nothing else changes.
3. Every request: the PDP reads `amode` from the validated token and **re-checks** that the mode is still allowed (cached ≤ 60 s, invalidated by the user's SecurityStamp). A request header or query parameter naming a mode is ignored.
4. Trade-off: a token per mode means a switch costs one round trip and leaves the previous token valid until expiry (≤ 30 min). Mitigation: the re-check in step 3, and the SecurityStamp bump on revocation. A server-side session table was considered; it needs sticky state the app does not have today.

## 6. NonCompliance payroll: what exists and what changes

**Current behaviour (traced):**
- `PayrollPolicyTemplate.ComplianceMode = "NonCompliance"` is seeded in three templates (`BDT_NONCOMPLIANCE_GROSS_OT_V1`, `…GROSS240_OT…`, `…FIXED_OT…`) with `RequireAttendanceApproval = false`.
- `PolicyResolver.ToSettings` maps that to `UseApprovedAttendanceOnly = false`.
- `PayrollHandlers.ProcessAsync` then uses the approved summary if it exists, otherwise `SalaryProcessingModeProfiles.SyntheticFullMonthAttendance` (all days present, `IsApproved: true`). The result is saved as the **actual** `EmployeePayroll` with `ProcessingMode = "NonCompliance"`.
- The enum value is also used by `SalaryProcessingModeProfiles.ForMode` (fixed 30 days, no absent/late deduction), by tests (`CalculationTests`, `PolicyTests`) and by the web type `SalaryProcessingMode`.
- `ComplianceDataSource` (Platform.Host) reads payroll lines without filtering `ProcessingMode`, so these rows can reach compliance and auditor reports.

**Target:**
- Two different things are currently mixed under one name. The design separates them:
  1. **A real pay basis that does not depend on attendance** (for example staff on fixed monthly salary). If this is how workers are actually paid, it stays in L1, but the line records `AttendanceBasis = NotAttendanceBased` with **NULL attendance counts**, never invented present days (Phase 2 ADR-014). Reports show "not attendance-based", not "30 days present".
  2. **Alternative calculations for internal analysis** (what pay would be under another profile). These move to `ALT_CALC` mode and L3. They never create `EmployeePayrolls` rows.
- `SyntheticFullMonthAttendance` is removed from production code paths. Missing attendance for an attendance-based profile fails the employee line, as `FullCompliance` already does.
- Which of the two meanings each existing company assignment has is a **business decision** recorded per company before migration (open question Q1 in MULTI_MODE_IMPLEMENTATION_ROADMAP.md).

## 7. Access decision (summary; detail in MODE_PERMISSION_MATRIX.md and RULE_ENGINE_DESIGN.md §6)

```mermaid
flowchart LR
  REQ["Request: user, token(amode), route, action, resource ids"] --> A{"Authenticated and token audience valid?"}
  A -- no --> D401[401]
  A -- yes --> B{"Mode still allowed for user?"}
  B -- no --> DENY[403 + audit]
  B -- yes --> C{"Mode allows this data layer and action kind?"}
  C -- no --> DENY
  C -- yes --> E{"Role-mode permission present?"}
  E -- no --> DENY
  E -- yes --> F{"Scope match: company, factory, location, period, expiry"}
  F -- no / empty --> DENY
  F -- yes --> G{"Access conditions (deny-overrides)"}
  G -- deny --> DENY
  G -- allow --> H{"Record state (finalised, locked, approved)"}
  H -- blocks action --> DENY
  H -- ok --> OK["Allow + obligations: field policy, row filter, label"]
```

Combining rule: **deny overrides**. Absence of an explicit allow is a deny. Empty scope is a deny.

## 8. Related documents

| Document | Covers |
|---|---|
| ADMIN_CONTROL_CENTER_DESIGN.md | Administrator screens and configuration workflow |
| RULE_ENGINE_DESIGN.md | Rule sets, versions, conditions, actions, conflicts, calculation profiles |
| FUNCTION_REGISTRY_DESIGN.md | Code-registered functions, assignment to modes and roles |
| MULTI_MODE_DATA_FLOW.md | L1/L2/L3 separation, the six scenarios, report labelling |
| FIELD_VISIBILITY_DESIGN.md | Field catalogue, policies, server-side projection |
| MODE_PERMISSION_MATRIX.md | Mode × capability and role × mode matrices |
| DYNAMIC_RULE_ENGINE_ERD.md | All new tables |
| MULTI_MODE_API_CONTRACT.md | Endpoints and sample payloads |
| MULTI_MODE_IMPLEMENTATION_ROADMAP.md | Order of work, tests, open questions |

## 9. Decisions (proposed ADR-016 … ADR-020)

- **ADR-016 — Mode is a signed token claim re-validated per request.** Not a header, not a browser setting. Alternatives: server session store (more state), header (forgeable).
- **ADR-017 — Buyer mode may browse live L1 facts read-only, but every report and export comes from a snapshot.** This relaxes Phase 2 ADR-010 ("auditors read snapshots only") for on-screen browsing because the requirement asks for the shared Management Module. Risk: what the buyer saw on screen is not frozen. Mitigation: every buyer page view is logged with the as-of time and source revision IDs, and anything taken away (export, print, PDF) is a finalised snapshot.
- **ADR-018 — "Non-Compliance" is renamed and split:** real non-attendance-based pay stays in L1 with honest labels; alternative calculations live in L3 under `ALT_CALC`.
- **ADR-019 — Conditions and functions are allowlisted and typed.** No SQL, JavaScript, C# or expression strings are stored or executed.
- **ADR-020 — L3 lives in a separate `AnalysisDB` with its own login.** Alternatives: tables in PayrollServiceDB (simpler, but the same login could write L1). The separate login makes "simulation cannot overwrite actual" a database guarantee, not only a code rule.
