# Security and Authorization Architecture (Phase 2 — design only)

Builds on the existing tenant security (`Erp.BuildingBlocks.CommonSecurity` **[existing]**), JWT with per-request user-active check **[existing]** and permission policies **[existing]**.

## 1. Authentication

| Aspect | Design |
|---|---|
| Identity store | One ASP.NET Identity store in AuthServiceDB **[existing]**. Add `UserType ∈ {Internal, BuyerAuditor, Service}` (ADR-004). |
| Token | JWT signed with an asymmetric key (RS256 / ES256) held outside source control. Today it is a symmetric placeholder key (RA-01). With an asymmetric key, the Go services can validate without holding a signing secret. |
| Audiences | `Erp.Platform` (internal, existing string), `Erp.BuyerPortal` (new), `Erp.Service` (machine-to-machine for Go services and jobs). Each API declares accepted audiences, and mismatches return 401. |
| Lifetimes | Internal: 30 min access / 12 h refresh (sliding, absolute 7 days). Compliance roles: the same, with 2FA. Buyer: 15 min / 8 h absolute, with 2FA required. |
| Session revocation | `LiveSessionMiddleware` **[existing]** plus the JWT `OnTokenValidated` DB check **[existing]**. Add a `SecurityStamp` claim that is compared on each request (cached for at most 60 s), so a password change, role change, scope revoke or deactivation kills tokens within 60 s. |
| 2FA | `enable-2fa` / `verify-2fa` **[existing]**. It becomes mandatory for SuperAdmin, System Admin, all Compliance roles, Payroll approvers and all Buyer users. |
| Cookies | An HttpOnly, Secure, SameSite=Strict cookie for the web app. The refresh token is rotated on use with reuse detection. |

## 2. RBAC model

```mermaid
flowchart LR
  U[User] -->|has| R[Roles]
  R -->|grant| P["Permissions (codes)"]
  U -->|has| SC["Scopes: company, factory, work location; compliance scope; buyer scope"]
  P & SC --> D{Decision}
  D -->|both pass| ALLOW
  D -->|either fails or missing| DENY
```

- **Permission codes** are the unit of authorization (`Permission:<code>` policies through `PermissionAuthorizationPolicyProvider` **[existing]**). The role-list policies in `Program.cs:260-345` **[existing]** are converted to permission codes, so roles are data, not code.
- **Scope** is a separate dimension. A permission without a matching scope is denied.
- **Deny by default:** the fallback policy is authenticated **[existing]**. Add an analyser and test that fails the build if any controller action has neither an explicit `Permission:*` policy nor `[AllowAnonymous]`, which replaces the implicit `HrAccessFilter` module fallback **[existing]**.
- **Segregation of duties** is enforced in handlers and DB CHECKs: requester ≠ approver for attendance corrections, salary revisions, payroll approval, adjustment ledger entries, rule verification, and CAP verification.

## 3. Isolation layers

| Layer | Mechanism | Status |
|---|---|---|
| Company | `X-Company-Id` validated against `UserCompanyAccess` (`TenantMiddleware`) **[existing]**. `TenantDbContext` query filter and write validation **[existing]**. | Keep. Remove the SuperAdmin bypass for business writes: SuperAdmin gets explicit company access rows, and the bypass is only for system jobs. |
| Factory | New `UserFactoryAccess (UserId, CompanyId, FactoryId, ValidFrom, ValidTo)`. An `X-Factory-Id` header is optional for UI context. **Data queries filter by the factory of the as-of assignment version.** A `FactoryScopeFilter` is added to HR, Attendance and Payroll queries through a scoped `IFactoryScope`. | New |
| Work location | Optional narrowing inside a factory (legacy `WorkLocation` strings). Never widens. | New |
| Compliance scope | `ComplianceAccessScopes` (COMPLIANCE_ARCHITECTURE §4). | New |
| Buyer scope | `BuyerAccessScopes` (BUYER_AUDITOR_ARCHITECTURE §5). | New, replaces `AuditorScopes` |
| Row ownership (IDOR) | Every by-ID endpoint loads through the filtered DbContext, and a cross-company ID returns 404. Request DTO `CompanyId`/`EmployeeId` are checked by `HrAccessFilter.CheckObject` **[existing]**. Extend the same check to factory. | Improve |

