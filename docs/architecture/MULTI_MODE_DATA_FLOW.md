# Multi-Mode Data Flow (design only)

## 1. Three layers

| Layer | Contents | Databases | Who writes | Write path |
|---|---|---|---|---|
| **L1 Actual source** | Raw punches, employee history, salary history, assignment versions, attendance revisions, payroll runs and lines, adjustments | PunchDataDB, HRServiceDB, AttendanceServiceDB, PayrollServiceDB **[existing]** | `REAL` mode only, through business commands and approval workflows | Existing APIs, plus Phase 2 revision/correction workflows |
| **L2 Derived assessment** | Compliance assessments and findings, audit findings, buyer assessments, rule results, CAPs, evidence, report snapshots | ComplianceServiceDB, BuyerServiceDB (Phase 2) | Assessment functions; COMPLIANCE / AUDIT / BUYER users for comments, findings, CAPs | Assessment APIs; rows reference L1 revision IDs and rule versions |
| **L3 Simulation / alternative** | Simulation scenarios, alternative calculation runs, comparisons, forecasts | **AnalysisDB** `sim` schema **[new]** | `simulation.run` function only | Simulation API; login `app_analysis` has SELECT on L1 views and no write on L1 |

```mermaid
flowchart LR
  subgraph L1["L1 — Actual (source of truth)"]
    P[Raw punches] --> A[Attendance revisions]
    H[Employee / salary / assignment versions] --> PR[Payroll runs + lines]
    A --> PR
  end
  subgraph L2["L2 — Derived (references L1)"]
    CA[Compliance assessments] --- F[Findings]
    BA[Buyer assessments]
    AF[Audit findings]
    S[Finalised snapshots]
  end
  subgraph L3["L3 — Simulation (isolated)"]
    SC[Scenarios] --> SR[Simulated results]
    SR --> CMP[Comparison vs actual]
  end
  L1 -- "read-only Fact Provider (as-of)" --> L2
  L1 -- "read-only, app_analysis login" --> L3
  L2 -. "never writes" .-x L1
  L3 -. "never writes" .-x L1
  L3 -. "never readable" .-x BUY["BUYER / AUDIT modes"]
```

Guarantees, each enforced in two places:

| Guarantee | Code enforcement | Database enforcement |
|---|---|---|
| Mode switch changes no data | `POST /auth/mode` only issues a token and writes an audit event | — |
| Only REAL writes L1 | `ReadOnlyModeGuard` rejects non-GET on L1 routes unless mode = REAL; PDP checks mode-permission | L1 tables granted only to `app_*` service logins used by L1 commands (Phase 2 §5.8) |
| L3 never written into L1 | Simulation service has no L1 write repository | `app_analysis` has no INSERT/UPDATE/DELETE on any L1 DB |
| L3 never shown to BUYER / AUDIT | Hard rule in PDP; L3 endpoints reject those modes | `buyer_reader` / audit logins have no access to AnalysisDB |
| L2 references exact facts | Assessment rows store revision IDs, rule version IDs, function versions, input hash | FKs within L2; cross-DB references checked by the verification job |
| Finalised L2 snapshots never change | Snapshot service creates revisions | Trigger (REPORT_SNAPSHOT_DESIGN §1) |

## 2. Request flow for a shared page

The employee attendance page `/management/attendance/...` **[existing page]** in each mode:

```mermaid
sequenceDiagram
  participant B as Browser (same page in every mode)
  participant G as ReadOnlyModeGuard + PDP
  participant API as Attendance API
  participant L1 as AttendanceServiceDB
  participant L2 as Assessment store
  participant FP as Field policy filter
  B->>G: GET /api/v1/attendance/daily?factory=F1&month=2026-11 (token amode=X)
  G->>G: mode X allowed? permission attendance.daily.read in mode X? factory F1 in scope?
  G->>API: allowed + obligations (row filter, field policy, labels)
  API->>L1: query actual revisions (scoped)
  alt mode in COMPLIANCE, BUYER, AUDIT
    API->>L2: latest published assessment for same period/scope
  end
  API->>FP: project DTO (hide / mask fields)
  FP-->>B: { actual: [...], assessment: {...}, meta: {mode, dataLayers, ruleVersions, asOf} }
```

The **actual** block is identical in every mode for the rows and fields the user may see. Modes add blocks (assessment, simulation); they never change the actual block.

## 3. The six scenarios

### Scenario 1 — Real Management user
1. Login as HR Manager. Roles: `HR Manager`. Default mode `REAL`.
2. `GET /auth/context` returns menu: Employees, Attendance, Payroll, Salary, Factory, Reports, Approvals; actions: create/update/approve per permission; fields: all visible except bank account masked (role lacks `field.bank.view`).
3. Opens November payroll: sees actual lines (L1). Approves a correction request through the existing workflow, which creates a new attendance revision (L1) and an audit event.

