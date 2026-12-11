# Buyer / Auditor Mode and Compliance Rules Engine

This document describes the implemented Buyer Auditor mode, the compliance rules engine and
the pre-audit dashboard for EnterpriseERP. It is the reference for database changes, module
architecture, the permission matrix and the delivery plan.

> Legal thresholds are **not** hardcoded. Rule sets are seeded as **Draft / Unverified** and are
> only evaluated after a compliance administrator records a verification note against the
> official source and publishes the version. Until then the UI reports “no published rules”
> rather than a violation.

---

## 1. Database changes

All compliance tables live in the dedicated SQL Server schema `compliance` and are created by
the migration `20261209140842_ComplianceInitial` (ComplianceService.Infrastructure).

| Table | Purpose | Key columns / constraints |
| --- | --- | --- |
| `compliance.RuleSets` | One row per standard (Bangladesh Labour Law, amfori BSCI, WRAP, SLCP, Accord/RSC). | Unique `Code`; `Category` (`Legal` / `Buyer`); `Name`, `Description`, `ScopeNote`, `SourceUrl`. |
| `compliance.RuleSetVersions` | Versioned rule content with an effective period and lifecycle. | Unique `(RuleSetId, VersionNo)`; `Status` (`Draft` / `Published` / `Retired`); `EffectiveFrom`, `EffectiveTo`; `ContentHash`; `PublishedBy/At`, `RetiredAt`, `Notes`. |
| `compliance.RuleDefinitions` | Individual rules inside a version. | Unique `(RuleSetVersionId, Code)`; `Kind` (evaluator), `ParametersJson`, `Severity`, `Citation`, `SourceUrl`, `EffectiveFrom/To`, `IsEnabled`, `VerificationStatus`, `VerificationNote`, `VerifiedBy/At`. |
| `compliance.CompanyRuleSets` | Which buyer standards are enabled per company. | `CompanyId`, `RuleSetCode`, `IsEnabled`, `UpdatedBy/At`. Legal rules are always applied. |
| `compliance.AuditorScopes` | Time-boxed company/factory scope for a Buyer Auditor. | Index `(UserId, CompanyId)`; `WorkLocationsJson`, `RuleSetCodesJson` (empty = all), `ValidFrom/To`, `DataFrom`, `Reason`, `GrantedBy/At`, `RevokedBy/At`, `RevokeReason`. |
| `compliance.AuditEvents` | Append-only, hash-chained audit log. | Indexes on `OccurredAt`, `(CompanyId, OccurredAt)`, `(ActorUserId, OccurredAt)`; `Hash`, `PreviousHash`, `Action`, `Outcome`, `ResourceType/Id`, `PeriodFrom/To`, `DetailsJson`, `IpAddress`. |

Database guard rails:

- `TR_AuditEvents_AppendOnly` — a trigger that rejects `UPDATE`/`DELETE` on `compliance.AuditEvents`.
- `TR_RuleDefinitions_DraftOnly` — a trigger that rejects rule edits once the parent version is no
  longer `Draft`.
- The audit log is serialized with a SQL Server application lock (`sp_getapplock`) so the hash
  chain cannot fork under concurrent requests; each row stores the SHA-256 of the previous hash
  plus its own canonical content.
- No employee, attendance, wage or leave data is copied. The adapter reads the existing ERP
  tables with `AsNoTracking()`; reports always show the original stored values.

---

## 2. Module architecture

```
Platform.Host (:5000)
 ├─ BuyerAuditorGuardMiddleware      read-only lock for the Buyer Auditor role (all routes)
 ├─ proxy → ComplianceService (:5001...)
 ├─ proxy → AuthService, HR, Attendance, Payroll, Leave, ImportExport (:8060), ...
 └─ ComplianceDataSource             read-only EF adapter over the existing ERP databases

ComplianceService
 ├─ Domain     RuleSet, RuleSetVersion, RuleDefinition, CompanyRuleSet, AuditorScope, AuditEvent
 ├─ Application
 │   ├─ Facts / Reports        builds per-employee, per-day fact windows from original rows
 │   ├─ Engine                 runs published rules, records confidence + coverage
 │   └─ Evaluators             DailyHoursMax, WeeklyHoursMax, WeeklyRegularHoursMax,
 │                             WeeklyOvertimeMax, AnnualAverageWeeklyHoursMax,
 │                             MaxConsecutiveWorkDays, OvertimeRateMin, UnpaidOvertime,
 │                             WagePaymentDeadline, MinimumWage, MaternityLeaveMinDays,
 │                             NightWorkWomen, AgeBelow, MissingPunch, UnexplainedCorrection,
 │                             PayrollCoverage
 └─ Infrastructure
     ├─ ComplianceReportService   scoped reports for auditor + pre-audit dashboard
     ├─ RuleAdminService          draft/verify/publish, content hashing, version retirement
     ├─ AuditorScopeService       grant/revoke and effective access resolution
     ├─ ComplianceAuditLog        append-only hash-chained audit writer + chain verification
     └─ ComplianceExportClient    PDF/Excel via ImportExportService, module "compliance"
```

