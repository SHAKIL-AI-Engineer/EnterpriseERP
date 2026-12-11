# Compliance and Buyer Auditor Separation Audit

Audited commit `11aaa44`. This is static review only.

## 1. What exists today

| Concern | Implementation | File |
|---|---|---|
| Compliance module | One module in Platform.Host: controller, rule engine, report service, audit log | `backend/Services/ComplianceService/*` |
| Data access | Read-only adapter over HR, Attendance, Payroll, Leave and Company DbContexts (AsNoTracking, tenant filters apply) | `backend/Platform.Host/Compliance/ComplianceDataSource.cs` |
| Rule sets | `RuleSet` → `RuleSetVersion` (Draft/Published/Retired, ContentHash) → `RuleDefinition`; `Category` is `Legal` or `Buyer` | `ComplianceService.Domain/ComplianceEntities.cs` |
| Per-company standards | `CompanyRuleSet` (enabled rule sets per company) | same |
| Buyer Auditor identity | Role `"Buyer Auditor"` in the **same** ASP.NET Identity store (AuthServiceDB) and login as internal users | `AuthDataSeeder.cs:15`, `ComplianceAccess.cs:10` |
| Auditor scope | `AuditorScope` (user, company, work-location JSON, rule-set-code JSON, ValidFrom/To, DataFrom, revocation) | `AuditorScopeService.cs` |
| Read-only lock | `BuyerAuditorGuardMiddleware` + `AuditorRouteAllowList` | `Platform.Host/Compliance/BuyerAuditorGuardMiddleware.cs`, `ComplianceService.Api/AuditorRouteAllowList.cs` |
| Audit of views and exports | `ComplianceAuditLog` (hash chain, append-only trigger) | `ComplianceAuditLog.cs` |
| Frontend | `/compliance/auditor`, `/compliance/auditors`, `/compliance/pre-audit`, `/compliance/rules`, `/compliance/audit-log` inside the main app shell | `web/app/(root)/compliance/*`, `web/lib/auth/access-config.ts:25-60` |

**Overall:** The design is better than average. It has a deny-by-route lock, time-boxed scopes, an immutable published-rule trigger and a hash-chained audit log. It does **not** yet meet the "independent domains" requirement. Compliance and Buyer share one module, one rule table, one identity store and one report pipeline, and blank scopes widen access.

## 2. Findings

### CB-01 — An empty auditor scope grants all work locations and all standards
- **Severity:** Critical
- **File / class:** `ComplianceService.Infrastructure/Services/AuditorScopeService.cs:32` (`AllLocations => WorkLocations.Count == 0`), `:133-134` (union: **any** one scope with an empty list makes the combined access "all"), `ComplianceService.Domain/ComplianceEntities.cs` (`AuditorScope` comments: "empty = whole company", "empty = all enabled"), `Platform.Host/Compliance/ComplianceDataSource.cs:` `GetEmployeesAsync` (`workLocations.Count == 0` → no filter)
- **Current behaviour:** A scope granted with no work locations covers the whole company, and one with no standards covers every enabled rule set. If an auditor holds two scopes for a company, one narrow and one blank, the blank one wins.
- **Risk:** This is a direct violation of "a blank scope must never grant access to all factories or all rule sets". An administrator who forgets to tick a factory exposes every factory, and because the UI sends `[]` by default it is easy to do.
- **Recommendation:** Make the scope explicit: `AllWorkLocations bool` and `AllStandards bool` flags that must be set deliberately, with a separate permission `compliance.auditors.grant-all`. An empty list then means **no access**. In `GetAccessAsync`, compute an intersection-safe union (a blank list contributes nothing). `ComplianceDataSource.GetEmployeesAsync` should treat an empty list as "none" and take a separate `allLocations` flag. Migrate existing rows: `[]` becomes `All* = true`, flagged for review in the audit log.
- **Dependencies:** `/compliance/auditors` grant form (`web/app/(root)/compliance/auditors/page.tsx`).
- **Migration impact:** Two additive bit columns, a data backfill and an audit event per migrated scope.
- **Tests:** A scope with empty locations denies every location. A blank plus a narrow scope gives the narrow access. All-locations requires the grant-all permission.

