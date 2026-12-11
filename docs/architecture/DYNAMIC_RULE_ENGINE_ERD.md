# Dynamic Rule Engine and Access ERD (design only)

**E** existing table · **E+** existing with new columns · **N** new. Cross-database links are logical (no SQL FK), checked by the verification job. Entities from ENTERPRISE_ERP_ERD.md (Factories, BuyerAccessScopes, snapshots…) are referenced, not redefined.

## 1. Access configuration (AuthServiceDB, schema `access`)

```mermaid
erDiagram
  APP_ROLE ||--|| ROLE_PROFILE : "profile"
  APP_USER ||--o{ USER_ROLE_SCOPE : "role in company/factory"
  APP_ROLE ||--o{ USER_ROLE_SCOPE : ""
  ACCESS_POLICY_VERSION ||--o{ ROLE_MODE : contains
  ACCESS_POLICY_VERSION ||--o{ ROLE_MODE_PERMISSION : contains
  ACCESS_POLICY_VERSION ||--o{ FIELD_POLICY : contains
  ACCESS_POLICY_VERSION ||--o{ ACCESS_CONDITION : contains
  ACCESS_POLICY_VERSION ||--o{ FUNCTION_ASSIGNMENT : contains
  ACCESS_POLICY_VERSION ||--o{ NAVIGATION_ITEM : contains
  ACCESS_POLICY_VERSION |o--o| ACCESS_POLICY_VERSION : supersedes
  MODE ||--o{ ROLE_MODE : ""
  APP_ROLE ||--o{ ROLE_MODE : ""
  ROLE_MODE ||--o{ ROLE_MODE_PERMISSION : grants
  PERMISSION ||--o{ ROLE_MODE_PERMISSION : ""
  APP_USER ||--o{ USER_MODE_OVERRIDE : ""
  MODE ||--o{ USER_MODE_OVERRIDE : ""
  FIELD_CATALOG ||--o{ FIELD_POLICY : ""
  FUNCTION_CATALOG ||--o{ FUNCTION_ASSIGNMENT : ""
  PERMISSION ||--o{ ROUTE_PERMISSION : "protects"
  CONDITION_ATTRIBUTE ||--o{ ACCESS_CONDITION : "used by"
  APP_USER ||--o{ MODE_SESSION_EVENT : switches

  APP_ROLE {
    uuid Id PK "E AspNetRoles"
    string Name
  }
  ROLE_PROFILE {
    uuid RoleId PK "N"
    string DisplayName
    string Category
    bool IsActive
    int Priority
    string DefaultModeCode
    string DashboardCode
    bool RequiresTwoFactor
    bool IsSystem
  }
  APP_USER {
    uuid Id PK "E AspNetUsers"
  }
  USER_ROLE_SCOPE {
    uuid Id PK "N"
    uuid UserId FK
    uuid RoleId FK
    uuid CompanyId
    uuid FactoryId "NULL only with allFactories grant"
    date ValidFrom
    date ValidTo
  }
  PERMISSION {
    uuid Id PK "E+"
    string Code
    string Module "N col"
    string Action "N col"
    bool IsSensitive "N col"
    string AllowedModesJson "N col, code upper bound"
  }
  ROUTE_PERMISSION {
    uuid Id PK "E now used for navigation"
    string RoutePattern
    string PermissionCode
  }
  MODE {
    string Code PK "N REAL AUDIT COMPLIANCE ALT_CALC BUYER SIMULATION"
    string DisplayName
    bool IsEnabled
    string BannerText
    bool RequiresReason
    int MaxSessionMinutes
  }
  ACCESS_POLICY_VERSION {
    uuid Id PK "N"
    int VersionNo
    string Status "Draft Approved Published Superseded"
    string ContentHash
    uuid CreatedBy
    uuid ApprovedBy
    datetime PublishedAtUtc
  }
  ROLE_MODE {
    uuid Id PK "N"
    uuid PolicyVersionId FK
    uuid RoleId FK
    string ModeCode FK
    bool IsDefault
  }
  ROLE_MODE_PERMISSION {
    uuid Id PK "N"
    uuid RoleModeId FK
    uuid PermissionId FK
  }
  USER_MODE_OVERRIDE {
    uuid Id PK "N"
    uuid UserId FK
    string ModeCode FK
    string Effect "Allow or Deny"
    date ValidTo
    string Reason
  }
  FIELD_CATALOG {
    string FieldCode PK "N synced from code"
    string Resource
    string Classification
    string DefaultVisibility
  }
  FIELD_POLICY {
    uuid Id PK "N"
    uuid PolicyVersionId FK
    uuid RoleId
    string ModeCode
    string FieldCode FK
    string Visibility
    string MaskStrategy
  }
  CONDITION_ATTRIBUTE {
    string AttrCode PK "N allowlist"
    string DataType
  }
  ACCESS_CONDITION {
    uuid Id PK "N"
    uuid PolicyVersionId FK
    string Code
    string ModeCode
    uuid RoleId
    string Resource
    string Action
    string NodeJson "typed tree"
    string Effect "Deny or Allow"
    int Priority
  }
  FUNCTION_CATALOG {
    string Code PK "N synced from code"
    string Version PK
    string Category
    string Writes "None L2 L3"
    string AssemblySha256
  }
  FUNCTION_ASSIGNMENT {
    uuid Id PK "N"
    uuid PolicyVersionId FK
    string FunctionCode FK
    string ModeCode
    uuid RoleId
    bool IsEnabled
  }
  NAVIGATION_ITEM {
    uuid Id PK "N"
    uuid PolicyVersionId FK
    string Code
    string ParentCode
    string Route
    string RequiredPermission
    string AllowedModesJson
    int SortOrder
  }
  MODE_SESSION_EVENT {
    bigint Id PK "N also written to AuditEvents"
    uuid UserId FK
    string FromMode
    string ToMode
    string Reason
    datetime AtUtc
  }
```