Design rules:

- **Same data as internal reports.** Auditor and pre-audit reports read the same attendance,
  overtime, payroll, job-card and leave rows as the internal HR pages. Nothing is capped,
  reduced, recalculated or hidden.
- **Scope is enforced server-side.** Every auditor report resolves the caller’s active
  `AuditorScopes` for the selected company, validates the requested factory / standard / data
  start date, and only then queries. Asking for anything outside the scope returns `403`.
- **Two independent read-only locks.** Role permissions are one lock; the host middleware is the
  second. Even if an administrator grants the Buyer Auditor role more permissions, the middleware
  still returns `403 AUDITOR_READ_ONLY` for every non-allowlisted call and writes an
  `AccessDenied` audit event.
- **Confidence over certainty.** Findings carry `Confirmed`, `Indicative` or `InsufficientData`.
  A warning is only `Confirmed` when the data is complete and the rule version is verified and
  published. Missing punches, unverified rules and incomplete payroll are never presented as
  confirmed violations.
- **Versioned standards.** Legal and buyer standards are separate rule sets with separate
  publishing. Publishing a version freezes it (DB trigger), records its content hash, retires the
  previous published version, and writes audit events.

---

## 3. Permission matrix

Permission codes are seeded by `AuthDataSeeder`:

`compliance.auditor.read`, `compliance.auditor.export`, `compliance.corrections.read`,
`compliance.preaudit.read`, `compliance.rules.read`, `compliance.rules.manage`,
`compliance.rules.publish`, `compliance.auditors.manage`, `compliance.auditlog.read`.

| Capability | Buyer Auditor | Compliance Officer | Compliance Admin | HR | Admin / SuperAdmin |
| --- | --- | --- | --- | --- | --- |
| Auditor reports (attendance, overtime, payroll, leave, findings, job card) | Yes, scoped, read-only | Yes | Yes | No | Yes |
| Correction history | Yes, scoped | Yes | Yes | Yes | Yes |
| PDF / Excel export | Yes, scoped | Yes | Yes | No | Yes |
| Pre-audit dashboard | No | Yes | Yes | Yes | Yes |
| View rule sets / company standards | No | Yes | Yes | Yes | Yes |
| Create draft, edit, verify rules | No | Yes | Yes | No | Yes |
| Publish a version | No | No | Yes | No | Yes |
| Grant / revoke auditor scopes | No | No | Yes | No | Yes |
| Immutable audit log / chain verification | No | No | Yes | No | Yes |

Web route access (`web/lib/auth/access-config.ts`):

| Route | Buyer Auditor | Compliance Officer | Compliance Admin | HR | Admin |
| --- | --- | --- | --- | --- | --- |
| `/compliance` (landing) | Yes (redirects to auditor) | Yes | Yes | Yes | Yes |
| `/compliance/auditor` | Yes | Yes | Yes | No | Yes |
| `/compliance/pre-audit` | No | Yes | Yes | Yes | Yes |
| `/compliance/rules` | No | Yes | Yes | No | Yes |
| `/compliance/auditors` | No | No | Yes | No | Yes |
| `/compliance/audit-log` | No | No | Yes | No | Yes |

The Buyer Auditor short-circuit in `canAccessRoute` allows exactly `/compliance`,
`/compliance/auditor[/...]`, `/profile` and `/unauthorized`. Every other internal page redirects
to `/unauthorized`.

API allowlist for Buyer Auditors (`AuditorRouteAllowList`):

- Any method: `/api/v1/auth/login`, `/refresh`, `/refresh-token`, `/logout`, `/revoke`,
  `/verify-2fa`, `/enable-2fa`, `/disable-2fa`.
- GET/HEAD/OPTIONS only: `/api/v1/auth/me`, `/me/companies`, `/access-matrix`, and every route
  under `/api/v1/compliance/auditor/`.
- Everything else returns `403 AUDITOR_READ_ONLY` and is written to the audit log.

---

## 4. Standards and rule configuration

Seeded rule sets (all initially **Draft / Unverified**):

| Code | Category | Notes |
| --- | --- | --- |
| `BD_LABOUR` | Legal | Bangladesh Labour Act / Rules. Always applied when a version is published. |
| `AMFORI_BSCI` | Buyer | amfori BSCI code items, configured separately. |
| `WRAP` | Buyer | WRAP principles. |
| `SLCP` | Buyer | Social & Labor Convergence Program. |
| `RSC` | Buyer | Accord / RSC. |

