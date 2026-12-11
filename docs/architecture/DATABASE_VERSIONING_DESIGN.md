# Database Version Control Design — four dimensions (Phase 2 — design only)

Closes DV-01 … DV-05. The registries live in `AuditDB`, schema `ver` **[new]** (ADR-008).

## 1. The four dimensions

| Dimension | What changes | Identifier | Source of truth | Registry |
|---|---|---|---|---|
| **A. Schema** | Tables, columns, triggers, views | EF `MigrationId` per database (for example `20261210145635_AddEmployeeSeparation`) **[existing]** plus versioned SQL for Go and raw-DDL tables **[new]** | `__EFMigrationsHistory` per DB **[existing]** | `ver.SchemaVersionRegistry` |
| **B. Business data** | Employee, assignment, salary, attendance day, payroll line, correction | `(EntityType, EntityId, RevisionNo)` plus a per-table **high-water mark** (max history or temporal ID) | Revision tables (DATA_INTEGRITY_DESIGN) | `ver.BusinessDataRevisionRegistry` (index only, see §3) |
| **C. Policy** | Legal rule sets, buyer rule sets, payroll policy templates, shift/attendance policies, buyer templates | `(PolicyType, PolicyId, VersionNo, ContentHash)` | `RuleSetVersions` **[existing]**, `PayrollPolicyTemplates.Version` **[existing]**, new version tables | `ver.PolicyVersionRegistry` |
| **D. Calculation** | Attendance engine, OT, payroll calculation, salary structure, compliance evaluators, buyer projection | `engine/semver` (for example `attendance-calc/2.0.0`) | `const EngineVersion` in code + build SHA | `ver.CalculationVersionRegistry` |
| (+) Application | The deployed build | `semver+gitsha` | Build stamp | Recorded in every envelope |

## 2. How they work together

```mermaid
flowchart TB
  subgraph Inputs["Inputs at generation time"]
    S["Schema: migration IDs per DB"]
    D["Data: revisions / high-water marks"]
    P["Policy: version IDs + content hashes"]
    C["Calculation: engine versions"]
    APP["App: semver + git SHA"]
  end
  Inputs --> ENV["Version envelope (JSON)"]
  FACTS["Canonical fact bundle"] --> IH["InputHash"]
  ENV --> SNAP["Snapshot / Run / Assessment row"]
  IH --> SNAP
  OUT["Canonical output"] --> OH["OutputHash"] --> SNAP
  SNAP --> REG["ver.ReportSnapshotRegistry"]
```

**Invariant:** a derived artefact (attendance revision, payroll run, assessment, report snapshot) stores **all of the inputs that can change** by reference **and** the hash of what it read. Re-reading later either reproduces the same `InputHash` (nothing changed) or not, in which case the envelope says which dimension moved.

## 3. Registries (AuditDB, schema `ver`)

### `ver.SchemaVersionRegistry`
`Id bigint PK, DatabaseName sysname, MigrationId nvarchar(150), ProductVersion nvarchar(32), AppliedAtUtc, AppliedBy (login), ScriptSha256 char(64), Environment, AppVersion`. Unique `(DatabaseName, MigrationId)`. It is written by `deploy/windows/migrate.ps1` **[existing script, improve]** after each script. Class A. For Go: golang-migrate's `schema_migrations` plus a registry row.

### `ver.CalculationVersionRegistry`
`Id PK, Engine varchar(60), Version varchar(20), GitSha char(40), ReleasedAtUtc, ChangeSummary nvarchar(2000), BehaviourChange bit, IsActive bit, SupersedesId`. Unique `(Engine, Version)`. It is seeded by the application at startup when a new `EngineVersion` constant appears (insert-if-absent, never update). Class A.

### `ver.PolicyVersionRegistry`
`Id PK, PolicyType varchar(40) CHECK IN ('LegalRuleSet','BuyerRuleSet','BuyerTemplate','PayrollPolicy','ShiftPolicy','AttendancePolicy'), OwnerDatabase, PolicyId, PolicyCode, VersionNo, ContentHash, EffectiveFrom, EffectiveTo, PublishedBy, PublishedAtUtc`. Unique `(PolicyType, PolicyId, VersionNo)`. It is written when a policy version is published (through the outbox). Class A (except `EffectiveTo`, set once on retirement).

### `ver.BusinessDataRevisionRegistry`
This is deliberately **not** a copy of every revision, which would duplicate the revision tables. It stores **checkpoints**:
`Id PK, DatabaseName, TableName, CompanyId, CheckpointAtUtc, HighWaterId bigint, RowCount bigint, RollingHash char(64)`. It is written by the nightly job and on demand at snapshot time. A snapshot references a checkpoint ID per table it read. Class A.

