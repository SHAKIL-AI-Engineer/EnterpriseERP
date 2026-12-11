# Rule Engine Design (design only)

Generalises the existing compliance engine **[existing]**: `RuleSet` → `RuleSetVersion` (Draft/Published/Retired, `ContentHash`, immutable after publish via `TR_RuleDefinitions_DraftOnly`) → `RuleDefinition` (`Kind` = evaluator name, `ParametersJson` validated by `RuleParameters`), evaluated by code-registered `IRuleEvaluator` classes in `ComplianceService.Application/Evaluators.cs`, producing `ComplianceFinding` with `Confidence` (Confirmed / Indicative / InsufficientData).

## 1. What changes

| Need | Existing | Change |
|---|---|---|
| Statuses Draft, Approved, Published, Retired | Draft, Published, Retired | Add `Approved` (second person) between Draft and Published |
| Rule applicability (module, mode, role, scope) | Company enablement only (`CompanyRuleSets`) | `RuleSetAssignments` (§4) |
| Priority and conflicts | None | `Priority` + explicit `ConflictPolicy` (§5) |
| Conditions | Implicit in evaluator parameters | Optional `RuleCondition` tree (typed, §3) that filters *which facts* a rule applies to |
| Actions | Every rule produces a finding | `RuleAction` (§3.3): Finding, Flag, Block workflow, Require approval, Notify |
| Buyer rules | Same tables, `Category = Buyer` | Separate buyer tables (Phase 2 ADR-002), same engine |
| Calculation profiles | `PayrollPolicyTemplate` rows (editable) | `CalculationProfile` → `CalculationProfileVersion` (immutable after publish) |
| CreatedBy / ApprovedBy / PublishedAt per rule | Version-level CreatedBy/PublishedBy; rule-level VerifiedBy | Kept at version level; each rule keeps `VerifiedBy` (existing) |

## 2. Model

```mermaid
classDiagram
  class RuleSet {
    Code
    Name
    Domain (Legal | Buyer | Audit | Access)
    OwnerModule
  }
  class RuleSetVersion {
    VersionNo
    Status (Draft|Approved|Published|Retired)
    EffectiveFrom
    EffectiveTo
    Priority
    ConflictPolicy
    ContentHash
    CreatedBy
    ApprovedBy
    PublishedBy
    PublishedAt
  }
  class RuleDefinition {
    Code
    Name
    Description
    Module
    FunctionCode (evaluator)
    ParametersJson
    Severity
    Priority
    Citation
    EffectiveFrom
    EffectiveTo
    IsEnabled
  }
  class RuleCondition {
    NodeJson (typed tree)
  }
  class RuleAction {
    ActionType
    ParametersJson
  }
  class RuleSetAssignment {
    ModeCode
    RoleId
    CompanyId
    FactoryId
    BuyerId
  }
  RuleSet "1" --> "*" RuleSetVersion
  RuleSetVersion "1" --> "*" RuleDefinition
  RuleDefinition "1" --> "0..1" RuleCondition
  RuleDefinition "1" --> "1..*" RuleAction
  RuleSet "1" --> "*" RuleSetAssignment
```