**Empty-scope rule (all scope types):** an empty list means *nothing*. "All" is a separate, explicit flag that needs a dedicated grant permission and is audited.

## 4. Field-level permissions

| Field class | Examples | Permission |
|---|---|---|
| Basic identity | Name, code, designation, department, factory, line | `hr.employees.read` |
| Personal sensitive | NID, birth certificate, DOB, phone, address, emergency contacts | `hr.employees.pii.read` |
| Biometric / images | Photo, signature | `hr.employees.images.read` (served only through an authorised file endpoint, RA-04) |
| Bank | Account number, branch | `payroll.bank.read` (masked unless held) |
| Salary | Gross, basic, components, history | `payroll.salary.read` |
| Payroll results | Payslip lines | `payroll.payslip.read` (own payslip for employees) |

This is implemented by **projection DTOs per permission set** (a read service chooses the DTO), never by nulling fields in a full entity after the fact. Exports use the same projections. Buyer projections are governed by the field catalogue (BUYER §8).

## 5. API authorization rules

1. Every endpoint has an explicit permission policy, verified by the analyser test.
2. Every endpoint resolves scope through `IScopeResolver`. There is no ad-hoc company check in controllers.
3. Actor IDs come only from the token (`ITenantContext.UserId`). Parameters such as `adminId`, `approvedBy` and `processedBy` in requests are removed (DI-05).
4. Audience is checked per controller group (internal vs buyer portal).
5. Mutations on protected entities go through application commands that write revisions and audit events. Generic `PUT` on protected entities is not allowed.
6. Rate limits: per user and per IP (the existing per-IP limiter **[existing]**). Stricter limits apply to export and download endpoints.

## 6. Report download security

- An export request returns a **one-time download token** (random 256-bit, stored hashed, 60 s TTL, bound to user, snapshot and IP), never a public path.
- The file is rendered from the **finalised snapshot**, never from live data. The response headers include `X-Snapshot-Id` and `X-Output-Hash`, and the PDF footer shows the snapshot ID, revision, generation time and a verification hash.
- Files are not stored under `wwwroot` or `/uploads`. If cached, they live in private storage keyed by snapshot ID.
- Every request, issue and download is logged (`ReportAccessLogs` + `AuditEvents`).

## 7. Token expiry and access revocation

| Event | Effect | Latency |
|---|---|---|
| User deactivated or deleted | `OnTokenValidated` rejects **[existing]** | Next request |
| Role or permission changed | SecurityStamp mismatch | ≤ 60 s |
| Compliance or buyer scope revoked or expired | `IScopeResolver` re-reads per request | Next request |
| Buyer org suspended | All its auditors' scopes inactive, plus a SecurityStamp bump | Next request |
| Password reset | Refresh tokens revoked, SecurityStamp bump | Next request |

## 8. Audit logging

Logged to `AuditEvents` (DATA_INTEGRITY §10) with actor, user type, roles, company, factory, resource, record ID, revision, old/new value (for data changes), reason, approval reference, source, IP, user agent and correlation ID:

- authentication: login success and failure, 2FA, refresh reuse detected, logout;
- authorization denials (403) on business endpoints (this extends `AccessDenied` **[existing]**);
- every create or approval of revisions, corrections, salary, assignments, payroll state changes and adjustments;
- every report view, export and download;
- every role, permission and scope change;
- admin actions: backup, restore request, migration run, user management.

`AdministratorAuditMiddleware` **[existing]** stays as the technical request log. It is not the business audit trail.

## 9. Permissions matrix

✔ allowed within scope · R read-only · ✖ denied · A audited break-glass (time-boxed, reason, second approver)

