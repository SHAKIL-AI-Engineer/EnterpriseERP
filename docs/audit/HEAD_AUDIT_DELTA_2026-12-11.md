# HEAD Audit Delta — EnterpriseERP

| Field | Value |
|---|---|
| Audit date | 2026-12-11 |
| Current HEAD | `27b4ec88b3c3645a4dcc19a170e2be231a6202c1` |
| Previous audit baseline | `11aaa446ba4f3f58c4980e267b2c73c4f8c0b20a` |
| Branch reviewed | `master` |
| Repository visibility | Public |
| Method | Static source/configuration review and commit comparison |
| Runtime verification | Not performed in this review; no build, test suite, migration, deployment or live penetration test was run |

This document supplements `REPOSITORY_AUDIT.md`, `DATA_INTEGRITY_AUDIT.md`,
`COMPLIANCE_BUYER_SEPARATION_AUDIT.md` and `DATABASE_VERSIONING_AUDIT.md`.
Those documents describe the previous baseline. The latest commit changes the runtime significantly,
so their architecture diagrams and compliance implementation claims must not be treated as the
current HEAD without re-validation.

## 1. Executive assessment

EnterpriseERP has a broad ERP domain model and meaningful investment in module boundaries,
effective-dated data, tenant filtering, role permissions and audit-oriented design. The current
implementation is not yet safe to treat as production-ready for sensitive HR/payroll data or
external buyer audit access.

The immediate release blockers are:

1. Publicly committed database credentials and a shared placeholder JWT signing key.
2. Destructive payroll reprocessing and mutable salary history.
3. Public static-file serving before authentication.
4. Removal of the previous Compliance / Buyer Auditor implementation without an equivalent
   scoped read-only replacement.
5. No automated CI gate was found in the repository root.

Do not expose a production instance to the internet or grant external Buyer Auditor accounts until
the P0 controls below are implemented and tested.

## 2. Current repository/runtime observations

- The repository root contains `backend/`, `web/`, `deploy/` and `docs/`.
- The actual frontend directory is `web/`; README setup instructions still refer to `hrhub/`.
- `Platform.Host` hosts several core domains in one ASP.NET Core process, including Auth, Company,
  HR, Attendance, Leave, Shift and Payroll. Several other domains are independent APIs; PunchData
  and ImportExport are Go services.
- The solution also contains placeholder microservice shell projects. Their runtime/deployment
  status needs to be made explicit.
- The current implementation is therefore a hybrid: a modular monolith for core business domains,
  with selected standalone services. It should not be described as a fully independent
  microservice deployment for every listed ERP module.
- The root README, backend README, architecture documents and Windows run script describe
  different startup topologies. In particular, documentation describes a separate gateway on
  port 5000 while the Windows no-Docker script starts Platform.Host on port 5000. Maintain one
  canonical supported development profile and one canonical production profile.

## 3. Findings verified against current HEAD

### HEAD-SEC-01 — Database credentials are committed to a public repository

**Severity: Critical**

Evidence:
- `backend/Configuration/connectionstrings.json`
- `backend/Configuration/connec.txt`
- `backend/Services/ImportExportService/appsettings.json`
- `.gitignore` does not exclude these configuration files.

The files contain SQL Server connection strings using the privileged `sa` account and plaintext
passwords. One file also identifies a developer machine SQL Server instance. The same privileged
login pattern is used across multiple databases.

**Impact:** Anyone who can read the public repository/history may obtain credentials. A shared
sysadmin login also defeats service-level database isolation and makes application audit controls
ineffective against a compromised service.

**Required remediation:**
1. Treat every exposed credential as compromised and rotate it immediately.
2. Create separate least-privilege database users for each service; reserve a separate migrator
   identity for migration operations.
3. Remove real connection strings from tracked files. Load them from environment variables,
   Windows DPAPI/user-secrets, or a managed secret store.
4. Remove the secrets from Git history after coordinating the history rewrite with all
   collaborators and deployments. Deleting the current file alone is not sufficient.
5. Add secret scanning to CI and fail builds on detected credentials.

### HEAD-SEC-02 — Public default JWT signing key can pass validation

**Severity: Critical**

Evidence:
- `backend/Platform.Host/appsettings.json`
- `backend/Services/AuthService/AuthService.Api/appsettings.json`
- `backend/Services/ImportExportService/appsettings.json`
- `backend/Services/AuthService/AuthService.Api/Program.cs`
- `backend/Services/AuthService/AuthService.Infrastructure/Erp.Auth.Infrastructure.Security/JwtTokenIssuer.cs`

