# Implementation Roadmap (Phase 1 summary)

The detailed, task-level plan is in [PHASE_2_IMPLEMENTATION_PLAN.md](PHASE_2_IMPLEMENTATION_PLAN.md). This page gives the order and the reason for it.

| Step | Theme | Findings closed | Why this order |
|---|---|---|---|
| 0 | **Immediate safety** (operations, no schema): rotate SA password, remove secrets from git, disable startup auto-migrate in production, auth on `/uploads`, Swagger in dev only, guard payroll reprocess with `IsLocked` | RA-01, RA-02 (config), RA-04, DI-01 (guard only) | These close exposure now and can ship in one small release. |
| 1 | CI pipeline and pending-migration check | RA-05, DV-03 (check) | Every later step needs automated tests. |
| 2 | Append-only raw punches | DI-04 | The foundation fact. Everything else derives from it. |
| 3 | Attendance revisions, correction workflow, work intervals (engine v2 behind a flag) | DI-05, DI-06, DI-07 | Needs step 2. |
| 4 | Employee and salary history; single salary of record | DI-03, DI-08 | Independent of step 3, so it can run in parallel. |
| 5 | Payroll run versioning, state machine, adjustment ledger; fixed-salary basis | DI-01, DI-02, DI-10 | Needs steps 3 and 4 for references. |
| 6 | Audit hardening: temporal tables, triggers, least-privilege logins, anchor, outbox | DI-09, DI-11, DI-12, DI-13, RA-07 | Needs the new tables to protect. |
| 7 | Compliance separation: explicit scopes, compliance scopes, as-of facts, findings and CAP | CB-01, CB-02, CB-04, CB-07, CB-09 | CB-01 is critical and can be brought forward on its own. |
| 8 | Buyer domain and portal | CB-03, CB-06, CB-08, CB-10 | Needs step 7. |
| 9 | Version registries | DV-01, DV-02, DV-04, DV-05 | Engine version constants start in steps 3 and 5. The registries are formalised here. |
| 10 | Immutable report snapshots and compare | CB-05 | Needs steps 7 to 9. |
| 11 | Security test suite, staging rehearsal, production rollout | — | Gate for each release. |

CB-01 (blank scope means all) and the DI-01 lock guard are small enough to fix in step 0.
