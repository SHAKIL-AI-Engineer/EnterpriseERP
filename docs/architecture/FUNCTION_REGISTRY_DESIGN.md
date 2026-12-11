# Function Registry Design (design only)

## 1. Principle

A **function** is a capability implemented and tested **in code**, identified by a stable code and a semantic version. The Administrator can see, enable, disable and assign functions; the Administrator **cannot** create, upload or edit function logic. This keeps every number the system produces traceable to reviewed, version-controlled code (Phase 2 ADR-013: engine versions).

The existing compliance evaluators are already this pattern: `IRuleEvaluator` implementations with a `Kind` name, registered in `Evaluators.All` **[existing]**. The registry generalises it to every module.

## 2. Contract

```csharp
// Erp.BuildingBlocks.Functions [new]
public interface IErpFunction
{
    string Code { get; }            // "payroll.calculate-overtime"
    string Version { get; }         // "1.3.0" — bump on any output change (golden tests enforce it)
    FunctionCategory Category { get; } // Calculation | Assessment | Report | Validation | Access
    DataLayer Writes { get; }       // None | L2 | L3 — never L1 (L1 writes stay in business commands)
    Type ParametersSchema { get; }  // typed parameter record; validated before execution
    IReadOnlySet<string> AllowedModes { get; } // hard upper bound
}
```

At startup a `FunctionCatalogSync` writes one `FunctionCatalog` row per (Code, Version) with a SHA-256 of the assembly that implements it. Rows are never deleted; retired versions stay for reproducibility.

## 3. Catalogue (initial)

| Code | Category | Reuses | Writes | Allowed modes |
|---|---|---|---|---|
| `attendance.actual-working-minutes` | Calculation | `AttendanceProcessingService` minute calc **[existing]** → interval-based v2 (Phase 2) | None (pure) | all |
| `attendance.overtime` | Calculation | existing OT calc | None | all |
| `payroll.salary` | Calculation | `SalaryStructureCalculator` **[existing]** | None | REAL, SIMULATION, ALT_CALC |
| `payroll.calculate` | Calculation | `PayrollCalculator` **[existing]** | None (pure); the payroll *command* persists L1 in REAL; the simulation service persists L3 | REAL, SIMULATION, ALT_CALC |
| `compliance.evaluate-rules` | Assessment | `ComplianceEngine` + 13 evaluators **[existing]** | L2 | COMPLIANCE, AUDIT, REAL (read results) |
| `buyer.evaluate-rules` | Assessment | same engine, buyer rule tables | L2 | BUYER (read), COMPLIANCE (prepare) |
| `audit.generate-findings` | Assessment | new: revision anomalies (late corrections, self-approval attempts, supersede chains) | L2 | AUDIT |
| `report.buyer` | Report | `ReportComposer` **[existing]** + buyer templates | L2 snapshot | BUYER, COMPLIANCE |
| `report.compare-versions` | Report | snapshot compare (REPORT_SNAPSHOT_DESIGN §8) | None | all except ALT_CALC results to BUYER/AUDIT |
| `hr.validate-employee` | Validation | existing DTO validators | None | REAL |
| `access.check-scope` | Access | `IScopeResolver` (Phase 2) | None | all (system) |
| `simulation.run` | Calculation | orchestrates `payroll.calculate` / `attendance.overtime` with an AnalysisOnly or Actual profile version | L3 | SIMULATION, ALT_CALC |

## 4. Assignment

`FunctionAssignments (FunctionCode, ModeCode, RoleId NULL, IsEnabled, MaxVersion NULL, ValidFrom, ValidTo)` in the access policy version.

- A function can run only if: enabled globally, assigned to the active mode (and role, if given), the mode is in the function's hard `AllowedModes`, and the caller has the permission the endpoint requires.
- **Version pinning:** rule set versions and profile versions name the function version they were authored for. The registry runs the pinned version while it is still deployed; otherwise the assessment fails with "function version retired" rather than running a different version silently.
- Disabling a function hides its buttons and returns 403 from its endpoint; existing results stay readable.

## 5. Execution flow

```mermaid
sequenceDiagram
  participant UI
  participant API as Function endpoint
  participant PDP
  participant REG as FunctionRegistry
  participant F as IErpFunction impl
  participant AUD as Audit
  UI->>API: POST /functions/{code}/run {params, scope}
  API->>PDP: allow? (mode, role, permission, scope, function assignment)
  PDP-->>API: allow + obligations
  API->>REG: resolve(code, pinned version)
  REG-->>API: implementation
  API->>API: validate params against schema
  API->>F: execute (read-only L1 context)
  F-->>API: result (+ layer tag)
  API->>AUD: FunctionRun {code, version, paramsHash, inputHash, outputHash}
  API-->>UI: result with dataLayer + labels
```

## 6. Safety rules

- No `eval`, scripting engines, Roslyn compilation, dynamic SQL from configuration, plugin DLL loading or uploaded code.
- Functions receive a read-only fact context for L1 (DbContext with `QueryTrackingBehavior.NoTracking` on a read-only login). They cannot obtain a writable L1 context.
- Functions writing L3 receive only the `AnalysisDB` context.
- Execution limits: timeout per function (default 60 s), maximum rows per call, cancellation honoured.
- Golden tests: each function has fixed inputs and expected outputs; an output change without a version bump fails CI.
