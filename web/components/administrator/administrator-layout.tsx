"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IconAlertTriangle,
  IconBug,
  IconClipboardCheck,
  IconCrown,
  IconDatabase,
  IconFileText,
  IconLayoutDashboard,
  IconLock,
  IconReceipt2,
  IconShieldCheck,
  IconUsers,
} from "@tabler/icons-react";

import { useAuth } from "@/components/providers/auth-provider";
import { SuperAdminOnly, useIsSuperAdmin } from "@/components/administrator/admin-ui";
import { cn } from "@/lib/utils";

type Section = { title: string; href: string; icon: React.ElementType; superAdminOnly?: boolean };

const groups: { label: string; items: Section[] }[] = [
  { label: "", items: [{ title: "Overview", href: "/administrator", icon: IconLayoutDashboard }] },
  {
    label: "Access",
    items: [
      { title: "Users", href: "/administrator/users", icon: IconUsers },
      { title: "Roles & permissions", href: "/administrator/permissions", icon: IconLock },
      { title: "Approvals", href: "/administrator/approvals", icon: IconClipboardCheck },
    ],
  },
  {
    label: "Operations",
    items: [
      { title: "System logs", href: "/administrator/logs", icon: IconFileText },
      { title: "Errors", href: "/administrator/errors", icon: IconAlertTriangle },
      { title: "Bugs", href: "/administrator/bugs", icon: IconBug },
    ],
  },
  {
    label: "Superadmin",
    items: [
      { title: "Payroll policies", href: "/administrator/payroll-policies", icon: IconReceipt2, superAdminOnly: true },
      { title: "Database", href: "/administrator/database", icon: IconDatabase, superAdminOnly: true },
    ],
  },
];

const SUPERADMIN_PATHS: { prefix: string; feature: string }[] = [
  { prefix: "/administrator/payroll-policies", feature: "Payroll policies" },
  { prefix: "/administrator/database", feature: "Database management" },
  { prefix: "/administrator/backup-database", feature: "Database backups" },
];

const isActive = (pathname: string, href: string) =>
  href === "/administrator" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

export function AdministratorLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const superAdmin = useIsSuperAdmin();
  const blocked = !loading && !superAdmin ? SUPERADMIN_PATHS.find((p) => pathname.startsWith(p.prefix)) : undefined;
  const visibleGroups = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.superAdminOnly || superAdmin) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-5 p-4 lg:p-6">
      <header className="flex flex-col gap-4 border-b pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <IconShieldCheck className="size-5" />
            </span>
            <div>
              <h1 className="text-lg font-semibold leading-tight tracking-tight">Administrator</h1>
              <p className="text-xs text-muted-foreground">Users, access, approvals and system operations</p>
            </div>
          </div>
          {user && (
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
                superAdmin ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : "bg-sky-500/10 text-sky-700 dark:text-sky-400",
              )}
            >
              {superAdmin ? <IconCrown className="size-3.5" /> : <IconShieldCheck className="size-3.5" />}
              {superAdmin ? "Superadmin: full control" : "Administrator"}
            </span>
          )}
        </div>
        <nav aria-label="Administrator sections" className="-mx-1 flex items-center gap-1 overflow-x-auto px-1">
          {visibleGroups.map((group, gi) => (
            <div key={group.label || "home"} className="flex shrink-0 items-center gap-1">
              {gi > 0 && <span className="mx-1.5 h-5 w-px bg-border" aria-hidden />}
              {group.items.map((section) => {
                const active = isActive(pathname, section.href);
                const Icon = section.icon;
                return (
                  <Link
                    key={section.href}
                    href={section.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors",
                      active ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4" />
                    {section.title}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </header>
      <div className="min-w-0">{blocked ? <SuperAdminOnly feature={blocked.feature} /> : children}</div>
    </div>
  );
}
