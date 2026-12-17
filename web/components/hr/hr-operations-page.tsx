"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { IconCheck, IconCircleCheck, IconClockPlay, IconListCheck, IconPlus, IconRefresh, IconSearch, IconUsers } from "@tabler/icons-react";
import { toast } from "sonner";

import api from "@/lib/api";
import { getHttpErrorMessage, unwrapApiData } from "@/lib/api-response";
import { useCompanyContext } from "@/components/providers/company-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Kpi, Panel, Segmented } from "@/components/dashboard/dashboard-kit";
import { cn } from "@/lib/utils";

type Operation = { id: string; employeeId: string; employeeName: string; title: string; notes: string; status: string; startedAt: string; completedAt?: string };
type Employee = { id: string; fullName: string; employeeID: string };
type Payload = { items: Operation[]; employees: Employee[] };
type Filter = "Open" | "Completed" | "All";

const TEMPLATES: Record<"Movement" | "Lifecycle", string[]> = {
  Lifecycle: ["Onboarding", "Probation review", "Confirmation", "Annual performance review", "Contract renewal", "Promotion review", "Offboarding"],
  Movement: ["Official visit", "Bank", "Medical", "Personal", "Training"],
};

const fmt = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

function duration(from: string, to?: string) {
  const mins = Math.max(0, Math.round(((to ? new Date(to) : new Date()).getTime() - new Date(from).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  if (mins < 60 * 24) return `${Math.floor(mins / 60)} h ${mins % 60} min`;
  return `${Math.floor(mins / 1440)} d ${Math.floor((mins % 1440) / 60)} h`;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

export function HrOperationsPage({ kind }: { kind: "Movement" | "Lifecycle" }) {
  const isMovement = kind === "Movement";
  const { activeCompanyId, companies } = useCompanyContext();
  const company = activeCompanyId ?? "";
  const companyName = companies.find((c) => c.entityId === company)?.companyNameEn ?? "";

  const [data, setData] = useState<Payload>({ items: [], employees: [] });
  const [employee, setEmployee] = useState("");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("Open");
  const [search, setSearch] = useState("");

  const reload = useCallback(async () => {
    if (!company) { setData({ items: [], employees: [] }); return; }
    setLoading(true); setError("");
    try {
      setData(unwrapApiData<Payload>((await api.get("hr/operations", { params: { companyId: company, kind } })).data));
    } catch (e) {
      setData({ items: [], employees: [] });
      setError(getHttpErrorMessage(e, "Unable to load records."));
    } finally {
      setLoading(false);
    }
  }, [company, kind]);
  useEffect(() => { setEmployee(""); void reload(); }, [reload]);

  async function create() {
    setBusy(true);
    try {
      await api.post("hr/operations", { companyId: company, employeeId: employee, kind, title: title.trim(), notes: notes.trim() });
      setTitle(""); setNotes(""); setEmployee(""); setEmployeeSearch("");
      toast.success(isMovement ? "Departure recorded." : "Task created.");
      await reload();
    } catch (e) {
      toast.error(getHttpErrorMessage(e, "Unable to save record."));
    } finally {
      setBusy(false);
    }
  }

  async function complete(id: string) {
    setBusy(true);
    try {
      await api.post(`hr/operations/${id}/complete`, null, { params: { companyId: company } });
      toast.success(isMovement ? "Return recorded." : "Task completed.");
      await reload();
    } catch (e) {
      toast.error(getHttpErrorMessage(e, "Unable to complete record."));
    } finally {
      setBusy(false);
    }
  }

  const employeeOptions = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    const list = q ? data.employees.filter((e) => e.fullName.toLowerCase().includes(q) || e.employeeID.toLowerCase().includes(q)) : data.employees;
    return list.slice(0, 300);
  }, [data.employees, employeeSearch]);

  const codeById = useMemo(() => new Map(data.employees.map((e) => [e.id, e.employeeID])), [data.employees]);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const open = data.items.filter((r) => r.status === "Open");
  const done = data.items.filter((r) => r.status !== "Open");
  const doneThisMonth = done.filter((r) => r.completedAt && new Date(r.completedAt) >= monthStart);
  const peopleWithOpen = new Set(open.map((r) => r.employeeId)).size;

  const visible = data.items.filter((r) => {
    if (filter === "Open" && r.status !== "Open") return false;
    if (filter === "Completed" && r.status === "Open") return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [r.employeeName, r.title, r.notes, codeById.get(r.employeeId) ?? ""].some((v) => v.toLowerCase().includes(q));
  });

  return (
    <div className="viz-root flex flex-col gap-5 p-4 lg:p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{isMovement ? "Employee movement register" : "Employee lifecycle tasks"}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {isMovement ? "Record when employees leave during working hours and when they return." : "Track onboarding, probation, reviews and offboarding for each employee."}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {companyName || "No company selected"} · <span className="font-medium text-foreground">Active employees only</span>
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={loading || !company} onClick={() => void reload()} className="self-start md:self-auto">
          <IconRefresh className={cn("mr-2 size-4", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {!company && <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">Choose a company in the top bar.</p>}
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">{error}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={isMovement ? "Out now" : "Open tasks"} value={open.length} icon={isMovement ? IconClockPlay : IconListCheck} tone="amber" loading={loading} />
        <Kpi label={isMovement ? "Returned this month" : "Completed this month"} value={doneThisMonth.length} icon={IconCircleCheck} tone="green" loading={loading} />
        <Kpi label={isMovement ? "Employees out" : "Employees with open tasks"} value={peopleWithOpen} icon={IconUsers} tone="blue" loading={loading} />
        <Kpi label="Active employees" value={data.employees.length} hint={`${data.items.length} records in total`} icon={IconUsers} tone="slate" loading={loading} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Panel title={isMovement ? "Record a departure" : "New task"} description={isMovement ? "Pick the employee and where they are going." : "Pick an employee and a task."}>
          <div className="space-y-4 p-5">
            <div className="space-y-1.5">
              <Label htmlFor="op-employee-search">Employee</Label>
              <div className="relative">
                <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="op-employee-search" placeholder="Search name or ID…" value={employeeSearch} onChange={(e) => setEmployeeSearch(e.target.value)} disabled={loading || !company} className="pl-8" />
              </div>
              <NativeSelect aria-label="Employee" value={employee} onChange={(e) => setEmployee(e.target.value)} disabled={loading || !company} className="w-full">
                <option value="">{employeeOptions.length ? `Select employee (${employeeOptions.length}${employeeOptions.length === 300 ? "+" : ""})` : "No matching employee"}</option>
                {employeeOptions.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeID} · {e.fullName}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-title">{isMovement ? "Destination or reason" : "Task"}</Label>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES[kind].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTitle(t)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                      title === t ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <Input id="op-title" placeholder={isMovement ? "e.g. Bank visit" : "e.g. Probation review"} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="op-notes">Notes</Label>
              <Textarea id="op-notes" placeholder="Optional" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-20" />
            </div>
            <Button className="w-full gap-2" disabled={busy || loading || !company || !employee || !title.trim()} onClick={() => void create()}>
              <IconPlus className="size-4" />
              {isMovement ? "Record departure" : "Create task"}
            </Button>
          </div>
        </Panel>

        <Panel
          className="xl:col-span-2"
          title={isMovement ? "Movements" : "Tasks"}
          description={`${visible.length} shown`}
          actions={
            <>
              <div className="relative">
                <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Search records" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 w-44 pl-7 text-xs" />
              </div>
              <Segmented
                label="Status"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "Open", label: isMovement ? `Out (${open.length})` : `Open (${open.length})` },
                  { value: "Completed", label: isMovement ? "Returned" : "Completed" },
                  { value: "All", label: "All" },
                ]}
              />
            </>
          }
          footer="Shows the latest 1,000 records for active employees. Times come from the server."
        >
          {loading ? (
            <p className="p-10 text-center text-sm text-muted-foreground">Loading…</p>
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center">
              <IconListCheck className="size-8 text-muted-foreground/60" />
              <p className="text-sm font-medium">{company ? (filter === "Open" ? (isMovement ? "Nobody is out right now" : "No open tasks") : "No records") : "Choose a company"}</p>
            </div>
          ) : (
            <ul className="divide-y">
              {visible.map((row) => {
                const isOpen = row.status === "Open";
                return (
                  <li key={row.id} className="flex flex-wrap items-center gap-3 px-5 py-3 sm:flex-nowrap">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{initials(row.employeeName)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {row.title}
                        <span className="ml-2 font-normal text-muted-foreground">
                          {row.employeeName}
                          {codeById.get(row.employeeId) ? ` · ${codeById.get(row.employeeId)}` : ""}
                        </span>
                      </p>
                      {row.notes && <p className="truncate text-xs text-muted-foreground">{row.notes}</p>}
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {isMovement ? "Out" : "Created"} {fmt(row.startedAt)}
                        {row.completedAt && ` · ${isMovement ? "back" : "done"} ${fmt(row.completedAt)}`}
                        {isMovement && ` · ${duration(row.startedAt, row.completedAt)}`}
                      </p>
                    </div>
                    {isOpen ? (
                      <Button size="sm" variant="outline" className="h-8 gap-1.5" disabled={busy} onClick={() => void complete(row.id)}>
                        <IconCheck className="size-4" />
                        {isMovement ? "Record return" : "Mark done"}
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        <IconCircleCheck className="size-3" />
                        {isMovement ? "Returned" : "Completed"}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
