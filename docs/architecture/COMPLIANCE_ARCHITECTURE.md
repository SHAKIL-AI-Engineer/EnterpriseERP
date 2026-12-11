# Independent Compliance Architecture (Phase 2 — design only)

Closes CB-01, CB-02, CB-04, CB-05 (compliance side), CB-07, CB-09 and CB-11. Builds on the existing `ComplianceService` **[existing]** rather than replacing it. The Buyer domain is in [BUYER_AUDITOR_ARCHITECTURE.md](BUYER_AUDITOR_ARCHITECTURE.md).

## 1. Scope of the Compliance domain

**Compliance = the factory's own legal and regulatory assurance** (Bangladesh Labour Act 2006 and Rules 2015, wage board gazettes, fire and building rules where data exists). It answers "are we compliant with the law?" It is used by internal compliance staff and by internal or external **compliance auditors** engaged by the factory. It is **not** buyer auditing.

```mermaid
flowchart LR
  FP["Fact Provider (read-only, as-of)"] --> ENG["Compliance Engine (existing Engine.cs/Evaluators.cs)"]
  RS["Legal Rule Sets + published versions"] --> ENG
  ENG --> AS[ComplianceAssessment]
  AS --> FD[ComplianceFindings]
  FD --> EV[ComplianceEvidence]
  FD --> CAP[CorrectiveActionPlans]
  AS --> SNAP["ComplianceReportSnapshots (immutable)"]
  SNAP --> EXP["Exports (signed download)"]
  EXP --> LOG["Report access log → AuditEvents"]
```

## 2. Identity

- Compliance users are **internal** users (`UserType = Internal`) in the single Auth store **[existing]** (ADR-004).
- A compliance role does **not** imply any HR, Payroll or Buyer permission. Roles are disjoint by construction: the seeder never grants cross-domain permissions, and an assignment-time validator rejects combining `Buyer Auditor` with any internal role.
- 2FA is **mandatory** for Compliance Manager and Compliance Auditor (`verify-2fa` **[existing]**).
- An external compliance auditor hired by the factory (for example a third-party social auditor working for the factory, not for a buyer) gets an internal account with `UserType = Internal`, role `Compliance Auditor`, an **expiring** compliance scope, and read-only snapshot access.

## 3. Roles and permissions

| Role | Purpose |
|---|---|
| Compliance Manager | Owns legal rule sets, publishes versions, grants compliance scopes, finalises assessments, closes CAPs. |
| Compliance Officer | Drafts rules, runs assessments, records findings and evidence, drafts CAPs. |
| Compliance Auditor | Read-only review of finalised snapshots, findings and CAP status within scope. Can add review comments. |

Permission codes (replacing and extending the current `compliance.*` codes **[existing]**):

| Code | Manager | Officer | Auditor |
|---|---|---|---|
| `compliance.rules.read` | ✔ | ✔ | ✔ |
| `compliance.rules.draft` | ✔ | ✔ | ✖ |
| `compliance.rules.verify` | ✔ | ✔ (not on own draft) | ✖ |
| `compliance.rules.publish` | ✔ | ✖ | ✖ |
| `compliance.rules.retire` | ✔ | ✖ | ✖ |
| `compliance.preaudit.read` (live dashboard) | ✔ | ✔ | ✖ |
| `compliance.assessment.run` | ✔ | ✔ | ✖ |
| `compliance.assessment.finalize` | ✔ | ✖ | ✖ |
| `compliance.findings.write` | ✔ | ✔ | ✖ |
| `compliance.evidence.write` | ✔ | ✔ | ✖ |
| `compliance.cap.write` | ✔ | ✔ | ✖ |
| `compliance.cap.close` | ✔ | ✖ | ✖ |
| `compliance.snapshot.read` | ✔ | ✔ | ✔ |
| `compliance.snapshot.export` | ✔ | ✔ | ✔ (logged) |
| `compliance.scopes.manage` | ✔ | ✖ | ✖ |
| `compliance.auditlog.read` | ✔ | ✖ | ✖ |

