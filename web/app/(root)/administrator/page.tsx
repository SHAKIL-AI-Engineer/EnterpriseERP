"use client";

import * as React from "react";
import Link from "next/link";
import {
  IconActivity,
  IconAlertTriangle,
  IconArrowRight,
  IconBug,
  IconClipboardCheck,
  IconDatabase,
  IconFileText,
  IconLock,
  IconLockOpen,
  IconReceipt2,
  IconRefresh,
  IconShieldCheck,
  IconUserCheck,
  IconUserPlus,
  IconUserQuestion,
  IconUsers,
} from "@tabler/icons-react";

import { Button } from "@/components/ui/button";
import {
  AdminPageHeader,
  AdminPanel,
  AdminStats,
  EmptyState,
  InitialsAvatar,
  StatusPill,
  relativeTime,
  useIsSuperAdmin,
} from "@/components/administrator/admin-ui";
import { authService, type RoleDetails, type User } from "@/lib/services/auth";
import { administratorService, type AdministratorEvent, type AdministratorOverview } from "@/lib/services/administrator";
import { cn } from "@/lib/utils";

export default function AdministratorDashboardPage() {
  const superAdmin = useIsSuperAdmin();
  const [users, setUsers] = React.useState<User[]>([]);
  const [roles, setRoles] = React.useState<RoleDetails[]>([]);
  const [overview, setOverview] = React.useState<AdministratorOverview | null>(null);
  const [errors, setErrors] = React.useState<AdministratorEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [failed, setFailed] = React.useState<string[]>([]);

  const load = React.useCallback(async () => {
    setLoading(true);
    const [u, r, o, e] = await Promise.allSettled([
      authService.getUsers(),
      authService.getRoles(),
      administratorService.getOverview(),
      administratorService.getLogs({ errorsOnly: true, unresolvedOnly: true, limit: 5 }),
    ]);
    setUsers(u.status === "fulfilled" ? u.value : []);
    setRoles(r.status === "fulfilled" ? r.value : []);
    setOverview(o.status === "fulfilled" ? o.value : null);
    setErrors(e.status === "fulfilled" ? e.value : []);
    setFailed([
      u.status === "rejected" && "users",
      r.status === "rejected" && "roles",
      o.status === "rejected" && "operations",
    ].filter(Boolean) as string[]);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const active = users.filter((u) => u.isActive && u.status !== 0);
  const pending = users.filter((u) => u.status === 0);
  const locked = users.filter((u) => u.isLocked);
  const twoFactor = users.filter((u) => u.twoFactorEnabled).length;
  const recent = [...users]
    .filter((u) => u.lastLoginAt)
    .sort((a, b) => String(b.lastLoginAt).localeCompare(String(a.lastLoginAt)))
    .slice(0, 6);
  const roleRows = [...roles].sort((a, b) => b.userCount - a.userCount);
  const maxRole = Math.max(1, ...roleRows.map((r) => r.userCount));

  const attention = [
    pending.length > 0 && {
      icon: IconUserQuestion,
      tone: "amber" as const,
      text: `${pending.length} account${pending.length > 1 ? "s" : ""} waiting for approval`,
      href: "/administrator/users",
    },
    locked.length > 0 && {
      icon: IconLock,
      tone: "red" as const,
      text: `${locked.length} locked account${locked.length > 1 ? "s" : ""}`,
      href: "/administrator/users",
    },
    (overview?.unresolvedErrors ?? 0) > 0 && {
      icon: IconAlertTriangle,
      tone: "red" as const,
      text: `${overview!.unresolvedErrors} unresolved request error${overview!.unresolvedErrors > 1 ? "s" : ""}`,
      href: "/administrator/errors",
    },
    (overview?.openBugs ?? 0) > 0 && {
      icon: IconBug,
      tone: "amber" as const,
      text: `${overview!.openBugs} open bug report${overview!.openBugs > 1 ? "s" : ""}`,
      href: "/administrator/bugs",
    },
  ].filter(Boolean) as { icon: React.ElementType; tone: "amber" | "red"; text: string; href: string }[];

  const shortcuts = [
    { title: "Add a user", href: "/administrator/users", icon: IconUserPlus },
    { title: "Roles & permissions", href: "/administrator/permissions", icon: IconLock },
    { title: "Pending approvals", href: "/administrator/approvals", icon: IconClipboardCheck },
    { title: "System logs", href: "/administrator/logs", icon: IconFileText },
    ...(superAdmin
      ? [
          { title: "Payroll policies", href: "/administrator/payroll-policies", icon: IconReceipt2 },
          { title: "Database backups", href: "/administrator/database", icon: IconDatabase },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Overview"
        description="Who can sign in, what needs your attention, and how the system is running."
        actions={
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <IconRefresh className={cn("mr-2 size-4", loading && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      {failed.length > 0 && !loading && (
        <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-sm text-amber-700 dark:text-amber-300">
          Could not load {failed.join(", ")}. The rest of the page is up to date; use Refresh to retry.
        </div>
      )}

      <AdminStats
        loading={loading}
        items={[
          { label: "Active users", value: active.length, hint: `${users.length} accounts in total`, icon: IconUserCheck, tone: "green" },
          { label: "Waiting for approval", value: pending.length, hint: "New account requests", icon: IconUserQuestion, tone: "amber" },
          { label: "Locked accounts", value: locked.length, hint: "Too many failed sign-ins", icon: IconLock, tone: "red" },
          {
            label: "Two-step sign-in",
            value: users.length ? `${Math.round((twoFactor / users.length) * 100)}%` : "—",
            hint: `${twoFactor} of ${users.length} users`,
            icon: IconShieldCheck,
            tone: "blue",
          },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <AdminPanel title="Needs attention" description="Cleared items disappear from this list.">
          {loading ? (
            <p className="p-4 text-sm text-muted-foreground">Checking…</p>
          ) : attention.length === 0 ? (
            <EmptyState icon={IconShieldCheck} title="All clear" description="No pending accounts, locked users, open errors or bugs." />
          ) : (
            <ul className="divide-y">
              {attention.map((a) => (
                <li key={a.text}>
                  <Link href={a.href} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-muted/40">
                    <span
                      className={cn(
                        "flex size-8 items-center justify-center rounded-lg",
                        a.tone === "red" ? "bg-rose-500/10 text-rose-600 dark:text-rose-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400",
                      )}
                    >
                      <a.icon className="size-4" />
                    </span>
                    <span className="flex-1">{a.text}</span>
                    <IconArrowRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </AdminPanel>

        <AdminPanel
          title="Users by role"
          description={`${roles.length} roles configured`}
          toolbar={
            <Button asChild variant="ghost" size="sm" className="h-8">
              <Link href="/administrator/permissions">Manage</Link>
            </Button>
          }
        >
          {roleRows.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">{loading ? "Loading…" : "No roles found."}</p>
          ) : (
            <ul className="space-y-2.5 p-4">
              {roleRows.slice(0, 8).map((r) => (
                <li key={r.id} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span className="truncate">{r.name}</span>
                    <span className="tabular-nums text-muted-foreground">{r.userCount}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary/70" style={{ width: `${(r.userCount / maxRole) * 100}%` }} />
                  </div>
                </li>
              ))}
              {roleRows.length > 8 && <li className="text-xs text-muted-foreground">+{roleRows.length - 8} more roles</li>}
            </ul>
          )}
        </AdminPanel>

        <AdminPanel title="System health" description={overview ? `Source: ${overview.source}` : "Administrator service"}>
          <ul className="divide-y text-sm">
            <HealthRow icon={IconActivity} label="Requests in the last 24 hours" value={overview?.requestsLast24Hours} href="/administrator/logs" />
            <HealthRow icon={IconAlertTriangle} label="Unresolved errors" value={overview?.unresolvedErrors} href="/administrator/errors" warn />
            <HealthRow icon={IconBug} label="Open bug reports" value={overview?.openBugs} href="/administrator/bugs" warn />
          </ul>
          {errors.length > 0 && (
            <div className="border-t px-4 py-3">
              <p className="mb-2 text-xs font-medium text-muted-foreground">Latest unresolved errors</p>
              <ul className="space-y-1.5">
                {errors.slice(0, 3).map((e) => (
                  <li key={e.id} className="flex items-center gap-2 text-xs">
                    <StatusPill tone={e.statusCode >= 500 ? "red" : "amber"}>{e.statusCode}</StatusPill>
                    <span className="truncate font-mono" title={e.path}>
                      {e.method} {e.path}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </AdminPanel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <AdminPanel
          title="Recent sign-ins"
          toolbar={
            <Button asChild variant="ghost" size="sm" className="h-8">
              <Link href="/administrator/users">All users</Link>
            </Button>
          }
        >
          {recent.length === 0 ? (
            <EmptyState icon={IconUsers} title={loading ? "Loading…" : "No sign-ins recorded yet"} />
          ) : (
            <ul className="divide-y">
              {recent.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-4 py-2.5">
                  <InitialsAvatar name={u.fullName || u.username} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{u.fullName || u.username}</p>
                    <p className="truncate text-xs text-muted-foreground">{u.roles.join(", ") || "No role"}</p>
                  </div>
                  <span className="whitespace-nowrap text-xs text-muted-foreground">{relativeTime(u.lastLoginAt)}</span>
                  {u.isLocked ? (
                    <StatusPill tone="red">Locked</StatusPill>
                  ) : u.twoFactorEnabled ? (
                    <StatusPill tone="green">2-step</StatusPill>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </AdminPanel>

        <AdminPanel title="Shortcuts">
          <div className="grid grid-cols-2 gap-2 p-3">
            {shortcuts.map((s) => (
              <Link
                key={s.href + s.title}
                href={s.href}
                className="flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-muted/40"
              >
                <s.icon className="size-4 text-primary" />
                <span className="truncate">{s.title}</span>
              </Link>
            ))}
          </div>
          {!superAdmin && (
            <p className="flex items-center gap-1.5 border-t px-4 py-2.5 text-xs text-muted-foreground">
              <IconLockOpen className="size-3.5" />
              Payroll policies, database tools and Superadmin accounts are managed by Superadmins.
            </p>
          )}
        </AdminPanel>
      </div>
    </div>
  );
}

function HealthRow({ icon: Icon, label, value, href, warn }: { icon: React.ElementType; label: string; value?: number; href: string; warn?: boolean }) {
  const bad = warn && (value ?? 0) > 0;
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40">
        <Icon className={cn("size-4", bad ? "text-rose-500" : "text-muted-foreground")} />
        <span className="flex-1">{label}</span>
        <strong className={cn("tabular-nums", bad && "text-rose-600 dark:text-rose-400")}>{value?.toLocaleString() ?? "—"}</strong>
      </Link>
    </li>
  );
}