### CB-02 — Internal compliance users have whole-company scope; there is no compliance access-scope model
- **Severity:** High
- **File:** `ComplianceService.Api/ComplianceAccess.cs:52-53` (`if (!IsBuyerAuditor) return new ReportScope(company, ...)`)
- **Current behaviour:** Anyone with `compliance.auditor.read` or `compliance.preaudit.read` who is **not** a Buyer Auditor gets every work location and every standard of their active company. Company isolation comes only from `X-Company-Id` plus `TenantMiddleware`. SuperAdmin bypasses company filters entirely (`TenantDbContext.BypassCompanyFilter`).
- **Risk:** There is no factory or work-location restriction for compliance officers. The "auditor preview" route lets any compliance user see buyer-format reports.
- **Recommendation:** Add `ComplianceAccessScopes` (user, company, factories, valid dates), mirroring auditor scopes, and resolve every compliance request through it. Keep a SuperAdmin override, but audit it.
- **Tests:** A compliance officer scoped to Factory A cannot query Factory B, and gets 403 with an audited denial.

### CB-03 — Buyer and Legal rules share one table and one pipeline
- **Severity:** High
- **Files:** `ComplianceEntities.cs` (`RuleCategory.Legal | Buyer`), `ComplianceSeeder.cs`, `ActiveRuleProvider`, `ComplianceReportService.LoadAsync`
- **Current behaviour:** Buyer codes (amfori BSCI, WRAP, SLCP, RSC) are `RuleSet` rows with `Category = Buyer`. They are published by the same `compliance.rules.publish` permission, evaluated by the same engine call and mixed into one `Findings` list. There is no `BuyerOrganization`, no buyer-specific template or field mapping, and no link between an auditor and a buyer.
- **Risk:** A compliance manager can edit or publish buyer rule sets. An auditor from Buyer X can be granted Buyer Y's standards. There is no per-buyer report format.
- **Recommendation:** Introduce a Buyer domain alongside, not inside, compliance:
  - `BuyerOrganizations`; `BuyerAuditorUsers` (user ↔ buyer); `BuyerAccessScopes` (replaces `AuditorScope`, adds BuyerId).
  - `BuyerRuleSets` / `BuyerRuleVersions` (same immutable-publish pattern, separate tables and separate permission `buyer.rules.publish`).
  - `BuyerReportTemplates` / `BuyerFieldMappings`; `BuyerReportSnapshots`; `BuyerReportAccessLogs`.
  - Keep `ComplianceRuleSets` for Legal only. Migrate existing `Category = Buyer` sets into Buyer tables with the same IDs and version numbers, so historical findings still resolve.
  - Both engines read the same **facts** through a read-only fact provider. Neither can write facts.
- **Migration impact:** New tables plus a one-time copy. The old Buyer rows are retired, not deleted.
- **Tests:** A compliance admin cannot publish a buyer rule set. A buyer auditor only sees their own buyer's rule sets and templates.

### CB-04 — Reports use the current job and salary, not as-of-period values
- **Severity:** High
- **File:** `Platform.Host/Compliance/ComplianceDataSource.cs:31` (`GetWorkLocationsAsync` uses `IsCurrent`), `:41-44` (`GetEmployeesAsync` picks `JobInfos.Where(j => j.IsCurrent)` and `SalaryInfos.Where(s => s.IsCurrent)`)
- **Current behaviour:** A report for January run in June shows June's department, designation, work location and salary. The work-location filter uses the current location, so an employee transferred from Factory A to B appears in B's January report and is missing from A's.
- **Risk:** The facts are misattributed, which breaks "source facts must remain unchanged" (together with DI-03 and DI-08, the past is not even stored).
- **Recommendation:** Resolve job and salary **as of each day** (`EffectiveFrom <= day && (EffectiveTo is null || EffectiveTo >= day)`). Filter employees by the assignment that was in effect during the period. Payroll facts should use the salary stored on the payroll line, which already happens for payroll rows.
- **Tests:** After a transfer, the earlier report is unchanged. After a salary revision, the earlier report shows the earlier salary.

### CB-05 — No immutable report snapshots; exports are not reproducible
- **Severity:** High
- **File:** `ComplianceService.Infrastructure/Services/ComplianceReportService.cs` (`LoadAsync` recomputes from live data on every call), `ComplianceController.Export` (`auditor/export`)
- **Current behaviour:** Each view or export re-reads facts and re-evaluates rules. `ReportHeader` includes `VersionsUsed` (rule versions), which is good, but nothing is stored except an audit event saying an export happened (`format`, `rows`).
- **Risk:** A report given to a buyer in March cannot be reproduced in April. Any correction, reprocess or rule publication changes the "same" report. Nobody can prove what the auditor saw.
- **Recommendation:** Add `ComplianceReportSnapshots` / `BuyerReportSnapshots`: header (report type, company, factories, period, generatedBy/At, status, revision, supersedes), version references (see DATABASE_VERSIONING_AUDIT), `InputHash`, `OutputHash`, the canonical JSON payload (compressed) and, optionally, the rendered file. Finalised snapshots are append-only (trigger). Auditors read snapshots, not live data. Exports render from the snapshot and log against its ID.
- **Tests:** Changing attendance after a snapshot leaves the snapshot payload and hash unchanged. Regenerating creates revision 2 that references revision 1. An export logs the snapshot ID.

