# Proposed Architecture (Phase 1 summary)

This is the short target picture produced at the end of the audit. The detailed design is in the Phase 2 documents:
[SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) · [DATA_INTEGRITY_DESIGN.md](DATA_INTEGRITY_DESIGN.md) · [COMPLIANCE_ARCHITECTURE.md](COMPLIANCE_ARCHITECTURE.md) · [BUYER_AUDITOR_ARCHITECTURE.md](BUYER_AUDITOR_ARCHITECTURE.md) · [DATABASE_VERSIONING_DESIGN.md](DATABASE_VERSIONING_DESIGN.md) · [ENTERPRISE_ERP_ERD.md](ENTERPRISE_ERP_ERD.md) · [SECURITY_AND_AUTHORIZATION.md](SECURITY_AND_AUTHORIZATION.md) · [REPORT_SNAPSHOT_DESIGN.md](REPORT_SNAPSHOT_DESIGN.md) · [MIGRATION_AND_DEPLOYMENT_PLAN.md](MIGRATION_AND_DEPLOYMENT_PLAN.md) · [ARCHITECTURE_DECISION_RECORDS.md](ARCHITECTURE_DECISION_RECORDS.md)

## Principles

1. **Keep the modular monolith.** Platform.Host stays the single deployable for HR, Attendance, Payroll, Compliance and Buyer. Boundaries are enforced by module, DbContext, database and SQL login, not by new network hops (ADR-001).
2. **Facts are append-only. Derived data is revisioned. Reports are snapshots.**
3. **Two independent assurance domains** read the same facts through one read-only fact provider: Compliance (Legal) and Buyer. Neither can write facts.
4. **Deny by default.** Scopes are explicit and never widen when blank.
5. **Four version dimensions** (schema, data, policy, calculation) are stamped on every derived row and snapshot.
6. **Defence in depth for integrity:** EF guard, then DB trigger or temporal table, then least-privilege SQL login, then verification job, then external anchor.

## Target picture

```mermaid
flowchart TB
  WEB[Next.js internal app] --> GW[YARP Gateway]
  BP["Next.js /buyer-portal (separate layout, audience)"] --> GW
  GW --> PH
  subgraph PH[Platform.Host]
    HR[HR] --- ATT[Attendance] --- PAY[Payroll]
    FP[Fact Provider — read-only, as-of queries]
    CMP[Compliance — Legal rules, assessments, CAP]
    BUY[Buyer — orgs, scopes, rules, templates]
    SNAP[Report Snapshot service]
    AUD[Audit module — append-only events + anchor]
    VER[Version registries]
  end
  PD[PunchDataService — append-only raw punches] --> ATT
  FP --> CMP & BUY
  CMP & BUY --> SNAP
  HR & ATT & PAY & CMP & BUY & SNAP --> AUD
  PH --> OUTBOX[(Outbox per DB)] --> MQ[(RabbitMQ)]
  AUD --> ANCHOR[(External immutable anchor)]
```
