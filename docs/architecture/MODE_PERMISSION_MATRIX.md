# Mode and Permission Matrix (design only)

✔ allowed (subject to role permission and scope) · R read-only · L labelled · ✖ never (hard limit in code, not configurable)

## 1. Mode × capability (upper bounds)

| Capability | REAL | AUDIT | COMPLIANCE | ALT_CALC | BUYER | SIMULATION |
|---|---|---|---|---|---|---|
| Read L1 actual records | ✔ | ✔ | ✔ | ✔ (input) | ✔ scoped + field-filtered | ✔ (input) |
| Read L1 revision history | ✔ (`.history`) | ✔ | ✔ | ✖ | ✖ | ✖ |
| Create / update / delete L1 via business workflows | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Approve / reject L1 workflows | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Read L2 compliance assessments | ✔ R | ✔ R | ✔ | ✖ | ✖ | ✖ |
| Run compliance assessment | ✖ | ✖ | ✔ | ✖ | ✖ | ✖ |
| Findings, CAPs, evidence | ✖ | audit findings ✔ | ✔ | ✖ | ✖ | ✖ |
| Read L2 buyer assessments | ✖ | ✔ R | ✔ R (prepare) | ✖ | ✔ own buyer only | ✖ |
| Buyer comments / snapshot requests | ✖ | ✖ | ✖ | ✖ | ✔ | ✖ |
| Create / finalise snapshots | ✔ (payroll) | ✖ | ✔ | ✖ | request only | ✖ |
| Export / download | ✔ | ✔ snapshots | ✔ snapshots | L (stamped, not evidence) | ✔ snapshots, if `CanExport` | L (stamped) |
| Read / write L3 | ✖ | ✖ | ✖ | ✔ | ✖ | ✔ |
| Sensitive fields (PII, bank) | by permission | Masked unless `field.pii.view` | by permission | by permission | ✖ never Visible | by permission |
| Administer access configuration | Admin roles only (not a mode right) | ✖ | ✖ | ✖ | ✖ | ✖ |

## 2. Role × mode (initial configuration)

✔ allowed · **D** default

| Role | REAL | AUDIT | COMPLIANCE | ALT_CALC | BUYER | SIMULATION |
|---|---|---|---|---|---|---|
| SuperAdmin | **D** | ✔ | ✔ | ✔ | ✖ (no buyer data impersonation; use effective-access preview) | ✔ |
| System Administrator | — (control center only, no business data) | | | | | |
| Admin | **D** | | | | | |
| Internal Manager / Management | **D** | | | ✔ | | ✔ |
| HR Admin | **D** | | | | | ✔ |
| HR Officer | **D** | | | | | |
| Attendance Officer | **D** | | | | | |
| Payroll Officer | **D** | | | ✔ | | ✔ |
| Compliance Manager | ✔ (read) | | **D** | | | |
| Compliance Officer | | | **D** | | | |
| Compliance Auditor | | | **D** | | | |
| Internal Auditor | | **D** | | | | |
| Buyer Auditor | ✖ | ✖ | ✖ | ✖ | **D** | ✖ |

Notes:
- "Compliance Manager — REAL (read)" means the role has only `.read` permissions in REAL; writes come from the role's permissions, not the mode.
- ALT_CALC is internal only. It is not offered to any Compliance, Audit or Buyer role, and its results are never accepted as audit evidence.

## 3. Permission × mode examples

| Permission | Granted to | In modes |
|---|---|---|
| `hr.employees.read` | HR Officer, HR Admin, Management, Payroll Officer | REAL |
| `hr.employees.read` | Compliance Auditor, Internal Auditor | COMPLIANCE, AUDIT |
| `hr.employees.read` | Buyer Auditor | BUYER |
| `hr.employees.update` | HR Officer, HR Admin | REAL |
| `attendance.correction.create` | HR Officer, Attendance Officer | REAL |
| `attendance.correction.approve` | HR Admin | REAL |
| `attendance.daily.history` | Internal Auditor, Compliance Auditor | AUDIT, COMPLIANCE |
| `payroll.run.process` | Payroll Officer | REAL |
| `payroll.run.approve` | HR Admin (≠ processor) | REAL |
| `compliance.assessment.assess` | Compliance Officer, Compliance Manager | COMPLIANCE |
| `buyer.snapshot.export` | Buyer Auditor (if scope `CanExport`) | BUYER |
| `simulation.scenario.run` | Management, Payroll Officer, HR Admin | SIMULATION, ALT_CALC |
| `field.salary.view` | Payroll Officer, HR Admin, Management | REAL, SIMULATION, ALT_CALC |
| `field.pii.view` | HR Officer, HR Admin | REAL |

## 4. ABAC attributes checked on every request

| Attribute | Source | Rule |
|---|---|---|
| Role | token + DB re-check | role active and assignment valid now |
| Active mode | token `amode`, re-checked | allowed for user now |
| Company | `X-Company-Id` + `UserCompanyAccess` / `UserRoleScopes` | must match |
| Factory | `UserFactoryAccess` / role scope / compliance or buyer scope | explicit; empty = deny |
| Work location | optional narrowing | never widens |
| Module + action | endpoint permission | mode-permission exists |
| Field | field policy | §FIELD_VISIBILITY_DESIGN |
| Report scope | buyer/compliance scope `ReportTypes` | explicit list |
| Expiry | scope `ValidTo`, account expiry, mode max duration | deny after |
| Record status | entity state (Finalized, Locked, Approved, Superseded) | blocks direct edits |

## 5. Test matrix (automated)

| Test family | Cases |
|---|---|
| Cross-role | every endpoint × every seeded role → expected 200/403 from this matrix (generated) |
| Cross-mode | same user, different modes → writes allowed only in REAL; L3 endpoints only in SIMULATION/ALT_CALC; BUYER/AUDIT get 403 on L3 |
| Cross-company | company B id with company A token → 404 |
| Cross-factory | factory outside scope → 404 on records, 403 on reports |
| Mode forgery | header `X-Mode: REAL`, query `?mode=REAL`, tampered token claim → ignored / 401 |
| Mode revocation | remove role-mode → next request 403 (≤ 60 s) |
| Empty scope | user with empty factory list → deny everywhere |
| Field leakage | hidden fields absent in JSON, exports, filters |
| Record state | finalised payroll/snapshot → direct update 403; correction workflow allowed in REAL |
| No data change on mode switch | row counts and checksums of L1 tables unchanged across 100 mode switches |
