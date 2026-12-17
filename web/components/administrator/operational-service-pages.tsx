"use client";

import * as React from "react";
import {
  IconAlertTriangle,
  IconBug,
  IconCheck,
  IconCircleCheck,
  IconClock,
  IconFileText,
  IconFlame,
  IconPlus,
  IconRefresh,
  IconSearch,
} from "@tabler/icons-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AdminPageHeader, AdminPanel, AdminStats, EmptyState, StatusPill, formatAdminTime, relativeTime } from "@/components/administrator/admin-ui";
import { administratorService, type AdministratorBug, type AdministratorEvent, type BugReport } from "@/lib/services/administrator";
import { cn } from "@/lib/utils";

const priorities = ["Low", "Medium", "High", "Critical"];
const statuses = ["Open", "InProgress", "Resolved", "Closed"];
const statusLabel = (s: string) => (s === "InProgress" ? "In progress" : s);
const blankReport: BugReport = { title: "", priority: "Medium", affectedPath: "", steps: "", expected: "", actual: "" };

const httpTone = (code: number) => (code >= 500 ? "red" : code >= 400 ? "amber" : "green") as "red" | "amber" | "green";
const priorityTone = (p: string) => (p === "Critical" ? "red" : p === "High" ? "amber" : p === "Medium" ? "blue" : "muted") as "red" | "amber" | "blue" | "muted";
const bugTone = (s: string) => (s === "Resolved" || s === "Closed" ? "green" : s === "InProgress" ? "blue" : "amber") as "green" | "blue" | "amber";

function LoadState({ loading, failed, empty, icon, emptyTitle }: { loading: boolean; failed: boolean; empty: boolean; icon: React.ElementType; emptyTitle: string }) {
  if (loading) return <p role="status" className="p-10 text-center text-sm text-muted-foreground">Loading records…</p>;
  if (failed) return <EmptyState icon={IconAlertTriangle} title="Could not load records" description="Use Refresh to try again." />;
  if (empty) return <EmptyState icon={icon} title={emptyTitle} />;
  return null;
}

function SearchBox({ placeholder, onSearch }: { placeholder: string; onSearch: (value: string) => void }) {
  const [value, setValue] = React.useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSearch(value.trim()); }} className="relative min-w-56 flex-1">
      <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} className="h-9 pl-8" />
    </form>
  );
}