Removed from Compliance: `compliance.auditors.manage` and `compliance.auditor.*` move to the Buyer domain (`buyer.*`). Compatibility aliases are kept for one release.

## 4. Company / factory scope — `ComplianceAccessScopes` **[new]**

| Column | Notes |
|---|---|
| `Id` PK | |
| `UserId` | Auth user. |
| `CompanyId` | Required. |
| `FactoryIdsJson` | **Required non-empty** unless `AllFactories = 1`. |
| `AllFactories bit` | Setting it requires `compliance.scopes.grant-all`. |
| `WorkLocationsJson` | Optional narrowing inside factories. Empty means *no further narrowing* **within the listed factories**; it never widens beyond them. |
| `ValidFromDate`, `ValidToDate` | Local dates (Asia/Dhaka). Maximum 366 days for `Compliance Auditor`. Managers and Officers may be open-ended (`ValidToDate` NULL) but are reviewed yearly. |
| `Reason`, `GrantedBy`, `GrantedAtUtc`, `RevokedBy`, `RevokedAtUtc`, `RevokeReason` | As in the existing `AuditorScope` **[existing pattern]**. |

Constraints: `CHECK (AllFactories = 1 OR (FactoryIdsJson IS NOT NULL AND FactoryIdsJson <> '[]'))`. Class F (only revocation fields change after grant).

Resolution (`IScopeResolver`): the effective factories are the **union of factory sets of active scopes**. A scope with an empty set contributes **nothing**. No active scope means 403 plus an audited denial.

## 5. Legal Rule Sets and versions — reuse `RuleSets` / `RuleSetVersions` / `RuleDefinitions` **[existing]**

The existing model is kept. Changes:

| Change | Reason |
|---|---|
| Move to `ComplianceServiceDB` (CB-11). | Ownership. |
| `RuleSets.Category` is restricted to `Legal`. Existing `Buyer` rows are copied to the Buyer domain and set `Retired` here (BUYER §6). | Separation. |
| Add a trigger on `RuleSetVersions`: a non-Draft row may only change `Status → Retired`, `EffectiveTo` and `RetiredAt` (CB-07). | DB-level immutability. |
| Add `RuleSetVersions.EngineMinVersion` (the evaluator version the rules need). | Calculation compatibility. |
| `ContentHash` is re-verified nightly (DATA_INTEGRITY §11). | Tamper detection. |
| Register every published version in `PolicyVersionRegistry` (DATABASE_VERSIONING_DESIGN). | Snapshot references. |

### Publication workflow

```mermaid
stateDiagram-v2
  [*] --> Draft: compliance.rules.draft
  Draft --> Draft: edit rules (trigger allows only in Draft)
  Draft --> Verified: every rule verified (verify ≠ author)
  Verified --> Published: compliance.rules.publish (Manager) — ContentHash set, registry row
  Published --> Retired: newer version published or retire action (EffectiveTo set)
  Retired --> [*]
```

- **Immutability after publication:** enforced by the EF guard **[existing]** plus DB triggers (existing on `RuleDefinitions`, new on `RuleSetVersions`).
- **A change means a new version:** "clone to draft" copies the published version's rules into `VersionNo + 1`.
- **Effective dating:** `EffectiveFrom/To` on the version **[existing]** and on rules **[existing]**. The engine picks the version effective on each evaluated day, and the assessment records every version used.

## 6. Compliance assessment — `ComplianceAssessments` **[new]**

| Column | Notes |
|---|---|
| `Id` PK, `AssessmentNo` (unique per company) | |
| `CompanyId`, `FactoryIdsJson`, `PeriodFrom`, `PeriodTo` | |
| `RevisionNo`, `SupersedesAssessmentId` | A re-run creates a new revision. |
| `Status` | `Draft → Finalized → Superseded`. |
| `RuleVersionIdsJson` | Every `RuleSetVersion.Id` used. |
| `EngineVersion` | For example `compliance-engine/1.1.0`. |
| `FactInputHash` | The hash of the canonical fact bundle (REPORT_SNAPSHOT_DESIGN §3). |
| `SnapshotId` | FK → `ComplianceReportSnapshots.Id` (the findings and summary snapshot). |
| `RunBy`, `RunAtUtc`, `FinalizedBy`, `FinalizedAtUtc` | `FinalizedBy ≠ RunBy` is recommended (configurable). |

