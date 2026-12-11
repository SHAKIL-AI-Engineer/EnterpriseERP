"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { IconLoader2 } from "@tabler/icons-react";
import { useAuth } from "@/components/providers/auth-provider";

export default function ComplianceHomePage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  React.useEffect(() => {
    if (loading) return;
    const roles = user?.roles ?? [];
    if (roles.includes("Buyer Auditor")) {
      router.replace("/compliance/auditor");
      return;
    }
    router.replace("/compliance/pre-audit");
  }, [loading, router, user?.roles]);

  return (
    <div className="flex h-[60vh] items-center justify-center gap-2 text-sm text-muted-foreground">
      <IconLoader2 className="size-4 animate-spin" /> Opening compliance…
    </div>
  );
}