### CB-06 — The auditor allow-list passes every non-`/api/` path
- **Severity:** High
- **File:** `ComplianceService.Api/AuditorRouteAllowList.cs:20` (`if (!path.StartsWith("/api/")) return true; // health, swagger UI, static files`)
- **Current behaviour:** Buyer Auditors may fetch `/uploads/*` (employee photos and signatures; also anonymous, see RA-04) and `/swagger/*` (the full internal API description).
- **Recommendation:** Replace with an explicit allow-list: `/health`, the auditor API prefix, the auth endpoints, and the frontend assets served by Next.js (not by Platform.Host). Deny everything else.
- **Tests:** A Buyer Auditor GET on `/uploads/employees/...` returns 403, and on `/swagger/v1/swagger.json` returns 403.

### CB-07 — Published rules can be unlocked by direct SQL
- **Severity:** High
- **File:** Migration `20261209140842_ComplianceInitial.cs:231-245` (trigger on `RuleDefinitions` only); `ComplianceDbContext.GuardImmutableAsync` (EF only)
- **Current behaviour:** The `RuleDefinitions` trigger checks the parent version's Status. `RuleSetVersions` has no trigger, so `UPDATE RuleSetVersions SET Status='Draft'` followed by a rule edit succeeds. `ContentHash` would then no longer match, but nothing re-verifies it.
- **Recommendation:** Add a trigger on `RuleSetVersions` blocking any update of a non-Draft row except Status → Retired, EffectiveTo and RetiredAt. Add a verify job that recomputes `ContentHash` for every published version and writes to `IntegrityVerificationLogs`.
- **Tests:** A SQL update of a published version's Status to Draft fails. A hash mismatch is detected.

### CB-08 — Buyer Auditors share the internal identity store and login
- **Severity:** Medium
- **Files:** `AuthService` (one `AppUser` table), `web/app/(auth)/login/page.tsx`, `web/lib/auth/access-config.ts:57-60`
- **Current behaviour:** An internal user can be given the Buyer Auditor role alongside HR roles. The guard then locks them read-only, which is safe but confusing. A Buyer Auditor uses the same login, token lifetime, refresh and 2FA rules as staff.
- **Risk:** It is easy to mis-assign the role. External users get internal session lifetimes. Password and 2FA policy cannot differ.
- **Recommendation (proportionate):** Keep one Auth service, but add a `UserType = Internal | BuyerAuditor` (or an `audience`) claim. Reject mixing Buyer Auditor with any internal role at assignment time. Issue Buyer tokens with a separate audience (`Erp.BuyerPortal`), a shorter lifetime and mandatory 2FA. Serve the portal at its own route group (`/buyer-portal`) with its own layout. A separate identity database is **not** required.
- **Tests:** Assigning Buyer Auditor to a user with HR roles fails. A buyer token is rejected by internal APIs because of the audience.

### CB-09 — No findings, evidence or corrective action plan (CAP) entities
- **Severity:** Medium
- **Current behaviour:** Findings are computed on the fly (`ComplianceFinding` DTO) and never persisted. There is no evidence upload, no CAP, and no approval of an assessment.
- **Recommendation:** `ComplianceAssessments` (snapshot-linked), `ComplianceFindings` (persisted per assessment, with status and owner), `ComplianceEvidence` (file metadata in authorised storage, hash), `CorrectiveActionPlans` (finding, action, due date, owner, status, verification).
- **Tests:** Closing a finding requires evidence. A CAP cannot be edited after verification.

### CB-10 — Auditor field-level restrictions are implicit
- **Severity:** Medium
- **Files:** `ComplianceService.Application/Reports.cs` (`EmployeeRef`, row DTOs), `ComplianceExports.cs`
- **Current behaviour:** Auditor DTOs include name, code, card number, gender, DOB, join date, department, designation, basic and gross salary. What is excluded (NID, phone, address, bank) is excluded by omission, not by a rule.
- **Recommendation:** Have `BuyerFieldMappings` define the exposed fields per buyer template, with a default-deny projection, and an architecture test asserting that auditor DTOs contain no field outside the allow-list.
- **Tests:** An auditor DTO schema snapshot test.