The tracked application settings contain the same obvious placeholder signing key. Current checks
enforce a minimum length, but do not reject this exact placeholder or require an environment-specific
secret.

**Impact:** If a deployed environment uses the checked-in value, a person who knows the public
repository can sign tokens accepted by services configured with the same key. Depending on the
authorization claims and issuer/audience configuration, this can enable user/role impersonation.

**Required remediation:**
- Rotate the key in every environment and invalidate outstanding access/refresh sessions.
- Fail startup outside Development if the value is missing, equals the placeholder, or is not
  generated from a cryptographically secure random source.
- Keep separate secrets per environment and, where practical, per trust boundary.
- Add a test proving that a production configuration using the placeholder cannot start.
- Review token lifetime and key rotation/revocation behaviour as one release.

### HEAD-SEC-03 — Employee uploads are served before authentication

**Severity: High**

Evidence: `backend/Platform.Host/Program.cs` registers `UseStaticFiles` for the uploads root
before `UseAuthentication`, tenant security and authorization middleware.

**Impact:** Any file reachable under the static uploads path is served without the normal user,
company, employee or role authorization checks. This is unsuitable for employee documents,
signatures, profile information or other private records. It also bypasses read-only and
NoData role enforcement.

**Required remediation:**
- Stop serving private uploads through unrestricted static middleware.
- Use an authenticated file endpoint that verifies company membership, resource ownership,
  permission, content type, size and safe file name.
- Keep private files outside the public web root; use non-guessable object identifiers.
- Add tests for anonymous access, cross-company access, insufficient role access and Buyer Auditor
  access. All must be denied.
- Review existing upload files and repository history for personal data exposure.

### HEAD-SEC-04 — Swagger is enabled unconditionally in Platform.Host

**Severity: High**

Evidence: `backend/Platform.Host/Program.cs` calls `UseSwagger` and `UseSwaggerUI` without an
environment or authorization guard.

**Impact:** API surface and operational details are exposed in environments where the interactive
API documentation should not be public.

**Required remediation:** Enable Swagger only in Development or behind a restricted operations
policy/network. Add a production integration test that expects the Swagger UI and JSON endpoints
to be unavailable to unauthorised callers.

### HEAD-SEC-05 — Buyer Auditor read access is no longer explicitly scoped

**Severity: High**

Evidence:
- The latest commit removes `BuyerAuditorGuardMiddleware`, `AuditorRouteAllowList`,
  `ComplianceAccess`, `AuditorScopeService` and the compliance auditor controllers.
- The latest commit removes the ComplianceService projects, compliance frontend pages and
  `web/lib/services/compliance.ts`.
- `backend/Platform.Host/Security/ReadOnlyModeMiddleware.cs` permits all GET/HEAD/OPTIONS/TRACE
  methods for a role resolved to `ReadOnly`.

The new generic access mode blocks writes, but it does not recreate the old auditor-specific
allowlist, factory/work-location scope, rule-set scope, time-boxed scope, data-from boundary or
read-access audit trail. A Buyer Auditor with ReadOnly access can reach the same safe-method
endpoints as other users within the currently selected/authorized company.

**Impact:** The role is read-only in the HTTP-method sense, not a buyer-scoped assurance identity.
This can expose broader employee, attendance, leave and payroll reads than a buyer should receive.
Company-level tenant filtering does not replace factory-level and buyer-level data scoping.

**Required remediation:**
1. Do not use generic `ReadOnly` as the sole Buyer Auditor security policy.
2. Restore an explicit Buyer Auditor route allowlist and server-side scope resolution.
3. Require a non-empty explicit factory/work-location scope unless a separate audited
   grant-all permission is used.
4. Add buyer identity, company/factory scope, valid-from/to, report period and allowed standard
   checks to every auditor request.
5. Audit successful report views, exports, denied requests and scope changes.
6. Reintroduce the compliance/buyer capabilities as separately authorised modules; do not expose
   raw live HR/payroll endpoints to external auditors.
7. Add negative integration tests for every API prefix, every write method, cross-company,
   cross-factory, expired scope, revoked scope and empty scope.

### HEAD-SEC-06 — Authentication service CORS policy is overly permissive

