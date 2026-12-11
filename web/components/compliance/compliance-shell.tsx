"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconShieldCheck } from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/providers/auth-provider";
import { canAccessRoute } from "@/lib/auth/access-config";

const links = [
  { href: "/compliance/auditor", label: "Auditor view" },
  { href: "/compliance/pre-audit", label: "Pre-audit" },
  { href: "/compliance/rules", label: "Rule sets" },
  { href: "/compliance/auditors", label: "Auditor access" },
  { href: "/compliance/audit-log", label: "Audit log" },
];

export function ComplianceShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { user } = useAuth();
  const visibleLinks = links.filter((link) =>
    canAccessRoute(link.href, user?.roles ?? [], user?.permissions ?? []),
  );

  return (
    <div className="flex flex-col gap-6 py-6 animate-in fade-in duration-500">
      <div className="flex flex-col gap-4 px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <IconShieldCheck className="size-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
              <p className="max-w-3xl text-sm text-muted-foreground">{subtitle}</p>
            </div>
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>

        {visibleLinks.length > 1 ? (
          <nav className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1" aria-label="Compliance sections">
            {visibleLinks.map((link) => {
              const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
                  )}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        ) : null}
      </div>
      {children}
    </div>
  );
}
