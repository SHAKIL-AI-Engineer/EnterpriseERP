# Multi-Mode API Contract (design only)

All routes are under `/api/v1`, return the existing envelope `{ success, traceId, data, errors }` **[existing]**, and require a JWT. The **active mode comes only from the signed token**; any `mode` field in a request body other than `POST /auth/mode` is ignored.

## 1. Session context

### `GET /auth/context`
Returns everything the UI needs to render the shared Management Module for the active mode. Replaces the separate calls to `/auth/me` and `/auth/access-matrix` (both stay for compatibility).

```json
{
  "success": true,
  "data": {
    "user": { "id": "d91de42f-…", "userName": "buyer", "fullName": "buyer", "userType": "BuyerAuditor" },
    "roles": ["Buyer Auditor"],
    "activeMode": { "code": "BUYER", "displayName": "Buyer", "banner": "BUYER VIEW – read-only", "readOnly": true, "dataLayers": ["L1", "L2"] },
    "allowedModes": [ { "code": "BUYER", "isDefault": true } ],
    "scope": {
      "companyId": "67296f30-…",
      "factories": [ { "id": "f1…", "code": "F1", "name": "Factory 1" } ],
      "period": { "from": "2026-10-01", "to": "2026-12-31" },
      "expiresOn": "2027-01-15",
      "buyerId": "b1…",
      "reportTypes": ["AttendanceSummary", "Overtime", "Payroll"]
    },
    "navigation": [
      { "code": "attendance", "label": "Attendance", "route": "/management/attendance", "children": [] },
      { "code": "buyer-assessments", "label": "Buyer assessments", "route": "/management/assessments/buyer" },
      { "code": "snapshots", "label": "Snapshots & exports", "route": "/management/snapshots" }
    ],
    "permissions": ["attendance.daily.read", "payroll.register.read", "buyer.assessment.read", "buyer.snapshot.export"],
    "fields": {
      "employee.name": "Visible", "employee.code": "Visible",
      "employee.nid": "Hidden", "employee.mobile": "Hidden", "employee.bankAccount": "Hidden",
      "salary.gross": "Masked:Band"
    },
    "functions": ["buyer.evaluate-rules", "report.buyer", "report.compare-versions"],
    "policies": [
      { "type": "BuyerRuleSet", "code": "BUYERX-COC", "version": 2, "hash": "…" }
    ],
    "accessPolicyVersion": 7,
    "dashboard": "buyer-default"
  }
}
```

### `POST /auth/mode`
```json
// request
{ "mode": "SIMULATION", "reason": "Evaluate OT cap proposal" }
// 200
{ "success": true, "data": { "accessToken": "<new JWT with amode=SIMULATION>", "expiresIn": 1800, "context": { "...": "same shape as GET /auth/context" } } }
// 403 (mode not allowed)
{ "success": false, "errors": [ { "code": "MODE_NOT_ALLOWED", "message": "Mode SIMULATION is not assigned to your roles." } ] }
```
Side effects: one `ModeSwitched` audit event. No other data changes.

## 2. Operational data (existing endpoints, mode-aware response metadata)

Existing L1 endpoints keep their routes. Responses gain a `meta` block and field filtering:

### `GET /attendance/daily?factoryId=F1&from=2026-11-01&to=2026-11-30`
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "employeeCode": "E-1023",
        "fullName": "Rahima Khatun",
        "workDate": "2026-11-12",
        "actual": { "workedMinutes": 600, "overtimeMinutes": 240, "revisionNo": 2, "revisionId": "…" },
        "assessment": {
          "dataLayer": "L2",
          "ruleSet": "BUYERX-COC", "version": 2,
          "results": [ { "ruleCode": "BX-OT-DAILY", "status": "Exceeds", "findingId": "B-1042", "message": "Daily OT 4.0 h exceeds buyer limit 2.0 h" } ]
        }
      }
    ]
  },
  "meta": { "mode": "BUYER", "dataLayers": ["L1", "L2"], "asOfUtc": "2026-12-11T14:40:00Z", "timeZone": "Asia/Dhaka", "accessPolicyVersion": 7 }
}
```
In mode `REAL` the same call returns the same `actual` block without `assessment` (unless the user opts in). NID/mobile are absent in BUYER (hidden), present in REAL for HR roles.

### Write attempts in a read-only mode
`PATCH /attendance/...` with `amode=BUYER`, `AUDIT` or `COMPLIANCE` →
```json
{ "success": false, "errors": [ { "code": "MODE_READ_ONLY", "message": "Operational records are read-only in Buyer mode." } ] }
```
HTTP 403, plus an `AccessDenied` audit event.

## 3. Assessments (L2)

| Method | Route | Permission | Modes |
|---|---|---|---|
| POST | `/assessments/compliance` `{companyId, factoryIds[], periodFrom, periodTo}` | `compliance.assessment.assess` | COMPLIANCE |
| GET | `/assessments/compliance/{id}` | `compliance.assessment.read` | COMPLIANCE, AUDIT, REAL |
| GET | `/assessments/buyer?buyerId=&period=` | `buyer.assessment.read` | BUYER (own buyer), COMPLIANCE, AUDIT |
| POST | `/assessments/audit` | `audit.findings.generate` | AUDIT |
| GET | `/records/{resource}/{id}/history` | `<module>.<resource>.history` | AUDIT, COMPLIANCE, REAL |

## 4. Simulation (L3)

| Method | Route | Permission | Modes |
|---|---|---|---|
| POST | `/simulations` | `simulation.scenario.run` | SIMULATION, ALT_CALC |
| GET | `/simulations/{id}` | `simulation.scenario.read` | SIMULATION, ALT_CALC |
| GET | `/simulations/{id}/compare` | `simulation.scenario.read` | SIMULATION, ALT_CALC |
| DELETE | `/simulations/{id}` | `simulation.scenario.delete` (own) | SIMULATION, ALT_CALC |

```json
// POST /simulations
{ "name": "OT cap 2h — Nov", "companyId": "…", "factoryIds": ["f1…"], "periodFrom": "2026-11-01", "periodTo": "2026-11-30",
  "profileVersionId": "…OT-CAP-2H v1…" }