**Severity: High (when the standalone AuthService is reachable by browsers)**

Evidence: `backend/Services/AuthService/AuthService.Api/Program.cs` configures a CORS policy
using `SetIsOriginAllowed(_ => true)` together with `AllowCredentials()`.

**Impact:** It allows arbitrary browser origins to participate in credentialed cross-origin
requests when this API is directly reachable. CORS is not an authorization boundary, but this is
unnecessarily broad for an identity service.

**Required remediation:** Use an explicit production origin allowlist, disable credentials unless
required by the chosen auth transport, and test the standalone AuthService separately from the
gateway deployment.

### HEAD-DATA-01 — Payroll reprocessing deletes prior payroll facts

**Severity: Critical**

Evidence: `backend/Services/PayrollService/PayrollService.Application/Handlers/PayrollHandlers.cs`,
`ProcessAsync`, forced reprocess path.

When `ForceReprocess` is true, the current code resets linked salary advance installments, deletes
earnings and deductions, and removes prior EmployeePayroll rows. The path does not first enforce
that the month is unlocked/unpaid/finalisation-safe.

**Impact:** A paid or approved month can be replaced in place; advance recovery and salary payment
records can become inconsistent; the former payroll calculation is not retained as an immutable
revision.

**Required remediation:** Reject reprocessing of locked, approved, finalised, paid or disbursed
runs. Introduce PayrollRun numbering and supersession instead of deletion. Store corrections in an
approved adjustment/reversal ledger. Add database protections for finalised payroll. Reconcile
salary payments and advances against run IDs.

### HEAD-DATA-02 — Non-attendance-based payroll can write synthetic attendance as approved

**Severity: Critical for factual reporting; policy use requires business review**

Evidence:
- `backend/Services/PayrollService/PayrollService.Application/SalaryProcessingModeProfiles.cs`
- `backend/Services/PayrollService/PayrollService.Application/Handlers/PayrollHandlers.cs`

The NonCompliance profile does not require approved attendance. When no monthly attendance summary
exists, the handler creates `SyntheticFullMonthAttendance` with `IsApproved = true`,
`PresentDays = totalDays` and zero absence/missing-punch values. Those values are copied to
EmployeePayroll.

**Impact:** A fixed-salary payment policy can be misrepresented as evidence that an employee
attended every working day. The legitimate rule "pay fixed salary regardless of attendance" must
not fabricate attendance facts.

**Required remediation:** Represent this as `AttendanceBasis = NotAttendanceBased`; do not write
synthetic present/absent/approved attendance counts. Keep source attendance and payment calculation
as separate fact domains. Every report must display the payment basis and must never treat
not-attendance-based payroll as attendance evidence.

### HEAD-DATA-03 — HR salary revision can overwrite historical salary

**Severity: Critical**

Evidence: `backend/Services/HRService/HRService.Infrastructure/Services/EmployeeService.cs`,
`UpdateSalaryAsync`, `ApplyCurrentSalaryAsync`, `TryUpdateSalaryRowAsync`.

When a current salary row exists and the amount changes, the existing row is updated in place.
A new effective-dated row is created only when the current row cannot be updated.

**Impact:** Earlier salary history can disappear, which can change the result or explanation of
historical payroll and audit reports.

**Required remediation:** Close the current salary row and insert a new effective-dated revision.
Record revision number, reason, actor and approval. Enforce non-overlapping effective periods.
Use one authoritative salary master for payroll and HR, with a controlled migration from the
duplicate salary tables.

### HEAD-ARCH-01 — Compliance documentation no longer matches the current runtime

**Severity: High**

The latest commit removes the ComplianceService and Buyer Auditor implementation while several
architecture and audit documents still describe these features as part of the current runtime or
as completed. The current root README also refers to a frontend directory named `hrhub/`, while
the repository contains `web/`.

**Required remediation:** Label documents as current-state, target-state or historical audit.
Update the README, runtime diagrams, run scripts, service catalogue and release claims to match
the current HEAD. Reintroduce removed compliance capabilities only through an approved target
design and tested migration.

### HEAD-OPS-01 — No automated CI workflow was found

**Severity: High**

The repository root listing has no `.github/workflows/` pipeline. Existing audit documents count
test attributes but state that they were not run. No runtime build/test result was obtained in
this review.

