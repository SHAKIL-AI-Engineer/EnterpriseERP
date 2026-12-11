# Administrator Control Center Design (design only)

The Administrator module **[existing]** (`/administrator`: Overview, Users, Roles & access, Approvals, System logs, Error handling, System bugs, Payroll policies, Database backup) is extended into one control center. Every configuration change is **data**, versioned and audited. Nothing in the control center uploads or runs code.

## 1. Screens

| Tab | Status | Purpose |
|---|---|---|
| Users | existing, extended | Create, approve, activate users; assign roles, companies, **factories**, mode overrides; see effective access |
| Roles & access | existing (`/administrator/permissions`), extended | Role profiles, permissions per mode, priority, default mode, dashboard, navigation |
| **Modes** | new | Enable/disable modes, labels, allowed data layers (within hard limits), default action kinds |
| **Field visibility** | new | Field catalogue × role × mode → Visible / Masked / Hidden |
| **Conditions** | new | Typed access conditions (builder UI, no free text code) |
| **Functions** | new | Function catalogue (read from code), enable/disable, assign to modes and roles |
| **Rules & profiles** | new hub | Links to Compliance rules **[existing]** `/compliance/rules`, Buyer rules (Phase 2), Calculation profiles (extends `/administrator/payroll-policies` **[existing]**) |
| **Navigation & dashboards** | new | Menu items, ordering, dashboard widgets per role and mode (seeded from `sidebar-data.ts`) |
| **Effective access preview** | new | Pick a user + mode → see the exact menu, fields, actions and scope the server would grant ("explain" view) |
| Approvals | existing | Account requests, and new: configuration change approvals |
| System logs | existing, extended | Includes mode switches, policy publishes, denied requests |

## 2. Configuration change workflow

Access configuration can grant data, so it follows the same discipline as rules:

```mermaid
stateDiagram-v2
  [*] --> Draft: edit
  Draft --> PendingApproval: submit (reason)
  PendingApproval --> Approved: approve (second administrator, or SuperAdmin directly — see §5)
  PendingApproval --> Draft: reject (reason)
  Approved --> Published: publish (effective time)
  Published --> Superseded: next version published
  Superseded --> [*]
```

- Access configuration is grouped in an **AccessPolicyVersion** (one version = a consistent set of role-mode permissions, field policies, conditions, function assignments, navigation).
- Only one version is **Published** at a time. Publishing is atomic; the PDP cache is invalidated and all users' SecurityStamps are bumped so the next request uses the new version.
- Published versions are immutable (trigger, same pattern as `TR_RuleDefinitions_DraftOnly` **[existing]**). Rollback = publish the previous version again as a new version.
- Small, low-risk edits (menu order, labels) can be marked `NoApprovalRequired` by category; anything that widens data access (new permission, field becomes Visible, scope condition relaxed) always requires approval.
- The **diff view** shows exactly what changes between the draft and the published version, and the "effective access preview" can run against the draft before submitting.

## 3. Role management

### 3.1 Role profile (extends Identity roles)

| Field | Notes |
|---|---|
| `RoleId` | FK to `AspNetRoles` **[existing]** |
| `DisplayName`, `Description` | |
| `Category` | Internal, Compliance, Audit, Buyer, System |
| `IsActive` | Inactive roles grant nothing, users keep the assignment for history |
| `Priority` | Integer; used only to pick a default mode and dashboard when a user has several roles. **Never** used to resolve permissions (permissions are unioned; denies override). |
| `DefaultModeCode` | Mode to start in, if allowed |
| `DashboardCode` | Dashboard layout |
| `MaxSessionMinutes` | Optional tighter session lifetime (e.g. Buyer 15) |
| `RequiresTwoFactor` | Enforced at login |
| `IsSystem` | SuperAdmin, System Administrator: cannot be deleted or edited by Admin |

### 3.2 Role assignment to company and factory

`UserRoleScopes (UserId, RoleId, CompanyId, FactoryId NULL, ValidFrom, ValidTo)` **[new]**: a role can apply in one company/factory and not another (for example HR Officer in Factory A, Compliance Auditor in Factory B). `NULL FactoryId` means "all factories of that company" and is allowed **only** with the `access.scope.allFactories` grant permission (no empty-means-all).

### 3.3 Mode selection at login