### Scenario 2 — Buyer Auditor
1. Login as `buyer` (role `Buyer Auditor`, buyer org "Buyer X", scope: Factory F1, Oct–Dec 2026, rule set `BUYERX-COC v2`, report types AttendanceSummary, Overtime, Payroll).
2. Mode `BUYER` (only allowed mode). Same Management Module shell; menu shows Attendance, Overtime, Payroll (read-only), Buyer Assessments, Snapshots & Exports. No HR editing, no approvals, no Simulation.
3. Attendance page: actual worked and OT hours for F1 employees; NID, mobile, bank hidden; name and employee code visible (field policy); salary shown as wage band if the buyer template says so. A side column "Buyer X CoC v2 assessment" shows e.g. *Weekly OT 18 h — exceeds buyer limit 12 h (Finding B-1042)*.
4. Export → creates a finalised snapshot (L2) and a one-time download token; logged.
5. A request to `PUT /api/v1/attendance/...` returns 403 (mode BUYER, read-only guard) and an AccessDenied audit event.

### Scenario 3 — Compliance Auditor
1. Role `Compliance Auditor`, mode `COMPLIANCE`, scope Factory F1 + F2.
2. Same pages; the assessment block uses Legal rule sets assigned to `COMPLIANCE` (e.g. `BLA v3`). Findings link to CAPs. Actual figures unchanged.
3. Can run `compliance.evaluate-rules` for a period (creates an L2 assessment), cannot edit attendance.

### Scenario 4 — Audit user
1. Role `Internal Auditor`, mode `AUDIT`.
2. Each attendance day shows a "History" action listing every revision (who, when, why, approved by, source punches) from `AttendanceDailyRevisions` and audit events. Payroll shows supersede chains and adjustment ledger entries.
3. `audit.generate-findings` flags e.g. corrections approved after payroll finalisation, or many corrections by one approver. Findings and evidence are L2; operational records are read-only.

### Scenario 5 — Simulation
1. Payroll Manager (roles allow `REAL`, `SIMULATION`) switches mode with reason "Evaluate OT cap proposal". Banner turns to **SIMULATION**.
2. Creates scenario: November 2026, Factory F1, profile `OT-CAP-2H v1` (AnalysisOnly).
3. `simulation.run` reads actual L1 attendance (as-of now), calculates with the alternative profile, stores results in `sim.SimulationResults`.
4. Comparison screen: columns *Actual OT hours (L1)* | *Simulated OT hours (SIMULATION)* | *Difference*. Every simulated cell carries the watermark; export is a PDF stamped "SIMULATION — not actual records" and is not a snapshot.
5. There is no "apply" button. To change real pay, the manager must change the real policy assignment through the normal REAL-mode workflow, which applies only to future runs.

### Scenario 6 — New rule version
1. Admin drafts `BLA v4` (weekly OT max changes), a second admin approves, publish with `EffectiveFrom = 2027-01-01`, assigned to mode `COMPLIANCE` for role `Compliance Auditor`.
2. Existing snapshot `CS-2026-11-F1 rev 1` still references `BLA v3` and opens byte-for-byte unchanged.
3. A new assessment for December 2026 uses `BLA v3` (effective in that period); January 2027 uses `BLA v4`. Regenerating November creates `rev 2` only if someone requests it; compare shows "policy BLA v3 → v4".

## 4. Labelling rules for screens and reports

| Value kind | Column header example | Visual rule |
|---|---|---|
| Actual (L1) | `Actual OT Hours` | Normal |
| Derived assessment (L2) | `Compliance assessment (BLA v3)`, `Buyer assessment (Buyer X CoC v2)` | Tinted column, rule set and version in header |
| Simulation / alternative (L3) | `SIMULATION: OT Hours (OT-CAP-2H v1)` | Watermark, distinct colour, never in a column named "Actual" |

Every report header contains: report type, actual / derived / simulation sections, rule set + version, calculation profile + version, period (Asia/Dhaka dates), factory, generated by, generated at (UTC and Asia/Dhaka), snapshot ID (or "Not a snapshot — SIMULATION").

Example row:

| Employee | Actual OT Hours | Compliance (BLA v3) | Buyer (Buyer X CoC v2) | SIMULATION: OT-CAP-2H v1 |
|---|---|---|---|---|
| E-1023 | 4.0 (daily) | Within limit | Exceeds 2 h/day buyer limit (B-1042) | 2.0 — simulated, not paid |

The SIMULATION column appears only for users in SIMULATION / ALT_CALC mode; it is never in buyer or audit exports.
