# Multi-Mode Implementation Roadmap (design only — awaiting approval)

Builds on PHASE_2_IMPLEMENTATION_PLAN.md. Items marked **(P2-n)** are prerequisites already planned there. Every step is a small, reversible release using expand → backfill → switch → verify → contract (MIGRATION_AND_DEPLOYMENT_PLAN.md).

## 0. Prerequisites from Phase 2 that this design depends on

| Prerequisite | Why |
|---|---|
| T0: empty auditor scope = deny; Swagger/uploads locked | Mode scopes rely on "empty = deny" |
| P2-1: remove synthetic attendance from payroll | ALT_CALC split (§M1) |
| P2-3: `Factories`, assignment versions | Factory scope in every mode |
| P2-5: AuditDB, least-privilege logins | Mode-switch audit, L3 isolation by login |
| P2-9: snapshot service | Buyer and compliance exports |

## 1. Milestones

| # | Milestone | Depends on | Projects | DB changes | API | Frontend | Tests | Acceptance |
|---|---|---|---|---|---|---|---|---|
| M1 | **NonCompliance split** | P2-1 | PayrollService.*, Platform.Host/Compliance | `CalculationProfileVersion.Usage`; `EmployeePayrolls.AttendanceBasis` (P2) | Payroll process rejects missing attendance for attendance-based profiles | Policy page renames "Non-Compliance" to "Fixed salary (not attendance-based)" or moves it to Simulation, per Q1 | Synthetic attendance unreachable (architecture test); ComplianceDataSource excludes or labels NotAttendanceBased | No stored payroll line shows invented present days |
| M2 | **Access model foundation** | T0 | AuthService.*, Platform.Host | `access.Modes`, `RoleProfiles`, `UserRoleScopes`, `AccessPolicyVersions`, `RoleModes`, `RoleModePermissions`, `UserModeOverrides`; `Permissions` new columns; seed version 1 = today's behaviour | `GET /auth/context` | — (not yet used) | Seed reproduces current access exactly (snapshot test of every role's effective permissions before/after) | Zero behaviour change; context endpoint returns today's menus |
| M3 | **Mode in token + PDP + ReadOnlyModeGuard** | M2 | AuthService, Platform.Host, BuildingBlocks.CommonSecurity | `ModeSessionEvents` | `POST /auth/mode`; every request re-checks mode | Mode switcher in header; banner | Mode forgery, revocation, read-only writes → 403; L1 checksums unchanged across switches | `BuyerAuditorGuardMiddleware` replaced by the general guard with identical buyer behaviour |
| M4 | **Permission codes everywhere** | M2 | All module APIs | — | Role-list policies (`PayrollReprocess` …) → permission codes; analyser test | — | Generated cross-role endpoint matrix | Every endpoint has an explicit permission |
| M5 | **Field visibility** | M3 | BuildingBlocks (new `Erp.BuildingBlocks.Fields`), HR/Payroll/Attendance DTOs, ReportExport | `FieldCatalog`, `FieldPolicies` | Responses filtered; filter/sort guard | Columns/inputs from `context.fields` | Field leakage tests (API + export) | PII/bank/salary never leave the server for roles without the permission |
| M6 | **Server-driven navigation and dashboards** | M2, M5 | AuthService, web | `NavigationItems`, dashboard tables (seed from `sidebar-data.ts`) | `context.navigation` | Sidebar, route guard and proxy read from context; remove hard-coded role lists in `access-config.ts` and `role-redirect.ts` | Menu snapshot per role × mode | Changing a menu needs no code deploy |
| M7 | **Shared Management Module in AUDIT / COMPLIANCE / BUYER** | M3, M5, M6, P2-3, P2-6, P2-7 | web `management/*` pages, Attendance/Payroll/HR read APIs, Compliance & Buyer assessment APIs | — | `assessment` blocks in read endpoints; `/records/{r}/{id}/history` | Read-only rendering, assessment columns, history drawer | Scenarios 2–4 as end-to-end tests | Buyer, compliance and audit users use the same pages; no write control rendered or accepted |
| M8 | **Rule engine generalisation** | P2-6, P2-7 | ComplianceService, BuyerService | `RuleSetVersion` Approved/Priority/ConflictPolicy; `RuleCondition`, `RuleAction`, `RuleSetAssignments` (migrate `CompanyRuleSets`) | approve, assignments | Rule editor: condition builder, conflict report | Conflict detection; condition schema fuzz tests; published immutability | Scenario 6 passes |
| M9 | **Function registry** | M8 | new `Erp.BuildingBlocks.Functions`, engines | `FunctionCatalog`, `FunctionAssignments` | `/admin/functions`; function endpoints check assignment | Functions tab | Golden tests per function; disabled function → 403 | All calculations run through registered, versioned functions |
| M10 | **Simulation / ALT_CALC (L3)** | M1, M9, P2-5 | new Simulation module in Platform.Host; AnalysisDB | AnalysisDB `sim.*`, `app_analysis` login (no L1 write) | `/simulations*` | Scenario builder, compare view, watermark | `app_analysis` cannot write L1 (SQL test); BUYER/AUDIT → 403 on L3; no "apply" path | Scenario 5 passes |
| M11 | **Administrator control center** | M2–M10 | web `administrator/*`, AuthService admin APIs | — | `/admin/access/*` | Modes, Field visibility, Conditions, Functions, Navigation, Preview, Diff | Draft has no effect until publish; approval rules; self-grant blocked | Admin changes roles/modes/fields/conditions without code |
| M12 | **Hardening and test gate** | all | tests | — | — | Playwright: one test per scenario | Full MODE_PERMISSION_MATRIX §5 suite in CI | Suite green; staging rehearsal signed off |