1. Collect the user's active roles valid now (role active, assignment in validity window).
2. Allowed modes = union of `RoleModes` for those roles + `UserModeOverrides` (allow) − overrides (deny), then filtered by access conditions.
3. Default = the `DefaultModeCode` of the highest-priority role whose default is in the allowed set; ties broken by role code alphabetically (deterministic, logged).
4. No allowed mode → login succeeds but the user sees "No access configured" and nothing else.

### 3.4 Guard rails the Administrator cannot switch off

- A role in Category `Buyer` can never be granted `REAL`, `ALT_CALC` or `SIMULATION`, or any write permission on L1.
- A user cannot hold a `Buyer` role together with an `Internal` role.
- `SuperAdmin` and `System Administrator` roles are `IsSystem` and can only be edited by SuperAdmin.
- Nobody can grant themselves a role or a mode override (self-grant check; extends the existing `UserAdministrationRules.CheckRolesAsync`).
- Hard data-layer limits per mode (DYNAMIC_ROLE_MODE_ARCHITECTURE §4) are code constants; the Modes tab can only narrow them.

## 4. Mode management

| Setting | Editable | Notes |
|---|---|---|
| Code (`REAL`, `AUDIT`, …) | No | Code constants; new modes need code because data-layer behaviour is code |
| Display name, colour, banner text | Yes | Banner text for L3 modes must contain "SIMULATION" or "ALTERNATIVE CALCULATION" (validated) |
| Enabled | Yes | Disabling a mode ends it for all sessions at the next request |
| Allowed action kinds | Narrow only | e.g. COMPLIANCE may be narrowed to no CAP editing |
| Who can switch into it | Via RoleModes / overrides | |
| Requires reason on switch | Yes | e.g. require a reason to enter ALT_CALC |
| Max duration | Yes | e.g. SIMULATION session expires after 2 h and returns to default |

Every switch writes `ModeSwitched {from, to, reason, ip}` to the audit log.

## 5. SuperAdmin

Today's change lets SuperAdmin create and approve accounts directly. In the control center, SuperAdmin can approve configuration versions alone, but each such approval is marked `ApprovedBy = Self (SuperAdmin)` in the version history and shown on the Overview tab, so the absence of a second reviewer stays visible. Whether SuperAdmin should also need a second reviewer for **data-widening** changes is open question Q4 in the roadmap.

## 6. Permission management

Permission codes follow `module.resource.action`. Standard action verbs:

| Verb | Code suffix | Example |
|---|---|---|
| View | `.read` | `hr.employees.read` |
| Create | `.create` | `hr.employees.create` |
| Edit | `.update` | `attendance.daily.update` |
| Delete | `.delete` | `leave.application.delete` |
| Approve | `.approve` | `payroll.run.approve` |
| Reject | `.reject` | `attendance.correction.reject` |
| Export | `.export` | `payroll.register.export` |
| Download | `.download` | `compliance.snapshot.download` |
| Print | `.print` | `hr.idcard.print` |
| View history | `.history` | `attendance.daily.history` |
| View sensitive fields | `field.<class>.view` | `field.pii.view`, `field.bank.view`, `field.salary.view` |
| Run assessment | `.assess` | `compliance.assessment.assess` |
| Manage rules | `.rules.manage` | `buyer.rules.manage` |
| Manage snapshots | `.snapshot.manage` | `compliance.snapshot.manage` |

- Permissions are registered **in code** (each endpoint's `[Authorize(Policy = "Permission:…")]`) and synced into the `Permissions` table at startup with `Module`, `Action`, `IsSensitive`, `AllowedModes`. The admin can assign them, not invent them (an invented code would protect nothing).
- An architecture test fails the build if an endpoint has no permission policy, or uses a code that is not registered.
- The role-list policies in `Program.cs` (e.g. `PayrollReprocess`) are migrated to permission codes.

## 7. Navigation and dashboards

- `NavigationItems (Code, ParentCode, Label, Route, Icon, Order, RequiredPermission, AllowedModes, IsActive)` seeded from `sidebar-data.ts` **[existing]**.
- `RoutePermissions` **[existing]** links routes to permissions and is now actually used: `GET /auth/context` returns the menu already filtered for the user and mode.
- Dashboards: `DashboardWidgets (Code, Function, RequiredPermission, AllowedModes)` and `RoleDashboards (RoleId, ModeCode, WidgetCodes[])`.
- The frontend keeps `access-config.ts` only as a fallback during migration, then removes the hard-coded role lists.

## 8. Audit of administration

Every create/update/publish/approve in the control center writes an `AuditEvents` row with old and new values (JSON), reason, actor, approver. The "System logs" tab filters by `Module = access`.
