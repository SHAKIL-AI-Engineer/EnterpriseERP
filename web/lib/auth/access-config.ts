export type RouteRule = {
  path: string;
  permissions?: string[];
  roles?: string[];
  superAdminOnly?: boolean;
};

/** Single source of truth for route RBAC (proxy, RouteAccessGuard, sidebar). */
export const routeRules: RouteRule[] = [
  { path: "/administrator", roles: ["Admin"], superAdminOnly: false },
  { path: "/administrator/payroll-policies", superAdminOnly: true },
  { path: "/management/human-resource", permissions: ["hr.employees.read"], roles: ["HR", "Management", "HR Officer"] },
  { path: "/management/attendance", permissions: ["attendance.read"], roles: ["HR", "Management", "HR Officer"] },
  { path: "/management/leave", permissions: ["leave.read"], roles: ["HR", "Management", "HR Officer"] },
  { path: "/management/payroll", permissions: ["payroll.read"], roles: ["HR", "Management"] },
  { path: "/management/data-process", permissions: ["dataprocess.read"], roles: ["IT Officer", "HR", "Management"] },
  { path: "/management", roles: ["HR", "Management", "HR Officer", "IT Officer"] },
  { path: "/accounts", permissions: ["accounts.module.access"], roles: ["Accounts", "Accountant", "Account Officer"] },
  { path: "/production", permissions: ["production.read"], roles: ["Admin", "Production", "ProductionManager"] },
  { path: "/store", permissions: ["store.read"], roles: ["Admin", "Store", "StoreKeeper"] },
  { path: "/merchandising", permissions: ["merchandising.read"], roles: ["Admin", "Merchandising", "Merchandiser"] },
  { path: "/cutting", permissions: ["cutting.read"], roles: ["Admin", "Cutting"] },
  {
    path: "/compliance",
    permissions: ["compliance.auditor.read", "compliance.preaudit.read", "compliance.rules.read", "compliance.auditors.manage", "compliance.auditlog.read"],
    roles: ["Buyer Auditor", "Compliance Officer", "Compliance Admin", "Admin", "HR"],
  },
  { path: "/compliance/auditor", permissions: ["compliance.auditor.read"], roles: ["Buyer Auditor", "Compliance Officer", "Compliance Admin", "Admin"] },
  { path: "/compliance/pre-audit", permissions: ["compliance.preaudit.read"], roles: ["Compliance Officer", "Compliance Admin", "Admin", "HR"] },
  { path: "/compliance/rules", permissions: ["compliance.rules.read"], roles: ["Compliance Officer", "Compliance Admin", "Admin"] },
  { path: "/compliance/auditors", permissions: ["compliance.auditors.manage"], roles: ["Compliance Admin", "Admin"] },
  { path: "/compliance/audit-log", permissions: ["compliance.auditlog.read"], roles: ["Compliance Admin", "Admin"] },
  {
    path: "/security",
    permissions: ["security.read"],
    roles: ["SuperAdmin", "Admin", "SecurityManager", "SecurityOfficer", "GateOfficer"],
  },
];

export function findMatchingRouteRule(pathname: string): RouteRule | undefined {
  const sorted = [...routeRules].sort((a, b) => b.path.length - a.path.length);
  return sorted.find((rule) => pathname === rule.path || pathname.startsWith(`${rule.path}/`));
}

export function canAccessRoute(
  pathname: string,
  roles: string[],
  permissions: string[] = [],
): boolean {
  if (roles.includes("SuperAdmin")) {
    return true;
  }

  // Buyer Auditors are read-only and may only open the auditor area (the API enforces the same lock).
  // The /compliance landing page is allowed exactly; only /compliance/auditor may match as a prefix,
  // otherwise every internal compliance page (pre-audit, rules, audit log) would be allowed too.
  if (roles.includes("Buyer Auditor")) {
    if (pathname === "/compliance") return true;
    return ["/compliance/auditor", "/profile", "/unauthorized"].some(
      (p) => pathname === p || pathname.startsWith(p + "/"),
    );
  }

  const rule = findMatchingRouteRule(pathname);
  if (!rule) {
    return true;
  }

  if (rule.superAdminOnly) {
    return false;
  }

  if (rule.permissions?.length && rule.permissions.some((p) => permissions.includes(p))) {
    return true;
  }

  if (rule.roles?.length && rule.roles.some((r) => roles.includes(r))) {
    return true;
  }

  // Logged-in user without matching permission/role on this module
  return false;
}
