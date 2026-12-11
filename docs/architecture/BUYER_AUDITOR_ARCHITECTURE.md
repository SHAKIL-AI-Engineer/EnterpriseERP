# Independent Buyer Auditor Architecture (Phase 2 — design only)

Closes CB-01, CB-03, CB-05 (buyer side), CB-06, CB-08 and CB-10. Replaces the auditor parts of `ComplianceService` (`AuditorScope`, `auditor/*` routes, `BuyerAuditorGuardMiddleware`) with a separate **Buyer module** and **Buyer Portal**, while reusing their proven patterns.

## 1. Principles

1. **Buyer is a separate domain.** It has its own module (`BuyerService.*` projects hosted in Platform.Host), its own database `BuyerServiceDB`, its own SQL login and its own permission namespace `buyer.*` (ADR-002).
2. **Buyer auditors only ever see snapshots.** They never see live operational data (ADR-010).
3. **Deny by default:** no active scope, a blank factory list, an expired scope or a revoked scope all mean 403.
4. **A Buyer Auditor account has no internal permissions** and cannot be given any (an assignment-time validator).
5. **A buyer report never changes facts.** It is a projection of facts through a field mapping. Hours are never reduced or invented (ADR-012).

```mermaid
flowchart LR
  subgraph Internal["Internal (factory staff)"]
    BA["Buyer Relationship Admin"]
    BRM["Buyer Report Manager"]
  end
  subgraph Portal["Buyer Portal /buyer-portal (separate layout + audience)"]
    AUD["Buyer Auditor"]
  end
  BA -->|create org, auditors, scopes| BUY[(BuyerServiceDB)]
  BRM -->|rules, templates, generate + finalise snapshots| BUY
  FP["Fact Provider (read-only)"] --> GEN["Buyer Report Engine"] --> BUY
  AUD -->|read snapshots in scope| BUY
  AUD -.->|"✖ HR / Payroll / Attendance / Compliance APIs"| X[403 + audit]
```

## 2. Buyer organisations — `BuyerOrganizations` **[new]**