### CB-11 — Compliance tables fall back into the Auth (or Administrator) database
- **Severity:** Medium
- **File:** `ComplianceService.Infrastructure/DependencyInjection.cs:18-20` (`ComplianceDb ?? AdministratorDb ?? AuthDb`); `backend/Configuration/connectionstrings.json` defines no `ComplianceDb` (validated in Phase 2)
- **Current behaviour:** The `compliance` schema, including the append-only `AuditEvents`, is created inside AuthServiceDB in the default configuration.
- **Risk:** Ownership is blurred. Anyone with Auth DB rights has compliance audit rights. Backups and restores of Auth also roll back the compliance audit trail.
- **Recommendation:** Configure an explicit `ComplianceDb` (ComplianceServiceDB) and fail startup if it is missing outside Development. Move existing `compliance.*` tables with a scripted copy and verified row counts and hashes. Never drop the source until the chain verifies on the target.
- **Tests:** Startup fails without `ComplianceDb` in Production. The audit chain verifies after the move.

## 3. Confirmation that existing reports do not alter source facts

- `ComplianceDataSource` uses `AsNoTracking` only and has no write calls. Confirmed by reading every method.
- `ComplianceReportService` and `ComplianceEngine` produce DTOs only. There is no SaveChanges on HR, Attendance or Payroll contexts.
- **However**, the facts they read can already be fabricated or overwritten upstream (DI-02 synthetic attendance, DI-03 salary overwrite, DI-01 reprocess delete, DI-05 unapproved adjustments). The report layer is honest about what it reads. What it reads is not protected.
- No code path was found that reduces working hours or OT for audit presentation. The only "alternate" calculation is NonCompliance payroll (DI-02).

## 4. Proposed authorization matrix (target)

✔ = allowed (subject to scope); ✖ = denied; S = only through snapshot

| Capability | HR / Payroll staff | Compliance Officer | Compliance Admin | Buyer Admin (internal) | Buyer Auditor | SuperAdmin |
|---|---|---|---|---|---|---|
| Read/write employee, attendance, payroll | ✔ | ✖ | ✖ | ✖ | ✖ | ✔ (audited) |
| Pre-audit dashboard (live facts, own factories) | ✖ | ✔ | ✔ | ✖ | ✖ | ✔ |
| Legal rule draft / verify | ✖ | ✔ | ✔ | ✖ | ✖ | ✖ |
| Legal rule publish | ✖ | ✖ | ✔ | ✖ | ✖ | ✖ |
| Buyer rule / template draft, publish | ✖ | ✖ | ✖ | ✔ | ✖ | ✖ |
| Grant compliance scope | ✖ | ✖ | ✔ | ✖ | ✖ | ✔ |
| Grant buyer scope | ✖ | ✖ | ✖ | ✔ | ✖ | ✔ |
| Generate / finalise compliance snapshot | ✖ | ✔ / ✖ | ✔ / ✔ | ✖ | ✖ | ✖ |
| Generate / finalise buyer snapshot | ✖ | ✖ | ✖ | ✔ / ✔ | ✖ | ✖ |
| View / export buyer report | ✖ | ✖ | ✖ | ✔ | S (own buyer, own factories, unexpired) | ✖ |
| Findings / evidence / CAP | ✖ | ✔ | ✔ | ✖ | S (read) | ✖ |
| Audit log read / verify | ✖ | ✖ | ✔ | ✔ (buyer events) | ✖ | ✔ |

SuperAdmin is deliberately **not** able to publish rules or finalise snapshots. That separation-of-duties point should be confirmed with the business.

## 5. Required separation tests (Phase 4 backlog)

- A compliance user calling a Buyer-only API gets 403 and an audited denial.
- A buyer auditor calling payroll, HR or attendance APIs gets 403. This is partly covered today by `AuditorGuardTests.cs`, which should be extended to every module prefix.
- A buyer auditor cannot see an unassigned factory or another buyer's data.
- An empty scope denies. An expired or revoked scope is rejected, including mid-session.
- Two rule versions produce two independently traceable assessments.
- Every export writes an access-log row referencing the snapshot ID.
- A report payload equals the source facts for a fixture: no hours changed or invented.