Each rule therefore carries: rule code, name, description, applicable module, applicable mode/role/scope (through its set's assignments), version number (its set version), effective from/to, priority, status (version status), created by, approved by, published at.

## 3. Typed conditions (no executable expressions)

### 3.1 Grammar

A condition is a JSON tree of nodes. Every node type, attribute and operator is in an allowlist compiled into the application. The stored JSON is validated against a JSON schema on save **and** again on load.

```json
{
  "all": [
    { "attr": "employee.factoryId", "op": "in", "value": { "ref": "scope.factoryIds" } },
    { "attr": "employee.gender", "op": "eq", "value": "F" },
    { "any": [
        { "attr": "day.isNightShift", "op": "eq", "value": true },
        { "attr": "day.outTimeLocal", "op": "gt", "value": "22:00" }
    ] }
  ]
}
```

| Element | Allowed values |
|---|---|
| Combinators | `all`, `any`, `not` (max depth 5, max 50 nodes) |
| Operators | `eq`, `ne`, `lt`, `le`, `gt`, `ge`, `in`, `notIn`, `between`, `isNull`, `isNotNull`, `before`, `after` |
| Attributes | Registered in `ConditionAttributeCatalog` with a type (string, int, decimal, bool, date, time, guid, list). Examples: `user.roles`, `user.mode`, `user.accessExpiresOn`, `scope.factoryIds`, `employee.factoryId`, `employee.gender`, `employee.ageYears`, `day.workedMinutes`, `day.overtimeMinutes`, `record.status`, `report.status`, `payrollRun.isFinalized` |
| Values | Literal of the attribute's type, or `{ "ref": "<attribute>" }` |

The evaluator is a small interpreter over this tree in C#. It compares typed values; it never concatenates strings into SQL, never calls `eval`, never loads assemblies.

### 3.2 Examples (the ones requested)

| Requirement | Where it lives | Condition / setting |
|---|---|---|
| If Role = Buyer Auditor, use Buyer Mode | `RoleModes` (default mode), not a condition | Role `Buyer Auditor` → allowed `[BUYER]`, default `BUYER` |
| If Role = Compliance Auditor, use Compliance Mode | `RoleModes` | `Compliance Auditor` → `[COMPLIANCE]` |
| If Role = Internal Manager, allow Real Management Mode | `RoleModes` | `Internal Manager` → `[REAL, SIMULATION]`, default `REAL` |
| If factory is not assigned, deny factory access | Built-in scope check (not configurable off) | Missing `UserFactoryAccess` → deny |
| If a user's access has expired, deny | Access condition | `{ "attr": "user.accessExpiresOn", "op": "before", "value": { "ref": "now.date" } }` → Deny |
| If a report is approved, prevent overwriting it | Built-in record-state rule + snapshot trigger | `report.status in [Approved, Finalized]` → deny `update` |
| If a record is finalised, require an approved correction workflow | Built-in record-state rule | `record.status = Finalized` → deny direct `update`; allow `correction.create` |

Built-in rules are listed in the effective-access preview so administrators can see them, but cannot disable them.

### 3.3 Actions

| ActionType | Effect | Where results go |
|---|---|---|
| `Finding` | Create a finding with severity and fact references | L2 (assessment tables) |
| `Flag` | Mark a row in an assessment result (no finding) | L2 |
| `RequireApproval` | Workflow needs an extra approval step | Workflow engine (L1 workflow state, not values) |
| `BlockAction` | Deny an action (access rules only) | PDP |
| `Notify` | Send a notification | NotificationService |

No action type can change an L1 value. There is deliberately no "set value", "replace", "cap" or "adjust" action for facts. Alternative values are only produced by **calculation profiles** in `SIMULATION` / `ALT_CALC`, into L3.

## 4. Assignment to mode, role and scope

`RuleSetAssignments (RuleSetId, ModeCode, RoleId NULL, CompanyId, FactoryId NULL, BuyerId NULL, IsEnabled, ValidFrom, ValidTo)`

- Replaces and extends `CompanyRuleSets` **[existing]** (migrated 1:1 with `ModeCode = COMPLIANCE`).
- A rule set is evaluated in a mode only if an assignment exists for that mode and the user's scope.
- Buyer rule sets are only assignable to `BUYER` (and `COMPLIANCE` for internal preparation), never to `REAL`.

## 5. Priority and conflicts

Two rules conflict when they evaluate the **same fact** (same `Kind` family, e.g. weekly overtime) with **different thresholds**, in the same evaluation.

| ConflictPolicy (per rule set version) | Behaviour |
|---|---|
| `ReportAll` (default for Compliance, Buyer, Audit) | Every applicable rule is evaluated; all findings are reported, each with its own rule code and version. The report shows "BLA: max 60 h/week — breached; Buyer X: max 56 h/week — breached". No rule silently wins. |
| `HighestPriority` | The rule with the highest `Priority` is evaluated; the others are reported as "superseded by rule Y" (visible, not hidden). Ties are a **configuration error**: the version cannot be published. |
| `MostRestrictive` | For numeric thresholds of the same family, the strictest applies; the others are listed as "less restrictive, not applied". |

Validation at **publish** time detects overlapping rules and forces the author to choose a policy or set distinct priorities. At evaluation time, an unresolved conflict produces an `InsufficientData`-style result "Conflicting rules — configuration error" instead of picking one.

Access conditions (`Domain = Access`) always use **deny-overrides**: if any applicable condition denies, the request is denied.

## 6. Evaluation pipeline

```mermaid
sequenceDiagram
  participant API as Assessment API
  participant PDP as Access Decision
  participant RS as Rule resolver
  participant FP as Fact Provider (read-only L1)
  participant FN as Function Registry
  participant L2 as Assessment store
  API->>PDP: authorise (mode, scope, permission .assess)
  API->>RS: rule set versions for mode + scope + period (Published, effective)
  RS-->>API: versions (+ conflict policy)
  API->>FP: facts as-of period (revision IDs)
  API->>FN: run evaluator functions (version-pinned)
  FN-->>API: findings + confidence
  API->>L2: insert assessment (input hash, rule versions, function versions)
```

## 7. Calculation profiles

`CalculationProfile` (Code, Name, Domain = Payroll | Attendance | Overtime) → `CalculationProfileVersion` (VersionNo, Status, `ParametersJson` validated against the profile's schema, `FunctionCode` + version, EffectiveFrom/To, ContentHash, Created/Approved/Published by).

- Existing `PayrollPolicyTemplate` rows become `CalculationProfileVersion` rows (`PolicyCode` → Code, `Version` → VersionNo). Their parameters (OT base, divisors, multipliers, absent base, allowances) already form a typed parameter set.
- A profile version has a **usage**: `Actual` (may be assigned to a company for real payroll) or `AnalysisOnly` (usable only in SIMULATION / ALT_CALC). An `AnalysisOnly` profile can never be assigned to `CompanyPayrollPolicyAssignment`.
- Assigning an `Actual` profile that does not use attendance requires `AttendanceBasis = NotAttendanceBased` output (no synthetic attendance).

## 8. Versioning guarantees

- Published rule set versions and profile versions are immutable (trigger). Change = new version.
- Assessments and snapshots store the version IDs and content hashes they used (Phase 2 version envelope). Publishing a new version never changes an existing assessment or snapshot (Scenario 6 in MULTI_MODE_DATA_FLOW.md).