Recommended order: **M1 → M2 → M3 → M4 → M5 → M6 → M7 → M8 → M9 → M10 → M11**, with M12 tests growing in every milestone. M4 can run in parallel with M3. M8/M9 can start once Phase 2 compliance and buyer separation (P2-6, P2-7) land.

## 2. Database changes summary

| Database | New | Changed | Destructive? |
|---|---|---|---|
| AuthServiceDB | `access.*` (13 tables) | `Permissions` + 4 nullable columns | No |
| ComplianceServiceDB | `RuleConditions`, `RuleActions`, `RuleSetAssignments` | `RuleSetVersions` + Approved status, Priority, ConflictPolicy, ApprovedBy; `RuleDefinitions` + Description, Module, Priority, FunctionVersion | No (`CompanyRuleSets` kept read-only until contract release) |
| BuyerServiceDB | same as compliance for buyer rules | — | No |
| PayrollServiceDB | `CalculationProfiles` | `PayrollPolicyTemplates` → versions (+Usage, ContentHash, ApprovedBy) | No |
| AnalysisDB (new) | `sim.SimulationScenarios`, `sim.SimulationResults` | — | No |
| AuditDB | — | new event types | No |

No existing column is dropped and no existing row is rewritten, except backfilling new nullable columns.

## 3. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Seeded access version differs from today's behaviour | Users lose or gain access on go-live | M2 effective-permission snapshot test before/after; ship with mode switching disabled first |
| Field filter misses a DTO | PII leak | Attribute required on every property of DTOs in HR/Payroll/Attendance (analyser); default-hidden for unmarked sensitive types |
| Buyer browsing live data (ADR-017) | Buyer sees data that changes later | View log with as-of and revision IDs; exports only from snapshots |
| Condition engine complexity | Misconfiguration denies everyone | Effective-access preview; publish requires preview run; previous version re-publish |
| Performance of PDP per request | Latency | Per-user decision cache keyed by policy version + SecurityStamp |
| NonCompliance business meaning unclear | Wrong migration of existing payroll | Q1 must be answered per company before M1 |

## 4. Open questions

1. **Q1 — What do the existing NonCompliance policy assignments mean for each company?** (a) Workers are actually paid a fixed salary regardless of attendance → stays in L1 as "not attendance-based", or (b) the runs were alternative calculations → existing rows are relabelled as historical alternative runs and future ones move to ALT_CALC. Which companies use which?
2. **Q2 — Buyer on-screen browsing of live data (ADR-017):** accept, or keep Phase 2's snapshot-only rule and show buyers only snapshot pages inside the shared module?
3. **Q3 — Can one user hold both an internal role and a compliance/audit role** (e.g. HR Admin who is also Compliance Officer)? The design allows it with separate modes; segregation of duties would forbid approving their own corrections in REAL and assessing them in COMPLIANCE.
4. **Q4 — Should SuperAdmin need a second reviewer for access changes that widen data visibility?** Today's change lets SuperAdmin approve accounts alone.
5. **Q5 — Mask for salary in Buyer mode:** band (e.g. 15k–20k), hidden, or visible? Some buyer programmes need exact wages to check minimum wage.
6. **Q6 — Retention of simulation scenarios:** default proposed 180 days, then purge.
7. **Q7 — Who is "Internal Auditor"?** A new role to create, or an existing one?

## 5. Files created by this design task

- `docs/architecture/DYNAMIC_ROLE_MODE_ARCHITECTURE.md`
- `docs/architecture/ADMIN_CONTROL_CENTER_DESIGN.md`
- `docs/architecture/RULE_ENGINE_DESIGN.md`
- `docs/architecture/FUNCTION_REGISTRY_DESIGN.md`
- `docs/architecture/MULTI_MODE_DATA_FLOW.md`
- `docs/architecture/FIELD_VISIBILITY_DESIGN.md`
- `docs/architecture/MODE_PERMISSION_MATRIX.md`
- `docs/architecture/DYNAMIC_RULE_ENGINE_ERD.md`
- `docs/architecture/MULTI_MODE_API_CONTRACT.md`
- `docs/architecture/MULTI_MODE_IMPLEMENTATION_ROADMAP.md`