Class F: Draft is recomputable, Finalized is append-only.

## 7. Findings / violations — `ComplianceFindings` **[new]**

| Column | Notes |
|---|---|
| `Id` PK, `AssessmentId` FK, `FindingNo` | |
| `RuleSetVersionId` FK, `RuleCode`, `Severity` | Copied from the rule at the time (denormalised on purpose, so it is immutable). |
| `EmployeeId` (nullable), `FactoryId`, `WorkDate` / period | |
| `FactRefJson` | The exact fact IDs and revisions that triggered it (for example `DailyAttendance` revision IDs). |
| `MeasuredValue`, `Threshold`, `Message` | |
| `Status` | `Open → Acknowledged → InRemediation → Resolved → Verified`, or `Disputed → Upheld/Withdrawn`. |
| `OwnerUserId`, `DueDate` | |

The finding **content** is class A. `Status` changes are recorded in `ComplianceFindingEvents (FindingId, FromStatus, ToStatus, By, AtUtc, Comment)` (class A). The head `Status` column is class R.

## 8. Evidence — `ComplianceEvidence` **[new]**

| Column | Notes |
|---|---|
| `Id` PK, `FindingId` FK (or `CapId` FK) | |
| `FileStorageKey` | A private store, **not** under the public `/uploads` (RA-04). |
| `FileName`, `ContentType`, `SizeBytes`, `Sha256` | Hash computed on upload. |
| `Description`, `UploadedBy`, `UploadedAtUtc` | |
| `IsWithdrawn`, `WithdrawnReason` | No delete. Withdrawal only. |

## 9. Corrective Action Plans — `CorrectiveActionPlans` **[new]**

| Column | Notes |
|---|---|
| `Id` PK, `CapNo`, `CompanyId`, `FactoryId` | |
| `FindingIdsJson` (or the link table `CapFindings`) | One CAP can address many findings. |
| `RootCause`, `Action`, `OwnerUserId`, `DueDate` | |
| `Status` | `Draft → Approved → InProgress → Completed → Verified` or `Overdue`. |
| `VerifiedBy`, `VerifiedAtUtc`, `VerificationNote` | Verifier ≠ owner. |
| `RevisionNo` | Edits before Approved create revisions (`CapRevisions`, class A). |

## 10. Report snapshots — `ComplianceReportSnapshots` **[new]**

Common snapshot contract (columns, hashing, compare) in [REPORT_SNAPSHOT_DESIGN.md](REPORT_SNAPSHOT_DESIGN.md). Compliance-specific details:

- Types: `PreAuditSummary`, `AttendanceSummary`, `WeeklyHours`, `PayrollRegister`, `LeaveRegister`, `CorrectionHistory`, `JobCard`, `AssessmentFindings`.
- These are the existing report builders in `ComplianceReportService` **[existing]**. Their output becomes the snapshot payload unchanged, so no report logic is rewritten.
- Compliance snapshots are stored in `ComplianceServiceDB`. They are never readable by Buyer endpoints.

## 11. Export and access logs

Every view, export, download, finalise, approve and scope change writes an `AuditEvents` row (`Module = 'Compliance'`). This extends the existing `ReportView`/`ReportExport`/`AccessDenied` actions **[existing]**. Exports carry the `SnapshotId`, format, row count, the download token ID and the file `Sha256`. `ReportAccessLogs` (shared shape, REPORT_SNAPSHOT_DESIGN §7) give a fast per-snapshot query.

## 12. API surface (target)