## 2. Rules and calculation profiles (domain databases)

```mermaid
erDiagram
  RULE_SET ||--|{ RULE_SET_VERSION : versions
  RULE_SET_VERSION ||--o{ RULE_DEFINITION : rules
  RULE_DEFINITION ||--o| RULE_CONDITION : "applies when"
  RULE_DEFINITION ||--|{ RULE_ACTION : "produces"
  RULE_SET ||--o{ RULE_SET_ASSIGNMENT : "assigned to"
  CALCULATION_PROFILE ||--|{ CALCULATION_PROFILE_VERSION : versions
  CALCULATION_PROFILE_VERSION ||--o{ COMPANY_PROFILE_ASSIGNMENT : "actual use"
  CALCULATION_PROFILE_VERSION ||--o{ SIMULATION_SCENARIO : "analysis use"
  SIMULATION_SCENARIO ||--o{ SIMULATION_RESULT : results

  RULE_SET {
    uuid Id PK "E+ ComplianceServiceDB (buyer copy in BuyerServiceDB)"
    string Code
    string Domain "N col Legal Buyer Audit"
    string OwnerModule "N col"
  }
  RULE_SET_VERSION {
    uuid Id PK "E+"
    int VersionNo
    string Status "E+ adds Approved"
    date EffectiveFrom
    date EffectiveTo
    int Priority "N col"
    string ConflictPolicy "N col"
    string ContentHash
    string CreatedBy
    string ApprovedBy "N col"
    string PublishedBy
    datetime PublishedAt
  }
  RULE_DEFINITION {
    uuid Id PK "E+"
    string Code
    string Name
    string Description "N col"
    string Module "N col"
    string Kind "function code"
    string FunctionVersion "N col"
    string ParametersJson
    string Severity
    int Priority "N col"
    date EffectiveFrom
    date EffectiveTo
    bool IsEnabled
  }
  RULE_CONDITION {
    uuid RuleDefinitionId PK "N"
    string NodeJson "typed tree"
  }
  RULE_ACTION {
    uuid Id PK "N"
    uuid RuleDefinitionId FK
    string ActionType "Finding Flag RequireApproval Notify"
    string ParametersJson
  }
  RULE_SET_ASSIGNMENT {
    uuid Id PK "N replaces CompanyRuleSets"
    uuid RuleSetId FK
    string ModeCode
    uuid RoleId
    uuid CompanyId
    uuid FactoryId
    uuid BuyerId
    bool IsEnabled
  }
  CALCULATION_PROFILE {
    uuid Id PK "N PayrollServiceDB"
    string Code "from PolicyCode"
    string Domain
  }
  CALCULATION_PROFILE_VERSION {
    uuid Id PK "E+ evolves PayrollPolicyTemplates"
    int VersionNo
    string Status
    string Usage "Actual or AnalysisOnly"
    string ParametersJson
    string FunctionCode
    string FunctionVersion
    string ContentHash
    uuid ApprovedBy
  }
  COMPANY_PROFILE_ASSIGNMENT {
    uuid Id PK "E CompanyPayrollPolicyAssignments"
    uuid CompanyId
    uuid PolicyTemplateId FK
    date EffectiveFrom
  }
  SIMULATION_SCENARIO {
    uuid Id PK "N AnalysisDB sim"
    string Name
    string ModeCode "SIMULATION or ALT_CALC"
    uuid CompanyId
    string FactoryIdsJson
    date PeriodFrom
    date PeriodTo
    uuid ProfileVersionId
    string SourceCheckpointJson
    uuid CreatedBy
    datetime CreatedAtUtc
  }
  SIMULATION_RESULT {
    bigint Id PK "N AnalysisDB sim"
    uuid ScenarioId FK
    uuid EmployeeId
    string MetricCode
    decimal ActualValue "copied from L1 for comparison"
    decimal SimulatedValue
    string SourceRevisionRef
  }
```

## 3. Placement and why

| Tables | Database | Reason |
|---|---|---|
| `access.*` | AuthServiceDB | Identity, roles and permissions already live there; the PDP reads them together |
| Legal / audit rule sets | ComplianceServiceDB | Existing tables, extended |
| Buyer rule sets | BuyerServiceDB | Phase 2 ADR-002 |
| Calculation profiles | PayrollServiceDB | Existing `PayrollPolicyTemplates` evolve in place |
| Simulation scenarios and results | AnalysisDB (`sim`) | L1 isolation by login (ADR-020) |
| Mode switch, policy publish, function run events | AuditDB `AuditEvents` | Phase 2 audit design |

No database per role is created.