function AdministratorLogView({ errorsOnly = false }: { errorsOnly?: boolean }) {
  const [rows, setRows] = React.useState<AdministratorEvent[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [failed, setFailed] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [level, setLevel] = React.useState("");
  const [unresolvedOnly, setUnresolvedOnly] = React.useState(errorsOnly);
  const [selected, setSelected] = React.useState<AdministratorEvent | null>(null);
  const [notes, setNotes] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true); setFailed(false);
    try { setRows(await administratorService.getLogs({ search, level, errorsOnly, unresolvedOnly, limit: 200 })); }
    catch { setFailed(true); }
    finally { setLoading(false); }
  }, [search, level, errorsOnly, unresolvedOnly]);
  React.useEffect(() => { void load(); }, [load]);

  const resolve = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await administratorService.resolveError(selected.id, !selected.resolved, notes);
      toast.success(selected.resolved ? "Error reopened" : "Error marked resolved");
      setSelected(null); await load();
    } catch { toast.error("Could not update the error"); }
    finally { setSaving(false); }
  };

  const serverErrors = rows.filter((r) => r.statusCode >= 500).length;
  const clientErrors = rows.filter((r) => r.statusCode >= 400 && r.statusCode < 500).length;
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.durationMs, 0) / rows.length) : 0;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={errorsOnly ? "Errors" : "System logs"}
        description={errorsOnly
          ? "Failed requests to investigate. Add a note and mark each one resolved, or reopen it if it comes back."
          : "Changes made through the API and every failed request. Request bodies, query strings and passwords are never stored."}
        actions={<Button variant="outline" size="sm" onClick={load} disabled={loading}><IconRefresh className={cn("mr-2 size-4", loading && "animate-spin")} />Refresh</Button>}
      />

      <AdminStats
        loading={loading}
        items={errorsOnly
          ? [
              { label: unresolvedOnly ? "Unresolved" : "Errors shown", value: rows.length, icon: IconAlertTriangle, tone: "amber" },
              { label: "Server errors (5xx)", value: serverErrors, icon: IconFlame, tone: "red" },
              { label: "Request errors (4xx)", value: clientErrors, icon: IconAlertTriangle, tone: "amber" },
              { label: "Resolved in list", value: rows.filter((r) => r.resolved).length, icon: IconCircleCheck, tone: "green" },
            ]
          : [
              { label: "Records shown", value: rows.length, hint: "Latest 200", icon: IconFileText, tone: "blue" },
              { label: "Server errors (5xx)", value: serverErrors, icon: IconFlame, tone: "red" },
              { label: "Request errors (4xx)", value: clientErrors, icon: IconAlertTriangle, tone: "amber" },
              { label: "Average duration", value: rows.length ? `${avg.toLocaleString()} ms` : "—", icon: IconClock, tone: "violet" },
            ]}
      />

      <AdminPanel
        toolbar={
          <>
            <SearchBox placeholder="Search path, trace ID or user ID…" onSearch={setSearch} />
            {!errorsOnly && (
              <NativeSelect aria-label="Log level" className="h-9 w-40" value={level} onChange={(e) => setLevel(e.target.value)}>
                <option value="">All levels</option><option>Information</option><option>Warning</option><option>Error</option>
              </NativeSelect>
            )}
            {errorsOnly && (
              <NativeSelect aria-label="Error status" className="h-9 w-44" value={unresolvedOnly ? "unresolved" : "all"} onChange={(e) => setUnresolvedOnly(e.target.value === "unresolved")}>
                <option value="unresolved">Unresolved errors</option><option value="all">All errors</option>
              </NativeSelect>
            )}
          </>
        }
        footer="Latest 200 matching records from Platform Host. Use the trace ID to find the request in the service console logs."
      >
        <LoadState loading={loading} failed={failed} empty={rows.length === 0} icon={errorsOnly ? IconCircleCheck : IconFileText} emptyTitle={errorsOnly ? "No errors to investigate" : "No matching records"} />
        {!loading && !failed && rows.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Request</TableHead>
                  <TableHead className="text-center">Result</TableHead>
                  <TableHead className="text-right">Duration</TableHead>
                  <TableHead className="text-center">{errorsOnly ? "Status" : "Level"}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} className="cursor-pointer" onClick={() => { setSelected(row); setNotes(row.resolution); }}>
                    <TableCell className="whitespace-nowrap text-xs" title={formatAdminTime(row.createdAt)}>{relativeTime(row.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold">{row.method}</span>
                        <span className="max-w-lg truncate font-mono text-xs" title={row.path}>{row.path}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center"><StatusPill tone={httpTone(row.statusCode)}>{row.statusCode}</StatusPill></TableCell>
                    <TableCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">{row.durationMs.toLocaleString()} ms</TableCell>
                    <TableCell className="text-center">
                      {errorsOnly
                        ? <StatusPill tone={row.resolved ? "green" : "amber"} dot>{row.resolved ? "Resolved" : "Open"}</StatusPill>
                        : <StatusPill tone={row.level === "Error" ? "red" : row.level === "Warning" ? "amber" : "muted"}>{row.level}</StatusPill>}
                    </TableCell>
                    <TableCell className="text-right"><Button size="sm" variant="ghost" className="h-8">Details</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </AdminPanel>

      <Dialog open={!!selected} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Request details</DialogTitle>
            <DialogDescription>Use the trace ID to find this request in the service logs.</DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4">
              <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 rounded-lg bg-muted/50 p-3 text-sm">
                <dt className="text-muted-foreground">Request</dt><dd className="break-all font-mono text-xs">{selected.method} {selected.path}</dd>
                <dt className="text-muted-foreground">Result</dt><dd><StatusPill tone={httpTone(selected.statusCode)}>HTTP {selected.statusCode}</StatusPill> <span className="text-xs text-muted-foreground">{selected.durationMs} ms</span></dd>
                <dt className="text-muted-foreground">When</dt><dd>{formatAdminTime(selected.createdAt)}</dd>
                <dt className="text-muted-foreground">Trace ID</dt><dd className="break-all font-mono text-xs">{selected.traceId}</dd>
                <dt className="text-muted-foreground">User ID</dt><dd className="break-all font-mono text-xs">{selected.actor}</dd>
              </dl>
              {selected.statusCode >= 400 && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="resolution-notes">Resolution notes</Label>
                    <Textarea id="resolution-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className="min-h-28" placeholder="What caused it and what was done…" />
                  </div>
                  {selected.resolvedAt && <p className="text-xs text-muted-foreground">Resolved {formatAdminTime(selected.resolvedAt)} by {selected.resolvedBy}</p>}
                  <DialogFooter>
                    <Button onClick={resolve} disabled={saving} variant={selected.resolved ? "outline" : "default"}>
                      <IconCheck className="mr-2 size-4" />{saving ? "Saving…" : selected.resolved ? "Reopen error" : "Mark resolved"}
                    </Button>
                  </DialogFooter>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SystemLogsPage() { return <AdministratorLogView />; }
export function ErrorHandlingPage() { return <AdministratorLogView errorsOnly />; }

export function SystemBugsPage() {
  const [rows, setRows] = React.useState<AdministratorBug[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [failed, setFailed] = React.useState(false);
  const [status, setStatus] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [report, setReport] = React.useState<BugReport>({ ...blankReport });
  const [selected, setSelected] = React.useState<AdministratorBug | null>(null);
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true); setFailed(false);
    try { setRows(await administratorService.getBugs({ status, search })); }
    catch { setFailed(true); }
    finally { setLoading(false); }
  }, [status, search]);
  React.useEffect(() => { void load(); }, [load]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try {
      await administratorService.reportBug(report);
      toast.success("Bug report saved"); setCreating(false); setReport({ ...blankReport }); await load();
    } catch { toast.error("Could not save the bug report"); }
    finally { setSaving(false); }
  };
  const update = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await administratorService.updateBug(selected.id, { status: selected.status, priority: selected.priority, notes: selected.notes });
      toast.success("Bug updated"); setSelected(null); await load();
    } catch { toast.error("Could not update the bug"); }
    finally { setSaving(false); }
  };

  const count = (s: string) => rows.filter((r) => r.status === s).length;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Bugs"
        description="Problems people have reported. Set a priority, track progress and record how each was fixed."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={load} disabled={loading}><IconRefresh className={cn("mr-2 size-4", loading && "animate-spin")} />Refresh</Button>
            <Button size="sm" onClick={() => setCreating(true)}><IconPlus className="mr-2 size-4" />Report bug</Button>
          </>
        }
      />

      <AdminStats
        loading={loading}
        items={[
          { label: "Open", value: count("Open"), icon: IconBug, tone: "amber", onClick: () => setStatus(status === "Open" ? "" : "Open"), active: status === "Open" },
          { label: "In progress", value: count("InProgress"), icon: IconClock, tone: "blue", onClick: () => setStatus(status === "InProgress" ? "" : "InProgress"), active: status === "InProgress" },
          { label: "Critical or high", value: rows.filter((r) => (r.priority === "Critical" || r.priority === "High") && r.status !== "Resolved" && r.status !== "Closed").length, hint: "Not yet resolved", icon: IconFlame, tone: "red" },
          { label: "Resolved or closed", value: count("Resolved") + count("Closed"), icon: IconCircleCheck, tone: "green" },
        ]}
      />

      <AdminPanel
        toolbar={
          <>
            <SearchBox placeholder="Search title or page…" onSearch={setSearch} />
            <NativeSelect aria-label="Bug status" className="h-9 w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {statuses.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </NativeSelect>
          </>
        }
        footer="Up to 500 matching reports, saved in the Administrator service database."
      >
        <LoadState loading={loading} failed={failed} empty={rows.length === 0} icon={IconBug} emptyTitle="No bug reports" />
        {!loading && !failed && rows.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Bug</TableHead>
                  <TableHead className="text-center">Priority</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} className="cursor-pointer" onClick={() => setSelected({ ...row })}>
                    <TableCell>
                      <p className="font-medium">{row.title}</p>
                      <p className="mt-0.5 font-mono text-xs text-muted-foreground">{row.affectedPath || "No page given"}</p>
                    </TableCell>
                    <TableCell className="text-center"><StatusPill tone={priorityTone(row.priority)}>{row.priority}</StatusPill></TableCell>
                    <TableCell className="text-center"><StatusPill tone={bugTone(row.status)} dot>{statusLabel(row.status)}</StatusPill></TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground" title={formatAdminTime(row.updatedAt)}>{relativeTime(row.updatedAt)}</TableCell>
                    <TableCell className="text-right"><Button size="sm" variant="ghost" className="h-8">Manage</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </AdminPanel>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><IconBug className="size-5" />Report a bug</DialogTitle>
            <DialogDescription>Give enough detail for someone else to see the problem.</DialogDescription>
          </DialogHeader>
          <form onSubmit={create} className="space-y-4">
            <div className="space-y-2"><Label htmlFor="bug-title">Title *</Label><Input id="bug-title" required minLength={3} maxLength={160} value={report.title} onChange={(e) => setReport({ ...report, title: e.target.value })} /></div>
            <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
              <div className="space-y-2"><Label htmlFor="bug-path">Page</Label><Input id="bug-path" placeholder="/management/..." maxLength={1024} value={report.affectedPath} onChange={(e) => setReport({ ...report, affectedPath: e.target.value })} /></div>
              <div className="space-y-2"><Label htmlFor="bug-priority">Priority</Label><NativeSelect id="bug-priority" className="w-full" value={report.priority} onChange={(e) => setReport({ ...report, priority: e.target.value })}>{priorities.map((p) => <option key={p}>{p}</option>)}</NativeSelect></div>
            </div>
            <div className="space-y-2"><Label htmlFor="bug-steps">Steps to reproduce *</Label><Textarea id="bug-steps" required minLength={3} maxLength={8000} value={report.steps} onChange={(e) => setReport({ ...report, steps: e.target.value })} className="min-h-28" /></div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="bug-expected">What should happen</Label><Textarea id="bug-expected" maxLength={4000} value={report.expected} onChange={(e) => setReport({ ...report, expected: e.target.value })} /></div>
              <div className="space-y-2"><Label htmlFor="bug-actual">What happened</Label><Textarea id="bug-actual" maxLength={4000} value={report.actual} onChange={(e) => setReport({ ...report, actual: e.target.value })} /></div>
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save report"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selected} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{selected?.title}</DialogTitle>
            <DialogDescription>Update the status, priority and notes.</DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="issue-status">Status</Label><NativeSelect id="issue-status" className="w-full" value={selected.status} onChange={(e) => setSelected({ ...selected, status: e.target.value })}>{statuses.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</NativeSelect></div>
                <div className="space-y-2"><Label htmlFor="issue-priority">Priority</Label><NativeSelect id="issue-priority" className="w-full" value={selected.priority} onChange={(e) => setSelected({ ...selected, priority: e.target.value })}>{priorities.map((p) => <option key={p}>{p}</option>)}</NativeSelect></div>
              </div>
              <div className="space-y-3 rounded-lg bg-muted/50 p-4 text-sm">
                <div><p className="font-medium">Steps to reproduce</p><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{selected.steps}</p></div>
                <div><p className="font-medium">What should happen</p><p className="whitespace-pre-wrap text-muted-foreground">{selected.expected || "Not given"}</p></div>
                <div><p className="font-medium">What happened</p><p className="whitespace-pre-wrap text-muted-foreground">{selected.actual || "Not given"}</p></div>
              </div>
              <p className="break-all text-xs text-muted-foreground">Reported {formatAdminTime(selected.createdAt)} by {selected.reportedBy}</p>
              <div className="space-y-2"><Label htmlFor="issue-notes">Investigation and fix notes</Label><Textarea id="issue-notes" className="min-h-28" maxLength={4000} value={selected.notes} onChange={(e) => setSelected({ ...selected, notes: e.target.value })} /></div>
              <DialogFooter><Button onClick={update} disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button></DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