| Column | Notes |
|---|---|
| `Id` PK, `Code` (unique), `Name`, `Programme` (for example amfori BSCI, WRAP, SLCP, RSC, or the buyer's own code) | |
| `Status` (`Active/Suspended/Ended`) | Suspending one revokes every scope immediately. |
| `ContactEmail`, `CreatedBy`, `CreatedAtUtc` | |

The link to companies is `BuyerCompanyRelationships (BuyerId, CompanyId, ValidFrom, ValidTo, Status)`, which records which factories' companies actually supply this buyer.

## 3. Buyer auditor accounts — `BuyerAuditorUsers` **[new]**

| Column | Notes |
|---|---|
| `Id` PK, `UserId` (Auth user, unique), `BuyerId` FK | One auditor belongs to **exactly one** buyer. |
| `AuditFirm`, `Designation`, `Status` | |
| `AccountExpiresOn` | The Auth user is disabled automatically after this date. |
| `CreatedBy`, `CreatedAtUtc`, `DeactivatedBy/AtUtc/Reason` | |

Auth side (AuthService **[improve]**): `UserType = BuyerAuditor`; only the role `Buyer Auditor` (or `Buyer Lead Auditor`) is assignable. Login is at `/buyer-portal/login`. Tokens use audience `Erp.BuyerPortal`, a 15-minute access token and an 8-hour refresh token with absolute session expiry, plus mandatory 2FA. The `X-Company-Id` header is still used, but the company must be in the auditor's scope.

## 4. Buyer roles

| Role | Type | Purpose |
|---|---|---|
| Buyer Relationship Admin | Internal | Manages buyer orgs, auditor accounts and buyer scopes. |
| Buyer Report Manager | Internal | Maintains buyer rule sets, templates and field mappings. Generates and finalises buyer snapshots. |
| Buyer Lead Auditor | External | Reads and exports snapshots in scope, and can request a regenerated snapshot (request only). |
| Buyer Auditor | External | Reads snapshots in scope. Export only if the scope allows it. |

## 5. Factory access assignments — `BuyerAccessScopes` **[new]** (replaces `compliance.AuditorScopes` **[existing]**)

| Column | Notes |
|---|---|
| `Id` PK, `BuyerAuditorUserId` FK, `BuyerId` FK (denormalised, CHECK matching the auditor's buyer) | |
| `CompanyId` | Must have an active `BuyerCompanyRelationships` row. |
| `FactoryIdsJson` | **Required non-empty.** There is no "all factories" option for buyers (stricter than compliance). |
| `ReportTypesJson` | Required non-empty: which snapshot types are visible. |
| `BuyerRuleSetIdsJson` | Required non-empty, and limited to this buyer's rule sets. |
| `CanExport bit` | Default 0. |
| `DataFromDate`, `DataToDate` | The period of data visible. Both are required. |
| `ValidFromDate`, `ValidToDate` | Maximum 366 days **[existing rule]**. |
| `Reason`, `GrantedBy`, `GrantedAtUtc`, `RevokedBy`, `RevokedAtUtc`, `RevokeReason` | **[existing pattern]** |

Constraints: `CHECK (FactoryIdsJson <> '[]' AND ReportTypesJson <> '[]' AND BuyerRuleSetIdsJson <> '[]')` and `CHECK (ValidToDate >= ValidFromDate)`. Class F.

**Resolution:** union over active scopes, where a blank list contributes nothing (CB-01 fix). The check is **per snapshot**: the snapshot's factories must be a subset of allowed factories, its type allowed, its rule set allowed, and its period inside `[DataFromDate, DataToDate]`.

## 6. Scope expiry and revocation

- **Expiry** is evaluated on every request against the Asia/Dhaka date (`AuditorScopeService.Today()` **[existing]**).
- **Revocation** takes effect immediately. Scopes are re-read on every request; there is no long cache. Redis may cache for at most 60 s and is invalidated by a `ScopeRevoked` event.
- **Account kill switch:** deactivating a `BuyerAuditorUsers` row or suspending a `BuyerOrganizations` row calls the existing Auth session revocation (`LiveSessionMiddleware` **[existing]**, and the JWT `OnTokenValidated` user-active check **[existing]**).
- A daily job disables auditor accounts past `AccountExpiresOn` and emails the Buyer Relationship Admin 14 days before scopes expire.

## 7. Buyer rule sets — `BuyerRuleSets` / `BuyerRuleVersions` / `BuyerRuleDefinitions` **[new]**

They mirror the compliance rule model **[existing pattern]** in `BuyerServiceDB`, with `BuyerId` added:

- `BuyerRuleSets (Id, BuyerId FK, Code, Name, SourceUrl)` with unique `(BuyerId, Code)`.
- `BuyerRuleVersions (Id, BuyerRuleSetId FK, VersionNo, Status Draft/Verified/Published/Retired, EffectiveFrom/To, ContentHash, Published*)`.
- `BuyerRuleDefinitions (Id, BuyerRuleVersionId FK, Code, Kind, ParametersJson, Severity, Citation)`. `Kind` reuses the existing evaluator names (`Evaluators.cs` **[existing]**), so there is no second engine.
- The same triggers as compliance: rules are editable only in Draft, and a version's status is irreversible.
- **Migration:** existing `compliance.RuleSets WHERE Category='Buyer'` are copied with the same `VersionNo` and `ContentHash`, mapped to a `BuyerOrganizations` row by programme, then retired in compliance.

Permission `buyer.rules.publish` (Buyer Report Manager). Compliance roles **cannot** publish buyer rules, and buyer roles cannot publish legal rules.

## 8. Report templates and field mappings

`BuyerReportTemplates` **[new]**

| Column | Notes |
|---|---|
| `Id`, `BuyerId`, `Code`, `ReportType` (one of the base report builders: AttendanceSummary, WeeklyHours, PayrollRegister, LeaveRegister, JobCard, Findings) | The base data comes from the existing builders in `ReportComposer` **[existing]**. |
| `VersionNo`, `Status` (Draft/Published/Retired), `ContentHash`, `Published*` | It is immutable after publish, like rules. |
| `Layout` (column order, headings, language en/bn, logo), `OutputFormats` | |

`BuyerFieldMappings` **[new]** (children of a template version)

| Column | Notes |
|---|---|
| `TemplateVersionId`, `Seq`, `SourceField` (from an **allow-listed field catalogue**), `TargetHeading`, `Format` (date and number masks), `Transform` | `Transform` is restricted to **presentational** functions: `format`, `rename`, `mask` (for example last 4 of the ID), `unitConvert` (minutes → hh:mm), `bucket`. Arithmetic on facts (`subtract`, `cap`, `scale`) is **not** allowed (ADR-012). |

Field catalogue (default-deny; anything not listed cannot be mapped):

| Field | Default visibility to buyer |
|---|---|
| EmployeeCode, CardNo, Name, Gender, Designation, Department, Factory, Line, JoinDate, Age band | ✔ |
| DateOfBirth | Masked to year unless a template flag allows it with a reason. |
| NID, phone, address, bank account, emergency contacts, photo, signature | ✖ never mappable |
| Daily first-in, last-out, worked/break/OT minutes, status, missing-punch flag, correction count | ✔ |
| Basic, gross, OT rate and amount, deductions, net, paid date | Configurable per template (some programmes require wage evidence). |
| Correction details (before/after) | ✔ count by default. Detail only if the template allows it. |

## 9. Restricted employee data access

- The Buyer Report Engine runs the base builder, then **projects** through the template's mappings. Only mapped fields reach the snapshot payload, so an unmapped field cannot leak through the API because it is never stored.
- An architecture test asserts that buyer DTOs and payloads contain only catalogue fields (CB-10).
- There are no employee search endpoints for buyers beyond the employees present in a snapshot they may read.

## 10. Buyer report snapshots — `BuyerReportSnapshots` **[new]**

The common contract is in [REPORT_SNAPSHOT_DESIGN.md](REPORT_SNAPSHOT_DESIGN.md). Buyer specifics:

- Extra columns: `BuyerId`, `TemplateVersionId`, `BuyerRuleVersionIdsJson`, `RequestedByAuditorId` (if requested through the portal).
- **Generation and finalisation are internal actions** (Buyer Report Manager). An auditor may *request* a regeneration (`BuyerSnapshotRequests`); they cannot trigger computation on live data themselves.
- Finalised snapshots are class A (trigger). A regeneration is a new revision that references the prior one.
- The portal lists only `Status = Finalized` snapshots in scope.

## 11. Access and export audit logs — `BuyerReportAccessLogs` **[new]** + `AuditEvents`

| Column | Notes |
|---|---|
| `Id bigint`, `SnapshotId`, `BuyerId`, `AuditorUserId`, `Action (View/Export/Download/Denied)`, `Format`, `DownloadTokenId`, `FileSha256`, `IpAddress`, `UserAgent`, `OccurredAtUtc`, `CorrelationId` | Class A. A copy goes to `AuditEvents` (`Module='Buyer'`). |

The factory can show the buyer its own access history (`GET /buyer-portal/api/access-log/mine`).

## 12. Portal and API

Front end: the Next.js route group `(buyer)/buyer-portal/*` with its own layout, login, snapshot list, snapshot viewer and download. There are no internal navigation links, and the internal app shell is not loaded.

| Method and route (`/api/v1/buyer-portal`) | Who | Check |
|---|---|---|
| `POST /auth/login`, `/auth/verify-2fa`, `/auth/refresh`, `/auth/logout` | Buyer users | Audience `Erp.BuyerPortal`, UserType BuyerAuditor |
| `GET /me`, `GET /me/scopes` | Buyer users | — |
| `GET /snapshots?company=&factory=&type=` | Buyer users | Scope filter |
| `GET /snapshots/{id}` | Buyer users | Per-snapshot scope check |
| `POST /snapshots/{id}/downloads` → `{token, expiresIn}` | Buyer users with `CanExport` | Scope + export flag |
| `GET /downloads/{token}` | Bearer of a one-time token (60 s, single use, bound to user and IP) | Logged |
| `POST /snapshot-requests` | Buyer Lead Auditor | Scope |
| `GET /access-log/mine` | Buyer users | Own rows |

Internal buyer administration (`/api/v1/buyer/*`, audience `Erp.Platform`): `orgs`, `auditors`, `scopes`, `rule-sets`, `templates`, `snapshots` (generate, finalise), `requests`.

**Gateway rule:** `/api/v1/buyer-portal/*` is the **only** prefix accepted for audience `Erp.BuyerPortal`. Every other controller requires audience `Erp.Platform`. This replaces the route allow-list in `AuditorRouteAllowList` **[existing]**, which currently also lets non-`/api` paths through (CB-06). The guard middleware is kept as a second line of defence.

## 13. API authorization matrix

| API | Buyer Auditor | Buyer Lead Auditor | Buyer Report Manager | Buyer Relationship Admin | Compliance roles | HR/Payroll roles | Super Admin |
|---|---|---|---|---|---|---|---|
| `buyer-portal/snapshots` read | ✔ scope | ✔ scope | ✖ (internal API instead) | ✖ | ✖ | ✖ | ✖ |
| `buyer-portal/downloads` | if CanExport | if CanExport | ✖ | ✖ | ✖ | ✖ | ✖ |
| `buyer-portal/snapshot-requests` | ✖ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| `buyer/orgs`, `buyer/auditors`, `buyer/scopes` | ✖ | ✖ | read | ✔ | ✖ | ✖ | ✔ (audited) |
| `buyer/rule-sets`, `buyer/templates` | ✖ | ✖ | ✔ (publish) | read | ✖ | ✖ | read |
| `buyer/snapshots` generate / finalise | ✖ | ✖ | ✔ | ✖ | ✖ | ✖ | ✖ |
| `api/v1/employees`, `attendance`, `payroll`, `leave`, `shifts` | ✖ (audience) | ✖ | per internal role | per internal role | ✖ | ✔ | ✔ |
| `api/v1/compliance/*` | ✖ (audience) | ✖ | ✖ | ✖ | ✔ | ✖ | ✔ |
| `/uploads/*`, `/swagger/*` | ✖ | ✖ | ✖ | ✖ | via authorised file API | via authorised file API | ✔ (dev only) |

## 14. Sequence — auditor downloads a report

```mermaid
sequenceDiagram
  participant A as Buyer Auditor
  participant GW as Gateway
  participant P as Buyer Portal API
  participant SR as ScopeResolver
  participant S as BuyerReportSnapshots
  participant L as Access log / Audit
  A->>GW: POST /api/v1/buyer-portal/snapshots/{id}/downloads (aud=Erp.BuyerPortal)
  GW->>P: forward
  P->>SR: check(auditor, snapshot.company, factories, type, ruleSet, period, CanExport, expiry)
  alt allowed
    P->>S: read finalised snapshot (no recomputation)
    P->>L: Export requested (tokenId)
    P-->>A: {token, expiresIn: 60}
    A->>P: GET /downloads/{token}
    P->>L: Download (fileSha256)
    P-->>A: rendered file + X-Snapshot-Id + X-Output-Hash
  else denied
    P->>L: Denied (reason)
    P-->>A: 403
  end
```
