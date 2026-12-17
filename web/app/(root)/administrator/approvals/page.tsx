"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { IconCheck, IconClipboardCheck, IconClock, IconRefresh, IconX } from "@tabler/icons-react";
import { toast } from "sonner";

import api from "@/lib/api";
import { unwrapApiData, firstApiErrorMessage } from "@/lib/api-response";
import { companyService, type Company } from "@/lib/services/company";
import { authService } from "@/lib/services/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdminPageHeader,
  AdminPanel,
  AdminStats,
  EmptyState,
  InitialsAvatar,
  StatusPill,
  formatAdminTime,
} from "@/components/administrator/admin-ui";
import { cn } from "@/lib/utils";

type Request = {
  id: string; userId: string; userName: string; fullName: string; email: string;
  requestedBy: string; requestedByName?: string; reviewedByName?: string; requestedAt: string; rolesJson: string; companiesJson: string;
  status: string; reviewedBy?: string; reviewedAt?: string; reason: string;
};

const FILTERS = ["Pending", "Approved", "Rejected", "All"] as const;

function list(value: string): string[] {
  try { return JSON.parse(value); } catch { return []; }
}

const statusTone = (s: string) => (s === "Approved" ? "green" : s === "Rejected" ? "red" : "amber") as "green" | "red" | "amber";

export default function AccountApprovalsPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [rows, setRows] = useState<Request[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("Pending");
  const currentUser = authService.getCurrentUser();
  const actor = currentUser?.id;
  const isSuperAdmin = currentUser?.roles?.includes("SuperAdmin") ?? false;

  const reload = useCallback(async () => {
    setLoading(true); setError("");
    try {
      setRows(unwrapApiData<Request[]>((await api.get("administrator/account-approvals")).data));
      setCompanies(await companyService.getAll().catch(() => []));
    } catch (e) {
      setError(firstApiErrorMessage((e as { response?: { data?: unknown } }).response?.data) || "Unable to load account approvals.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  async function decide(row: Request, approve: boolean) {
    if (!approve && !reason[row.id]?.trim()) { toast.error("Enter a reason to reject."); return; }
    setBusy(row.id);
    try {
      await api.post(`administrator/account-approvals/${row.id}/decision`, { approve, reason: reason[row.id] || "", bootstrapReviewer: false });
      toast.success(approve ? `${row.fullName || row.userName} approved` : `${row.fullName || row.userName} rejected`);
      await reload();
    } catch (e) {
      toast.error(firstApiErrorMessage((e as { response?: { data?: unknown } }).response?.data) || "The decision could not be saved.");
    } finally {
      setBusy(null);
    }
  }

  const counts = useMemo(() => ({
    Pending: rows.filter((r) => r.status === "Pending").length,
    Approved: rows.filter((r) => r.status === "Approved").length,
    Rejected: rows.filter((r) => r.status === "Rejected").length,
    All: rows.length,
  }), [rows]);
  const visible = rows.filter((r) => filter === "All" || r.status === filter);
  const companyName = (id: string) => companies.find((c) => c.entityId?.toLowerCase() === id.toLowerCase())?.companyNameEn ?? id;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Approvals"
        description="New accounts and access changes wait here. A different administrator must approve each request; a Superadmin may approve directly."
        actions={
          <>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/merchandising/approvals">Merchandising approvals</Link>
            </Button>
            <Button variant="outline" size="sm" disabled={loading} onClick={() => void reload()}>
              <IconRefresh className={cn("mr-2 size-4", loading && "animate-spin")} />
              Refresh
            </Button>
          </>
        }
      />

      <AdminStats
        loading={loading}
        items={[
          { label: "Waiting", value: counts.Pending, icon: IconClock, tone: "amber", onClick: () => setFilter("Pending"), active: filter === "Pending" },
          { label: "Approved", value: counts.Approved, icon: IconCheck, tone: "green", onClick: () => setFilter("Approved"), active: filter === "Approved" },
          { label: "Rejected", value: counts.Rejected, icon: IconX, tone: "red", onClick: () => setFilter("Rejected"), active: filter === "Rejected" },
          { label: "All requests", value: counts.All, icon: IconClipboardCheck, tone: "blue", onClick: () => setFilter("All"), active: filter === "All" },
        ]}
      />

      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">{error}</p>}

      <AdminPanel title={`${filter === "All" ? "All" : filter} account requests`} description={`${visible.length} shown`}>
        {loading ? (
          <p className="p-6 text-sm text-muted-foreground">Loading requests…</p>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={IconClipboardCheck}
            title={filter === "Pending" ? "Nothing waiting for approval" : `No ${filter.toLowerCase()} requests`}
            description={filter === "Pending" ? "New account requests will appear here." : undefined}
          />
        ) : (
          <ul className="divide-y">
            {visible.map((row) => {
              const roles = list(row.rolesJson);
              const companyIds = list(row.companiesJson);
              const ownRequest = actor === row.requestedBy && !isSuperAdmin;
              return (
                <li key={row.id} className="grid gap-4 p-4 lg:grid-cols-[1.2fr_1.2fr_1fr_1.3fr]">
                  <div className="flex min-w-0 gap-3">
                    <InitialsAvatar name={row.fullName || row.userName} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{row.fullName || row.userName}</p>
                      <p className="truncate text-xs text-muted-foreground">@{row.userName}{row.email ? ` · ${row.email}` : ""}</p>
                    </div>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap gap-1">
                      {roles.length ? roles.map((r) => <StatusPill key={r} tone={r === "SuperAdmin" ? "amber" : r === "Admin" ? "blue" : "muted"}>{r}</StatusPill>) : <span className="text-xs text-muted-foreground">No role requested</span>}
                    </div>
                    <p className="text-xs text-muted-foreground">{companyIds.length ? companyIds.map(companyName).join(", ") : "No company"}</p>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    <p className="text-foreground">{formatAdminTime(row.requestedAt)}</p>
                    <p>by {row.requestedByName || row.requestedBy}</p>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <StatusPill tone={statusTone(row.status)} dot>{row.status}</StatusPill>
                      {row.reviewedAt && <span className="text-xs text-muted-foreground">{formatAdminTime(row.reviewedAt)}</span>}
                    </div>
                    {row.status === "Pending" ? (
                      ownRequest ? (
                        <p className="text-xs text-muted-foreground">You requested this, so another administrator must review it.</p>
                      ) : (
                        <>
                          <Input
                            aria-label={`Decision reason for ${row.userName}`}
                            maxLength={2000}
                            placeholder="Reason (needed to reject)"
                            value={reason[row.id] || ""}
                            onChange={(e) => setReason((p) => ({ ...p, [row.id]: e.target.value }))}
                            className="h-8"
                          />
                          <div className="flex gap-2">
                            <Button size="sm" className="h-8 flex-1 gap-1.5" disabled={busy !== null} onClick={() => void decide(row, true)}>
                              <IconCheck className="size-4" />Approve
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 flex-1 gap-1.5 text-destructive hover:text-destructive" disabled={busy !== null} onClick={() => void decide(row, false)}>
                              <IconX className="size-4" />Reject
                            </Button>
                          </div>
                        </>
                      )
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {row.reviewedByName && `Reviewed by ${row.reviewedByName}. `}
                        {row.reason}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </AdminPanel>
    </div>
  );
}