**Required remediation:** Add CI gates for:
- .NET restore/build/test across the solution and all test projects.
- Go test and vet for PunchDataService and ImportExportService.
- Frontend install, TypeScript check, ESLint and production build.
- EF pending model change and migration checks for every DbContext.
- Secret scanning, dependency vulnerability scanning and SBOM generation.
- Security integration tests for tenant isolation, access modes, uploads and Buyer Auditor scopes.

## 4. Architecture direction

Keep the core ERP as a **modular monolith initially**, with separately deployable services only
where independent scaling, reliability or deployment cadence justifies the operational cost.

Recommended boundaries:

| Domain | Ownership |
|---|---|
| Identity & access | Users, roles, permissions, sessions, MFA |
| Company & organization | Company, branch, factory, floor, line, section, cost centre |
| HR | Employee master, job assignment, salary history, employee lifecycle |
| Time & attendance | Raw punches, device ingestion, shifts, work intervals, daily attendance revisions |
| Leave | Calendars, holiday policy, leave requests and balances |
| Payroll | Payroll runs, payslips, earnings, deductions, payments and adjustment ledger |
| Accounts | Journals, payables, receivables, bank and reconciliation |
| Supply chain | Procurement, inventory and store |
| Manufacturing | Merchandising, cutting, production planning, sewing, finishing and quality |
| Shipment | Shipment planning, packing and dispatch |
| Compliance | Legal rule sets, assessments, findings, evidence and corrective actions |
| Buyer assurance | Buyer organizations, buyer scopes, buyer-specific rules/templates and immutable reports |
| Platform | API gateway, notifications, file storage, audit, outbox/inbox and reporting snapshots |

Boundary rules:
- Each domain owns its entities, DbContext, migrations and database write path.
- Other domains do not directly update another domain's database.
- Cross-domain workflows use versioned contracts and an outbox/inbox with idempotent consumers.
- Reporting uses governed read-only fact providers and immutable report snapshots.
- Company/factory/employee access is checked on the server for every request; UI route filtering is
  only a usability layer.
- Store timestamps in UTC/offset-aware form and retain the relevant business time zone; attendance
  work dates remain local business dates.
- Preserve original punches and approved corrections as separate records.
- A finalised payroll run or buyer report must never be silently recalculated in place.

## 5. Prioritized implementation plan

### P0 — Contain exposure and prevent factual loss

1. Rotate exposed SQL and JWT credentials; remove tracked secrets and add a secret scanner.
2. Replace SQL `sa` access with database/service-specific least-privilege users.
3. Protect uploads through an authenticated, tenant-aware download endpoint.
4. Disable Swagger outside Development or protected operations networks.
5. Restore explicit Buyer Auditor deny-by-default authorization before any external buyer access.
6. Reject unsafe payroll reprocessing and replace delete/recreate with run supersession.
7. Stop synthetic attendance from being written as approved attendance.
8. Make salary changes effective-dated and append-only.

### P1 — Establish repeatable engineering and deployment

1. Add CI for .NET, Go and Next.js.
2. Add SQL Server-backed integration tests for migrations, tenant filters, payroll state transitions
   and authorization.
3. Consolidate the local run modes and deployment configuration; make the gateway/Platform.Host
   responsibilities and ports unambiguous.
4. Replace production startup migrations/seeding with reviewed migration scripts and explicit
   deployment steps.
5. Add health/readiness endpoints, structured correlation IDs, service versions and operational
   logs without secrets or employee PII.

### P2 — Restore and complete the assurance model

1. Reintroduce Legal Compliance and Buyer Assurance as distinct authorization domains.
2. Enforce explicit company, factory/work-location, date and standard scopes.
3. Resolve employee job and salary facts as-of the report period.
4. Add persisted findings, evidence and corrective action plans.
5. Add immutable report snapshots with input/output hashes, data revisions, policy versions,
   calculation versions and application release identifiers.
6. Add external audit anchoring and independent verification for append-only audit histories.

### P3 — ERP domain completion

1. Add a first-class Factory/WorkLocation hierarchy and map existing free-text assignments.
2. Complete cross-module integration with versioned events, outbox/inbox and deduplication.
3. Complete workflow tests for HR, attendance, leave, payroll, accounts, procurement, inventory,
   production and shipment.
4. Add deployment rollback, backup/restore rehearsal, disaster recovery and observability runbooks.

## 6. Release gates

A release cannot be marked production-ready until all applicable gates pass:

