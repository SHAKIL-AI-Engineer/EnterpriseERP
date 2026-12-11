# Architecture Decision Records

Status values: **Proposed** (awaiting approval in the Phase 2 review), **Accepted**, **Superseded**. All entries below are **Proposed**.

---

### ADR-001 — Keep the modular monolith; harden boundaries instead of splitting services
- **Context:** HR, Attendance, Payroll and Compliance already run in-process in `Platform.Host` with separate DbContexts and databases.
- **Decision:** No new network services for HR, Attendance, Payroll, Compliance, Buyer or Audit. Boundaries are enforced by module assembly, database, SQL login, the Fact Provider contract and token audience.
- **Alternatives:** (a) Separate services per domain behind YARP. (b) Status quo.
- **Rationale:** (a) adds distributed consistency, deployment and operations cost on a Windows/WinSW estate with no integrity gain over DB permissions. (b) fails the requirements.
- **Risks / consequences:** One process failure affects all modules. A shared process means a compromised module has in-memory access. That is mitigated by per-DB logins: each module's DbContext uses its own connection string and login.

### ADR-002 — Buyer is a separate module and database, not a category of compliance rule
- **Decision:** `BuyerServiceDB` holds buyer orgs, auditors, scopes, rule sets, templates and snapshots, under the `buyer.*` permission namespace.
- **Alternatives:** keep `RuleSets.Category = Buyer` and add BuyerId.
- **Rationale:** The requirement says rules and scopes must be "stored and versioned independently". Separate tables and logins let us `DENY` compliance roles any access to buyer data at the database level.
- **Consequence:** There is some duplicated table *shape* (rule versioning). The **engine** is shared (the same evaluators), so logic is not duplicated.

### ADR-003 — A read-only Fact Provider is the only path from assurance domains to operational data
- **Decision:** Extract `ComplianceDataSource` into a Fact Provider that runs under a `report_reader` login with SELECT on whitelisted views, using as-of-date semantics.
- **Alternatives:** read models replicated through events into a reporting DB.
- **Rationale:** Same-instance views give consistent, current facts with minimal infrastructure. A replicated read model can be added later behind the same interface.
- **Risk:** Report queries load operational DBs. Mitigation: snapshots are generated in off-peak jobs for large factories.

### ADR-004 — One identity store with UserType and token audiences
- **Decision:** Keep the AuthService Identity store. Add `UserType`, the `Erp.BuyerPortal` audience, buyer-specific lifetimes and 2FA, and forbid mixing buyer and internal roles.
- **Alternatives:** a separate IdP (Keycloak) or separate user DB for buyers.
- **Rationale:** It meets the separation requirement (separate login surface, audience, scopes and lifetime) without new infrastructure. Keycloak remains an option (the token validation is standard OIDC-compatible JWT).
- **Risk:** Admin mis-assignment. Mitigated by an assignment-time validator plus audit.

### ADR-005 — The Buyer Portal is a Next.js route group, not a separate frontend deployment
- **Decision:** `(buyer)/buyer-portal/*` has its own layout and login in the same `web/` build.
- **Alternatives:** a separate Next.js app.
- **Rationale:** One build pipeline. Separation is enforced by the API audience, not the bundle.
- **Risk:** Shared bundle code may leak internal route names. Acceptable; the API is the authority.

### ADR-006 — Introduce a Factory entity and make factory a column of the assignment version
- **Decision:** `CompanyService.Factories`, plus `EmployeeJobInfos.FactoryId`. No separate factory-assignment table.
- **Alternatives:** keep `WorkLocation` strings; a separate `EmployeeFactoryAssignmentVersions` table.
- **Rationale:** Free text cannot be scoped reliably. A separate table would duplicate effective dating already present on `EmployeeJobInfos`.
- **Risk:** The WorkLocation mapping quality needs human review.

### ADR-007 — Payroll's `EmployeeSalaries` is the single salary of record
- **Decision:** HR salary editing routes into payroll commands. HR `EmployeeSalaryInfos` is frozen.
- **Alternatives:** make HR the master and remove payroll's table.
- **Rationale:** Payroll's table is already correctly effective-dated with a filtered unique index and an increment-request workflow (validated). HR's overwrites in place.
- **Risk:** HR users lose a direct edit. Disagreeing data needs manual reconciliation.

### ADR-008 — Version registries and the generalised audit log live in a new AuditDB
- **Decision:** AuditDB with `audit` and `ver` schemas, append-only, its own login, off-host log backups.
- **Alternatives:** registries per module DB.
- **Rationale:** Snapshots reference versions across databases. A single append-only store simplifies verification and anchoring.
- **Risk:** One more database to back up. Low.

### ADR-009 — Transactional outbox; audit delivery does not depend on the broker
- **Decision:** Each DB has an outbox written in the business transaction. The relay delivers to the in-process audit writer, then to RabbitMQ.
- **Alternatives:** direct audit writes in a second transaction (risks loss), or a distributed transaction (MSDTC; operationally fragile).
- **Rationale:** At-least-once delivery with inbox dedupe, and no audit loss on a broker outage.

### ADR-010 — Auditors read snapshots only; snapshots are immutable once finalised
- **Decision:** Buyer auditors (and external compliance auditors) never query live facts. Finalised snapshots are protected by a trigger. Recalculation creates a new revision.
- **Alternatives:** live reports with an audit log of views (the current behaviour).
- **Rationale:** Reproducibility and evidential value. "What the auditor saw" must be provable.
- **Consequence:** Data corrections after finalisation need an explicit regenerate and approve.

### ADR-011 — Tamper evidence, not tamper-proof claims
- **Decision:** Combine triggers, temporal tables, least-privilege logins, SQL Server Audit, hash chains, nightly verification and external anchoring. Document that a sysadmin can still alter data, and that such alteration is **detected**, not prevented.
- **Rationale:** No single mechanism (especially a hash chain alone) makes data tamper-proof. This states the honest residual risk.

### ADR-012 — Buyer field mappings are presentational only
- **Decision:** Mapping transforms are limited to format, rename, mask, unit conversion and bucketing. There is no arithmetic on facts.
- **Rationale:** It guarantees that a buyer report cannot reduce or fabricate hours or wages. Any number shown equals a fact.
- **Risk:** Some buyer formats want derived figures (for example average weekly hours). These must be computed by a versioned **engine** rule, never by a template transform.

### ADR-013 — Engine versions are retained while referenced; stored output is the record
- **Decision:** Old engine versions stay callable while unfinalised data references them. Finalised artefacts rely on their stored payload.
- **Alternatives:** keep every engine version forever.
- **Rationale:** It bounds maintenance cost. Reproduction of finalised reports is guaranteed by storage, not recomputation.

### ADR-014 — Synthetic attendance is removed; fixed-salary pay is labelled non-attendance-based
- **Decision:** Replace `SyntheticFullMonthAttendance` with `AttendanceBasis = NotAttendanceBased` and NULL attendance counts. Factual reports include only attendance-based lines, or label the others.
- **Alternatives:** filter `ProcessingMode` in reports only.
- **Rationale:** Filtering alone leaves fabricated "present days" in stored payroll, which would leak through any future report path.

### ADR-015 — Expand/contract with contract in a later release; no startup migrations in production
- **Decision:** As stated in MIGRATION_AND_DEPLOYMENT_PLAN.
- **Rationale:** Every step is reversible, and production schema changes are reviewed and backed up.