| Capability | Super Admin | System Administrator | HR Admin | HR Officer | Attendance Officer | Payroll Officer | Compliance Manager | Compliance Auditor | Buyer Auditor |
|---|---|---|---|---|---|---|---|---|---|
| Manage users, roles, permissions | ✔ | ✔ (no business-role grants to self) | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Server config, backups, migrations, health | ✖ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Database restore | ✖ | request (needs second approver) | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Company / factory master data | ✔ | ✖ | R | R | R | R | R | ✖ | ✖ |
| Employee basic read | ✔ | ✖ | ✔ | ✔ | ✔ | ✔ | R | ✖ | snapshot fields only |
| Employee PII read | A | ✖ | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Employee create / update | A | ✖ | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Assignment change (transfer, promotion) request / approve | A | ✖ | ✔ / ✔ | ✔ / ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Salary revision request / approve | A | ✖ | ✔ / ✔ | ✔ / ✖ | ✖ | R / ✖ | ✖ | ✖ | ✖ |
| Raw punches read | ✔ | ✖ | R | R | ✔ | ✖ | R | ✖ | ✖ |
| Supersede raw punch | ✖ | ✖ | ✖ | ✖ | ✔ (reason, second approver) | ✖ | ✖ | ✖ | ✖ |
| Attendance process | ✖ | ✖ | ✔ | ✖ | ✔ | ✖ | ✖ | ✖ | ✖ |
| Attendance correction request / approve | A | ✖ | ✔ / ✔ | ✔ / ✖ | ✔ / ✖ | ✖ | ✖ | ✖ | ✖ |
| Monthly attendance approve | ✖ | ✖ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Payroll process / reprocess (unfinalised) | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ | ✖ | ✖ | ✖ |
| Payroll approve / finalise | ✖ (A for unlock) | ✖ | ✔ (≠ processor) | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Payroll adjustment request / approve | ✖ | ✖ | ✖ / ✔ | ✖ | ✖ | ✔ / ✖ | ✖ | ✖ | ✖ |
| Payslip / salary sheet read | R | ✖ | ✔ | ✖ | ✖ | ✔ | R (snapshot) | R (snapshot) | snapshot fields only |
| Bank sheet export | ✖ | ✖ | ✔ | ✖ | ✖ | ✔ | ✖ | ✖ | ✖ |
| Legal rules draft / publish | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ / ✔ | ✖ | ✖ |
| Compliance assessment run / finalise | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ / ✔ | ✖ | ✖ |
| Findings / evidence / CAP | ✖ | ✖ | contribute evidence | contribute evidence | ✖ | ✖ | ✔ | comment | ✖ |
| Compliance snapshots read / export | R | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ | ✔ (scope, expiry) | ✖ |
| Buyer snapshots read / export | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ (scope, expiry, CanExport) |
| Grant compliance scope | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ | ✔ | ✖ | ✖ |
| Grant buyer scope | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ (Buyer Relationship Admin role) |
| Audit log read / verify | ✔ | verify only | ✖ | ✖ | ✖ | ✖ | ✔ (compliance chain) | ✖ | own access log only |

### System administration vs business data access

- **System Administrator** runs the platform (servers, services, backups, migrations, users) and has **no business-data permissions**. It cannot read salaries or PII and cannot approve anything. User management cannot grant a business role to oneself (a self-grant check), and every grant is audited.
- **Super Admin** is a *business* super-user for configuration. It does **not** bypass segregation of duties: it cannot finalise payroll, publish rules or finalise snapshots. Its access to PII and business edits is **break-glass** (A): time-boxed, with a reason, a second approver and an audit event.
- The current code treats SuperAdmin as a company-filter bypass (`TenantDbContext.BypassCompanyFilter` **[existing]**). The design restricts the bypass to `Service` principals (background jobs) and gives SuperAdmin explicit company access rows.

## 10. Security test catalogue (Phase 6)

- Every route: anonymous returns 401, the wrong audience returns 401, a missing permission returns 403. This is generated from the endpoint data source.
- IDOR: a cross-company ID returns 404, a cross-factory ID returns 404, a cross-buyer snapshot returns 403.
- Empty scope denies, an expired scope denies, and a revoked scope denies on the next request.
- A buyer token on internal APIs returns 401. A compliance user on buyer APIs returns 403.
- Segregation of duties: self-approval is rejected for every approval type.
- Field-level: a role without `pii.read` never receives NID or phone, in either API or export.
- Downloads: the token is single use, expires, and is bound to user and IP.
- `/uploads`, `/swagger` in Production: 401 or 404.