- [ ] No plaintext production credential or placeholder signing key in tracked files or history.
- [ ] Production startup rejects unsafe/default secrets.
- [ ] Anonymous and cross-company access to private uploads is denied.
- [ ] Buyer Auditor has explicit scope and is denied all out-of-scope reads and all writes.
- [ ] Payroll reprocessing preserves prior runs and cannot mutate finalised/paid data.
- [ ] Non-attendance-based pay is not represented as attendance.
- [ ] Salary and job changes preserve effective-dated history.
- [ ] All .NET and Go tests pass; frontend type/lint/build checks pass.
- [ ] Database migration rehearsal and backup restore rehearsal pass in staging.
- [ ] Release notes and architecture documentation match the deployed commit.

## 7. Review limitations and next execution step

This is a static review of the public GitHub source and the latest commit diff. It is not a
penetration test, and this review did not execute the applications, build the .NET solution, run
Go/TypeScript tests, connect to SQL Server, apply migrations or inspect a live deployment.
The prior audit documents are useful engineering evidence but must be rechecked against current
HEAD, especially after the removal of the compliance implementation.

The next engineering step should be a P0 security/data-integrity branch with isolated changes and
automated regression tests. Do not combine credential rotation, destructive database migrations,
payroll data conversion and compliance restoration into one unreviewable release.

### HEAD-SEC-07 — Administrator can change Buyer Auditor access mode to Full

**Severity: High (authorization-control downgrade; endpoint permission checks remain a second layer)**

Evidence:
- `backend/Services/AuthService/AuthService.Infrastructure/Erp.Auth.Infrastructure.Services/RoleAdminService.cs`
  — `SetAccessModeAsync` allows callers in either `SuperAdmin` or `Admin` to change any
  non-SuperAdmin role's access mode to `Full`, `ReadOnly` or `NoData`.
- `backend/Services/AuthService/AuthService.Api/Erp.Auth.Api.Controllers/RolesController.cs`
  — the endpoint is protected by `Permission:auth.roles.write`.
- `backend/Services/AuthService/AuthService.Infrastructure/Persistence/Migrations/20261211120000_AddRoleAccessMode.cs`
  — the legacy `Buyer Auditor` role is initially migrated to `ReadOnly`.
- The same latest commit removes the earlier Buyer Auditor-specific guard and scope middleware.

**Impact:** A user with the Admin role and `auth.roles.write` can change the Buyer Auditor role from
ReadOnly to Full. The generic ReadOnly middleware then stops blocking writes for users with that
role. Per-endpoint permissions still apply, so this does not automatically prove unrestricted
write access; however, it removes a defence-in-depth restriction exactly where an external auditor
role needs a non-overridable read-only boundary. The access-mode mutation also does not visibly set
`UpdatedBy` in this method, and no dedicated immutable security-event write is visible in the
method.

**Required remediation:**
1. Make Buyer Auditor an immutable restricted access class in code; generic role access-mode
   changes must not weaken it.
2. Require SuperAdmin (or a distinct security-administrator permission with step-up/MFA and
   second approval) to change high-impact access modes.
3. Record before/after values, actor, reason, time, request/correlation ID and target role in an
   append-only security audit log.
4. Enforce separation-of-duties: a user must not change the access mode of a role they can assign
   to themselves or control.
5. Add integration tests: Admin cannot set Buyer Auditor to Full; a Buyer Auditor still cannot
   mutate any module endpoint; any permitted mode change is audited.

### HEAD-SEC-08 — The global read-only guard exempts the entire Auth route prefix

**Severity: Medium (self-service exception needs a precise allowlist)**

Evidence: `backend/Platform.Host/Security/ReadOnlyModeMiddleware.cs` calls `next` for every
request whose path starts with `/api/v1/auth`. This includes intended self-service operations such
as profile and password updates, profile-picture upload/removal and 2FA management, not only
login, refresh and logout.

**Impact:** This is broader than the middleware comment's description of the exemption. It may be
intentional to preserve user self-service, but the exception is path-wide rather than endpoint-
specific. A future mutating endpoint placed under this prefix will bypass ReadOnly and NoData
method restrictions without an explicit review.

**Required remediation:** Replace the broad prefix bypass with a method/path allowlist for the
specific session and self-service endpoints that must remain available. Test every mutating
`/api/v1/auth/*` endpoint under Full, ReadOnly and NoData modes.
