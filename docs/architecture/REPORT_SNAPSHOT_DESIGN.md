# Report Snapshot Design (Phase 2 — design only)

Closes CB-05. One **contract** is shared by `ComplianceReportSnapshots` (ComplianceServiceDB), `BuyerReportSnapshots` (BuyerServiceDB) and `PayrollRunSnapshots` (PayrollServiceDB). The physical tables are separate so that permissions and ownership stay separate (ADR-010). `ver.ReportSnapshotRegistry` indexes all of them.

## 1. Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Draft: generate (facts read, payload built)
  Draft --> Draft: regenerate (overwrites Draft only)
  Draft --> PendingApproval: submit
  PendingApproval --> Finalized: approve (approver ≠ generator)
  PendingApproval --> Draft: reject (reason)
  Finalized --> Superseded: new revision finalised
  Finalized --> Withdrawn: withdraw (reason; payload kept)
  Superseded --> [*]
  Withdrawn --> [*]
```

- **Draft** payloads may be replaced (they are working copies) and are visible only internally.
- **Finalized** rows are class A: the payload, hashes and envelope are immutable (trigger). Only `Status → Superseded/Withdrawn` plus the `StatusChanged*` columns may change, and each transition is also an event row.
- **Recalculation never edits.** It creates revision N+1 with `SupersedesId = N`.

## 2. Snapshot table contract

| Column | Type | Notes |
|---|---|---|
| `Id` | uniqueidentifier PK | The report ID is `(ReportKey, RevisionNo)`. `Id` identifies one revision. |
| `ReportKey` | uniqueidentifier | Stable across revisions of "the same report". |
| `RevisionNo` | int | Unique `(ReportKey, RevisionNo)`. |
| `SupersedesId` | uniqueidentifier NULL | The previous revision. |
| `ReportType` | varchar(60) | For example `PayrollRegister`. |
| `CompanyId` | uniqueidentifier | |
| `FactoryIdsJson` | nvarchar(max) | Non-empty. |
| `PeriodFrom`, `PeriodTo` | date | Local dates. `PeriodTimeZone = 'Asia/Dhaka'`. |
| `Status` | varchar(20) | Lifecycle above. |
| `GeneratedBy`, `GeneratedAtUtc` | | From the token. |
| `ApprovedBy`, `ApprovedAtUtc` | | Approver ≠ generator (CHECK). |
| `VersionEnvelopeJson` | nvarchar(max) | §3. |
| `SourceRevisionRefsJson` | nvarchar(max) | Checkpoint IDs per table plus explicit revision lists for small reports (job card: the exact `AttendanceDailyRevision` IDs). |
| `InputHash` | char(64) | SHA-256 of the canonical fact bundle. |
| `OutputHash` | char(64) | SHA-256 of the canonical payload. |
| `PayloadGzip` | varbinary(max) | Canonical JSON, gzip. |
| `PayloadSchemaVersion` | varchar(20) | The DTO contract version, so that old payloads still render. |
| `RenderedFiles` | child table `SnapshotFiles (SnapshotId, Format, Sha256, StorageKey, CreatedAtUtc)` | Optional cache of PDF/XLSX. |
| Domain extras | Compliance: `AssessmentId`. Buyer: `BuyerId`, `TemplateVersionId`, `BuyerRuleVersionIdsJson`. Payroll: `PayrollRunId` | |

Indexes: `(CompanyId, ReportType, PeriodFrom)`, `(ReportKey, RevisionNo DESC)`, `(Status)`.

## 3. Version envelope

The format is defined in [DATABASE_VERSIONING_DESIGN.md](DATABASE_VERSIONING_DESIGN.md) and repeated here for completeness:

```json
{
  "application": { "version": "1.8.0", "gitSha": "<40-hex>" },
  "schema": { "HRServiceDB": "<migrationId>", "AttendanceServiceDB": "<migrationId>", "PayrollServiceDB": "<migrationId>", "LeaveServiceDB": "<migrationId>" },
  "data": { "checkpoints": [ { "db": "AttendanceServiceDB", "table": "AttendanceDailyRevisions", "checkpointId": 9912, "highWaterId": 182334 } ],
            "payrollRunIds": ["…"] },
  "policy": [ { "type": "LegalRuleSet", "id": "…", "code": "BLA", "version": 3, "hash": "…" } ],
  "calculation": { "attendance": "attendance-calc/2.0.0", "payroll": "payroll-calc/1.3.0", "compliance": "compliance-engine/1.1.0" },
  "parameters": { "workLocations": [], "standard": "BLA", "employeeId": null }
}
```

## 4. Canonicalisation and hashing

- **Canonical JSON:** UTF-8, keys sorted ordinally, no insignificant whitespace, numbers in invariant culture with a fixed scale (money to 2 dp, minutes as integers), dates as ISO-8601, UTC instants with `Z`, and arrays sorted by a declared key (employee code, then date).
- **InputHash** = SHA-256(canonical fact bundle as read by the Fact Provider). It covers the employee set, day facts with revision IDs, payroll lines with IDs, leaves and calendar.
- **OutputHash** = SHA-256(canonical payload).
- These are implemented once in `Erp.BuildingBlocks.Integrity` and reuse the canonicalisation idea already in `ComplianceAuditLog.ComputeHash` **[existing]**.
- **Hashes detect change. They do not prove the absence of tampering on their own.** Finalised snapshots are also protected by the trigger, by least-privilege logins, and by including `OutputHash` in the audit chain, which is anchored externally (ADR-011).

## 5. Generation flow

```mermaid
sequenceDiagram
  participant U as Report Manager / Officer
  participant API as Snapshot API
  participant SR as ScopeResolver
  participant FP as Fact Provider
  participant ENG as Builder (existing ReportComposer) + Engine
  participant DB as *ReportSnapshots
  participant AU as Audit
  U->>API: POST /snapshots {type, company, factories, period, params}
  API->>SR: authorise (explicit factories)
  API->>FP: read facts as-of period → bundle + checkpoints
  FP-->>API: bundle
  API->>API: InputHash = H(canonical(bundle))
  API->>ENG: build payload (policy versions effective in period)
  ENG-->>API: payload + versions used
  API->>API: OutputHash = H(canonical(payload)), build envelope
  API->>DB: insert Draft
  API->>AU: SnapshotGenerated
  U->>API: POST /snapshots/{id}/submit
  Note over API: approver ≠ generator
  API->>DB: Finalized (trigger locks row)
  API->>AU: SnapshotFinalized(OutputHash) — chained and anchored