### `ver.ReportSnapshotRegistry`
A cross-domain index: `SnapshotId, Domain (Compliance/Buyer/Payroll), OwnerDatabase, ReportType, CompanyId, PeriodFrom/To, RevisionNo, SupersedesId, Status, InputHash, OutputHash, CreatedAtUtc`. Unique `(Domain, SnapshotId)`. It lets the verify job and the compare UI find snapshots without cross-DB joins. Class A (status transitions are appended as events).

### `ver.IntegrityVerificationLogs`
See DATA_INTEGRITY_DESIGN §11.

## 4. Version references per artefact

| Artefact | Schema | Data | Policy | Calculation |
|---|---|---|---|---|
| **Employee history** (`EmployeeHistory`, assignment versions) | — (implicit) | own `RevisionNo` | — | — |
| **Salary history** (`Payroll.EmployeeSalaries`) | — | own `RevisionNo`, `SupersedesId` | `SalaryStructureId` (+ structure version, new) | — |
| **Attendance revision** (`AttendanceDailyRevisions`) | — | `RevisionNo`; `InputHash` over punch IDs | `ShiftPolicyVersionId` | `CalculationVersion` (`attendance-calc/x`) |
| **Payroll run** (`PayrollRuns` + `EmployeePayrolls`) | migration IDs in `PayrollRunSnapshots.VersionEnvelopeJson` | per line: `SalaryVersionId`, `AssignmentVersionId`, `AttendanceRevisionSetHash`; run: `AttendanceSourceHash`, `SalarySourceHash` | `AppliedPolicyCode/Version` **[existing]** + `AppliedPolicySnapshotJson` **[existing]** | `CalculationVersion` (`payroll-calc/x`) |
| **Compliance assessment** | envelope | `FactInputHash` + checkpoint IDs | `RuleVersionIdsJson` | `EngineVersion` |
| **Buyer report** | envelope | `InputHash` + checkpoint IDs | `BuyerRuleVersionIdsJson`, `TemplateVersionId` | `compliance-engine/x`, `buyer-projection/x` |
| **Historical snapshot** (any) | full envelope | full envelope | full envelope | full envelope, plus app semver+SHA |

## 5. Why old reports never change

```mermaid
sequenceDiagram
  participant T0 as Nov 2026 snapshot (Finalized)
  participant HR as New salary revision (Dec)
  participant ATT as Attendance correction for 10 Nov (approved Dec)
  participant POL as Rule set v4 published (Dec)
  participant ENG as attendance-calc 2.0 (Dec)
  participant T1 as Regenerate Nov report (Dec)
  Note over T0: payload + hashes stored, class A
  HR->>HR: new EmployeeSalaries row (old row closed, unchanged)
  ATT->>ATT: AttendanceDailyRevisions rev 3 (rev 2 unchanged), payroll locked so ledger arrear
  POL->>POL: new RuleSetVersion, v3 stays Retired and unchanged
  ENG->>ENG: new registry row, 1.x rows still referenced
  T1->>T1: new snapshot rev 2, supersedes rev 1
  Note over T0,T1: rev 1 still opens byte-for-byte, compare shows data + policy + calc deltas
```

1. **Snapshots store output, not just references.** A finalised snapshot's payload is class A, so opening it never recomputes.
2. **Inputs are versioned, not overwritten.** Salary, assignments, attendance days, rules and templates all add new versions.
3. **Reproduction is best-effort, and reading is exact.** Regenerating "as it was" uses the referenced revisions and policy versions. If the old engine version is still available (strategy registry), the result should match the stored `OutputHash`, and a mismatch is itself a verification finding. If the engine was retired, the stored payload remains the record (ADR-013).
4. **Recalculation always creates a new revision** with `SupersedesId`. The old revision's status becomes `Superseded`, and its payload is untouched.

## 6. Engine version strategy

- Every engine exposes `EngineVersion`. A **behaviour change** (different output for the same input) bumps MINOR. A breaking input contract bumps MAJOR. Refactors with no behaviour change bump PATCH.
- **Golden tests:** each engine has a fixture set with expected outputs. A PR that changes outputs must bump the version (a CI check compares fixture output hashes with the committed hashes).
- Old versions remain selectable through `IEngineSelector.For(version)` while unfinalised data references them. They are removed only after a documented retirement (ADR-013).
- Per-company rollout flag: `CompanySettings.AttendanceEngineVersion` lets attendance v2 go live factory by factory.

## 7. Schema version discipline

- Every table is created by a migration (EF or versioned SQL). `EnsureCreated`, startup raw DDL and GORM AutoMigrate are retired (MIGRATION plan §4).
- CI runs `dotnet ef migrations has-pending-model-changes` per context and produces idempotent scripts as artefacts.
- `migrate.ps1` refuses to run a script whose SHA differs from the CI artefact, and records `ScriptSha256` in `SchemaVersionRegistry`.
- `/health` returns the latest migration ID per DB and the app version, so a snapshot envelope can be filled without cross-DB queries at generation time.