// 202
{ "success": true, "data": { "scenarioId": "…", "status": "Running", "label": "SIMULATION" } }

// GET /simulations/{id}/compare
{ "success": true,
  "data": {
    "label": "SIMULATION — not actual records",
    "profile": { "code": "OT-CAP-2H", "version": 1 },
    "sourceCheckpoint": { "AttendanceDailyRevisions": 190112 },
    "rows": [ { "employeeCode": "E-1023", "metric": "overtimeHours",
                "actual": { "value": 4.0, "dataLayer": "L1" },
                "simulated": { "value": 2.0, "dataLayer": "L3" },
                "difference": -2.0 } ] },
  "meta": { "mode": "SIMULATION", "dataLayers": ["L1", "L3"] } }
```
There is no endpoint that copies L3 into L1.

## 5. Administrator control center

| Method | Route | Permission |
|---|---|---|
| GET/POST | `/admin/access/versions` (list, create draft from published) | `access.policy.read` / `access.policy.edit` |
| PUT | `/admin/access/versions/{id}/role-modes` | `access.policy.edit` (Draft only) |
| PUT | `/admin/access/versions/{id}/role-mode-permissions` | `access.policy.edit` |
| PUT | `/admin/access/versions/{id}/field-policies` | `access.policy.edit` |
| PUT | `/admin/access/versions/{id}/conditions` | `access.policy.edit` (schema-validated) |
| PUT | `/admin/access/versions/{id}/function-assignments` | `access.policy.edit` |
| PUT | `/admin/access/versions/{id}/navigation` | `access.policy.edit` |
| GET | `/admin/access/versions/{id}/diff?against={publishedId}` | `access.policy.read` |
| POST | `/admin/access/versions/{id}/submit` `{reason}` | `access.policy.edit` |
| POST | `/admin/access/versions/{id}/approve` | `access.policy.approve` (≠ author; SuperAdmin may self-approve, flagged) |
| POST | `/admin/access/versions/{id}/publish` `{effectiveAtUtc}` | `access.policy.publish` |
| GET | `/admin/access/preview?userId=&mode=&versionId=` | `access.policy.read` |
| GET/PUT | `/admin/modes`, `/admin/modes/{code}` | `access.modes.manage` |
| GET/PUT | `/admin/roles/{id}/profile` | `auth.roles.manage` |
| GET | `/admin/functions` (catalogue from code) | `access.policy.read` |
| GET | `/admin/conditions/attributes` (allowlist) | `access.policy.read` |

Condition validation error example:
```json
{ "success": false, "errors": [ { "code": "CONDITION_INVALID", "message": "Attribute 'employee.salaryFormula' is not in the allowed attribute list." } ] }
```

## 6. Rules and profiles

| Method | Route | Notes |
|---|---|---|
| POST | `/rules/sets/{code}/versions` | **[existing]** compliance route, extended with `priority`, `conflictPolicy` |
| POST | `/rules/versions/{id}/approve` | new (Approved state) |
| POST | `/rules/versions/{id}/publish` | **[existing]**; validates conflicts |
| PUT | `/rules/sets/{code}/assignments` | new: mode, role, company, factory, buyer |
| POST | `/calculation-profiles/{code}/versions` | new; `usage: Actual | AnalysisOnly` |
| POST | `/calculation-profiles/versions/{id}/publish` | new |

## 7. Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `MODE_NOT_ALLOWED` | 403 | Requested or token mode not allowed now |
| `MODE_READ_ONLY` | 403 | Write in a read-only mode |
| `LAYER_NOT_ALLOWED` | 403 | e.g. BUYER calling `/simulations` |
| `SCOPE_DENIED` | 403 / 404 | Outside company/factory/period scope (404 for record IDs) |
| `FIELD_NOT_FILTERABLE` | 400 | Filter or sort on a hidden field |
| `RECORD_FINALIZED` | 409 | Direct edit of finalised record; use correction workflow |
| `CONDITION_INVALID` | 400 | Condition fails schema / allowlist |
| `POLICY_VERSION_IMMUTABLE` | 409 | Edit of a published version |
| `RULE_CONFLICT_UNRESOLVED` | 422 | Publish blocked by overlapping rules without a policy |