```

## 6. The five user capabilities

| Need | How |
|---|---|
| 1. Open an old report exactly as generated | `GET /snapshots/{id}` returns the stored payload (decompressed). It is rendered with `PayloadSchemaVersion`. **No recomputation.** The viewer shows the revision, status, hashes and the envelope. |
| 2. Generate a new report using current data and policies | `POST /snapshots` with the same `ReportKey` creates revision N+1 (Draft), built from current facts and currently effective policy versions. |
| 3. Compare old and new | `GET /snapshots/{a}/compare/{b}` (§8). |
| 4. See which data, rules or calculations changed | The compare output starts with an **envelope diff** (schema, data checkpoints, policy versions, engine versions, app SHA), then a **row diff**. |
| 5. Preserve both revisions | Both rows stay. The old one becomes `Superseded` only when the new one is **finalised**. |

## 7. Approval and export history

- `SnapshotEvents (Id bigint, SnapshotId, Event Generated/Submitted/Approved/Rejected/Finalized/Superseded/Withdrawn/Viewed/Exported/Downloaded, By, AtUtc, Detail)` is class A.
- `ReportAccessLogs` (compliance) and `BuyerReportAccessLogs` (buyer) hold the view, export and download rows, each also written as an `AuditEvents` entry.
- The snapshot viewer has a "History" tab listing these events.

## 8. Comparing two revisions

```mermaid
flowchart LR
  A[Snapshot rev N] --> ED[Envelope diff]
  B[Snapshot rev N+1] --> ED
  ED --> SUM["Summary: which dimensions changed"]
  A --> RD[Row diff by declared key]
  B --> RD
  RD --> ROWS["Added / removed / changed rows, field-level deltas"]
  RD --> ATTR["Attribution: for each changed row, the source revision IDs that differ"]
```

- **Envelope diff:** shows each dimension as unchanged or changed (for example `policy BLA v3 → v4`, `attendance-calc 1.0.0 → 2.0.0`, `AttendanceDailyRevisions high-water 182334 → 190112`).
- **Row diff:** keyed by the report's declared key (for example `EmployeeCode + WorkDate`). Field deltas carry old and new values.
- **Attribution:** because payload rows carry the source revision IDs (for example the attendance revision used for each day), the diff can say "10 Nov changed because correction #A-1043 (approved 2 Dec, by X) created revision 3". If the IDs are unchanged but values differ, the change is attributed to a policy or engine change.
- Compare is read-only and logged. It works for any two revisions of the same `ReportKey`, and across keys of the same `ReportType` with a warning.

## 9. Retention

Finalised snapshots are kept for at least the statutory record-keeping period. The exact period must be confirmed with legal counsel; the design default is 7 years. Draft snapshots are purged after 90 days. Withdrawn and superseded snapshots are never purged before their retention date.