| Method and route | Permission | Notes |
|---|---|---|
| `GET /api/v1/compliance/rules/sets` … | `compliance.rules.read` | **[existing]** |
| `POST /api/v1/compliance/rules/sets/{code}/versions` | `compliance.rules.draft` | **[existing, renamed perm]** |
| `POST /api/v1/compliance/rules/versions/{id}/publish` | `compliance.rules.publish` | **[existing]** |
| `POST /api/v1/compliance/rules/versions/{id}/retire` | `compliance.rules.retire` | **[new]** |
| `GET /api/v1/compliance/pre-audit/dashboard` | `compliance.preaudit.read` + scope | **[existing]**, live, labelled "not a record" |
| `POST /api/v1/compliance/assessments` | `compliance.assessment.run` + scope | **[new]** |
| `POST /api/v1/compliance/assessments/{id}/finalize` | `compliance.assessment.finalize` | **[new]**, writes the snapshot |
| `GET/PATCH /api/v1/compliance/findings/{id}` | `…findings.write` | **[new]** |
| `POST /api/v1/compliance/findings/{id}/evidence` | `…evidence.write` | **[new]** |
| `POST /api/v1/compliance/caps`, `/caps/{id}/verify` | `…cap.write` / `…cap.close` | **[new]** |
| `GET /api/v1/compliance/snapshots/{id}`, `/snapshots/{id}/compare/{otherId}` | `…snapshot.read` + scope | **[new]** |
| `POST /api/v1/compliance/snapshots/{id}/exports` → signed URL | `…snapshot.export` + scope | **[new]** |
| `GET/POST /api/v1/compliance/scopes` | `compliance.scopes.manage` | **[new]** |
| `GET /api/v1/compliance/audit-log`, `/verify` | `compliance.auditlog.read` | **[existing]** |

## 13. Authorization matrix (Compliance APIs × roles)

| API group | Compliance Manager | Compliance Officer | Compliance Auditor | Buyer Auditor | HR / Payroll roles | Super Admin | System Admin |
|---|---|---|---|---|---|---|---|
| Rules read | ✔ | ✔ | ✔ | ✖ | ✖ | ✔ | ✖ |
| Rules draft / verify | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Rules publish / retire | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Live pre-audit | ✔ (scope) | ✔ (scope) | ✖ | ✖ | ✖ | ✔ (audited) | ✖ |
| Assessment run | ✔ | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Assessment finalise | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Findings / evidence / CAP write | ✔ | ✔ | comment only | ✖ | ✖ | ✖ | ✖ |
| CAP close / verify | ✔ | ✖ | ✖ | ✖ | ✖ | ✖ | ✖ |
| Snapshot read / export | ✔ | ✔ | ✔ (scope, expiry) | ✖ | ✖ | ✔ (audited) | ✖ |
| Scope management | ✔ | ✖ | ✖ | ✖ | ✖ | ✔ | ✖ |
| Audit log read / verify | ✔ | ✖ | ✖ | ✖ | ✖ | ✔ | ✔ (verify only) |

## 14. Sequence — finalise an assessment

```mermaid
sequenceDiagram
  participant O as Compliance Officer
  participant M as Compliance Manager
  participant API as Compliance API
  participant SR as ScopeResolver
  participant FP as Fact Provider
  participant ENG as Engine
  participant SS as Snapshot service
  participant AU as Audit
  O->>API: POST /assessments {company, factories, period}
  API->>SR: resolve(O, company, factories)
  SR-->>API: allowed factories (explicit, non-empty)
  API->>FP: GetFacts(asOf: period, factories)
  FP-->>API: facts + revision high-water marks
  API->>ENG: Evaluate(published versions effective in period)
  ENG-->>API: findings + versions used
  API->>AU: AssessmentRun
  M->>API: POST /assessments/{id}/finalize
  API->>SS: Create snapshot (envelope, inputHash, outputHash)
  SS-->>API: snapshotId (append-only)
  API->>AU: AssessmentFinalized(snapshotId)
```