Verification workflow:

1. Create a draft from a rule set (`POST /api/v1/compliance/rules/sets/{code}/versions`).
2. Add or edit rules with `Kind`, `ParametersJson`, `Severity`, `Citation`, `SourceUrl` and
   effective dates. A rule can be disabled instead of deleted.
3. Record a verification note per rule (`.../rules/{ruleId}/verify`). Editing rule content resets
   verification.
4. Publish only when every enabled rule is verified (`.../publish`). Publication:
   - computes and stores `ContentHash`;
   - freezes the version via the draft-only trigger;
   - retires the previous published version;
   - writes `RuleVersionPublished` to the audit log.
5. Enable buyer standards per company (`PUT /rules/company-standards`). Legal rules cannot be
   switched off.

Severity values: `Critical`, `High`, `Medium`, `Low`.

---

## 5. API surface

Prefix `/api/v1/compliance`:

- Auditor (read-only): `auditor/scopes/mine`, `auditor/work-locations`, `auditor/employees`,
  `auditor/job-card`, `auditor/attendance-summary`, `auditor/overtime`, `auditor/payroll`,
  `auditor/leave`, `auditor/findings`, `auditor/corrections`, `auditor/export`.
- Internal: `pre-audit/dashboard`, `pre-audit/work-locations`.
- Rules: `rules/kinds`, `rules/sets`, `rules/versions/{id}`, `rules/sets/{code}/versions`,
  `rules/versions/{id}/rules[/{ruleId}]`, `.../verify`, `.../publish`,
  `rules/company-standards`.
- Scopes: `auditors/candidates`, `auditors/scopes` (GET/POST), `auditors/scopes/{id}/revoke`.
- Audit log: `audit-log`, `audit-log/verify`.

Exports are `GET /auditor/export?report=...&format=pdf|excel&from=...&to=...` (payroll uses
`year`/`month`). Every export is preceded by a `ReportExport` audit event. PDF/Excel files carry
the report title, company, factory/work location, data period, generation timestamp and the rule
versions in force.

---

## 6. Web pages

- `/compliance` — role-aware landing (Buyer Auditor → auditor page, everyone else → pre-audit).
- `/compliance/auditor` — scoped, read-only reports with tabs for attendance, overtime, payroll,
  leave, warnings, job card and corrections; PDF/Excel actions; auditor scope cards.
- `/compliance/pre-audit` — KPI dashboard, severity × confidence cards, warnings by rule, top
  employees, coverage, full findings table and exports.
- `/compliance/rules` — rule-set tabs, version history, draft editor, verification, publishing and
  per-company standards.
- `/compliance/auditors` — grant/revoke time-boxed scopes for users holding the Buyer Auditor role.
- `/compliance/audit-log` — filters, pagination, details and hash-chain verification.

Shared components: `compliance-shell.tsx` (role-filtered section nav), `badges.tsx`
(severity/confidence + disclaimer), `findings-table.tsx`.

---

## 7. Implementation plan and status

| Step | Status |
| --- | --- |
| 1. Domain entities + EF migration + DB triggers | Done |
| 2. Read-only data adapter over existing ERP tables | Done |
| 3. Facts, evaluators, engine with confidence + coverage | Done |
| 4. Rule admin (draft, verify, publish, hash, retirement) | Done |
| 5. Auditor scopes (grant/revoke, effective access) | Done |
| 6. Append-only hash-chained audit log + verification | Done |
| 7. PDF/Excel exports with header block | Done |
| 8. Seeded legal/buyer rule sets (Draft/Unverified) | Done |
| 9. Buyer Auditor role, permissions and host middleware | Done |
| 10. Backend tests (engine, scopes, guard, audit chain) | Done — 54 passed |
| 11. Web API client + shared UI components | Done |
| 12. Five compliance pages + sidebar module + route rules | Done |
| 13. TypeScript / ESLint / production build | Done |
| 14. Live browser smoke tests (admin + Buyer Auditor) | Done |
| 15. Verify official legal/buyer sources and publish versions | **Pending — compliance administrator task** |

Verification notes from the live run:

- Admin: pre-audit dashboard loads 915 employees in scope and 8,179 evaluated days for the test
  period; exports produce valid PDF/Excel files.
- Rules page: five rule sets, version lifecycle and the “unverified blocks publish” guard work.
- Audit log: chain verification returns `isValid: true`; report views, exports, grants and
  revocations are recorded.
- Buyer Auditor: all internal pages, writes and non-auditor APIs return `403`; after a scope grant
  all auditor reports and PDF/Excel exports succeed; `AccessDenied` events are logged.

Remaining operational work: an authorized compliance administrator must verify each rule against
the official source and publish the versions. Do not publish thresholds copied from secondary
summaries of the law or the buyer code.
