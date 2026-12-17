"use client";

import * as React from "react";
import { addDays, format, parseISO } from "date-fns";
import {
  IconArrowBackUp,
  IconCalendarWeek,
  IconChevronLeft,
  IconChevronRight,
  IconDeviceFloppy,
  IconLoader2,
  IconRefresh,
  IconSearch,
  IconWand,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { KitHeader, KitPage } from "@/components/hr-kit/kit-ui";
import { ScopedCompanySelect } from "@/components/hr/scoped-company-select";
import { useCompanyFilterScope } from "@/hooks/use-company-filter-scope";
import { getHttpErrorMessage } from "@/lib/api-response";
import { employeeService, type Employee } from "@/lib/services/employee";
import { organogramService, type Department, type Section } from "@/lib/services/organogram";
import {
  shiftService,
  type RosterDay,
  type RosterEmployee,
  type RosterShift,
  type ShiftRoster,
  type ShiftRosterChange,
} from "@/lib/services/shift";
import { cn } from "@/lib/utils";

/** Value of the "regular shift" choice in a day cell. */
const REGULAR = "";

/** Chip colours, given to shifts in a fixed order (by start time) so a shift keeps its colour. */
const CHIP = [
  "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  "bg-sky-500/10 text-sky-700 border-sky-500/30 dark:text-sky-300",
  "bg-violet-500/10 text-violet-700 border-violet-500/30 dark:text-violet-300",
  "bg-amber-500/10 text-amber-800 border-amber-500/30 dark:text-amber-300",
  "bg-rose-500/10 text-rose-700 border-rose-500/30 dark:text-rose-300",
  "bg-teal-500/10 text-teal-700 border-teal-500/30 dark:text-teal-300",
  "bg-indigo-500/10 text-indigo-700 border-indigo-500/30 dark:text-indigo-300",
  "bg-orange-500/10 text-orange-800 border-orange-500/30 dark:text-orange-300",
];

const SPANS = [7, 15, 31] as const;
const PAGE_SIZES = [25, 50, 100] as const;

const dayKey = (employeeId: string, date: string) => `${employeeId}|${date}`;
const isoDay = (d: string) => d.slice(0, 10);

function shortName(name: string | null | undefined) {
  if (!name) return "—";
  return name.length > 10 ? `${name.slice(0, 9)}…` : name;
}

export default function ShiftRosterPage() {
  const { companies } = useCompanyFilterScope();
  const [companyId, setCompanyId] = React.useState("");
  const company = React.useMemo(() => companies.find((c) => c.entityId === companyId), [companies, companyId]);

  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [sections, setSections] = React.useState<Section[]>([]);
  const [departmentId, setDepartmentId] = React.useState<number | "">("");
  const [sectionId, setSectionId] = React.useState<number | "">("");
  const [searchInput, setSearchInput] = React.useState("");
  const [search, setSearch] = React.useState("");

  const [fromDate, setFromDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"));
  const [span, setSpan] = React.useState<number>(7);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState<number>(25);

  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [totalEmployees, setTotalEmployees] = React.useState(0);
  const [roster, setRoster] = React.useState<ShiftRoster | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [reloadKey, setReloadKey] = React.useState(0);

  /** Unsaved changes: day → shift id, or REGULAR to go back to the regular shift. */
  const [edits, setEdits] = React.useState<Record<string, string>>({});
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
  const [bulkShift, setBulkShift] = React.useState("-");
  const [bulkFrom, setBulkFrom] = React.useState("");
  const [bulkTo, setBulkTo] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const days = React.useMemo(
    () => Array.from({ length: span }, (_, i) => format(addDays(parseISO(fromDate), i), "yyyy-MM-dd")),
    [fromDate, span],
  );
  const toDate = days[days.length - 1];

  React.useEffect(() => {
    setBulkFrom(fromDate);
    setBulkTo(toDate);
  }, [fromDate, toDate]);

  // Organogram filters.
  React.useEffect(() => {
    setDepartmentId("");
    setDepartments([]);
    if (!company?.id) return;
    organogramService.getDepartments({ companyId: company.id }).then(setDepartments).catch(() => setDepartments([]));
  }, [company?.id]);

  React.useEffect(() => {
    setSectionId("");
    setSections([]);
    if (departmentId === "") return;
    organogramService.getSections({ departmentId }).then(setSections).catch(() => setSections([]));
  }, [departmentId]);

  // Employees for the page, then their roster.
  React.useEffect(() => {
    if (!company?.id || !companyId) {
      setEmployees([]);
      setRoster(null);
      return;
    }
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const result = await employeeService.getEmployeesPage({
          companyId: company.id,
          status: "Active",
          searchTerm: search || undefined,
          departmentId: departmentId === "" ? undefined : departmentId,
          sectionId: sectionId === "" ? undefined : sectionId,
          page,
          pageSize,
        });
        const list = (result.items ?? []).filter((e) => !!e.entityId);
        const data = await shiftService.getShiftRoster({
          companyId,
          fromDate,
          toDate,
          employeeIds: list.map((e) => e.entityId as string),
        });
        if (!alive) return;
        setEmployees(list);
        setTotalEmployees((result as { totalCount?: number }).totalCount ?? list.length);
        setRoster(data);
      } catch (err) {
        if (alive) toast.error(getHttpErrorMessage(err, "Couldn't load the roster"));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [company?.id, companyId, search, departmentId, sectionId, page, pageSize, fromDate, toDate, reloadKey]);

  const shifts = React.useMemo(() => roster?.shifts ?? [], [roster]);
  const chipOf = React.useMemo(() => {
    const m = new Map<string, string>();
    shifts.forEach((s, i) => m.set(s.id, CHIP[i % CHIP.length]));
    return m;
  }, [shifts]);
  const shiftById = React.useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);
  const defaultShift = shifts.find((s) => s.isDefault);

  const rosterByEmployee = React.useMemo(() => {
    const m = new Map<string, { emp: RosterEmployee; byDate: Map<string, RosterDay> }>();
    for (const emp of roster?.employees ?? []) {
      m.set(emp.employeeId, { emp, byDate: new Map(emp.days.map((d) => [isoDay(d.date), d])) });
    }
    return m;
  }, [roster]);

  /** The shift a day falls back to without a temporary shift. */
  const fallbackOf = (emp: RosterEmployee | undefined, day: RosterDay | undefined) => {
    if (day && day.source !== "Temporary") return { id: day.shiftId, name: day.shiftName, source: day.source };
    if (emp?.regularShiftId) return { id: emp.regularShiftId, name: emp.regularShiftName, source: "Regular" as const };
    return { id: defaultShift?.id ?? null, name: defaultShift?.name ?? null, source: "Default" as const };
  };

  /** Normalises an edit: drop it when it would leave the day as it is now. */
  const setDay = (next: Record<string, string>, employeeId: string, date: string, value: string) => {
    const day = rosterByEmployee.get(employeeId)?.byDate.get(date);
    const current = day?.source === "Temporary" ? (day.shiftId ?? REGULAR) : REGULAR;
    const key = dayKey(employeeId, date);
    if (value === current) delete next[key];
    else next[key] = value;
  };

  const changeCell = (employeeId: string, date: string, value: string) =>
    setEdits((prev) => {
      const next = { ...prev };
      setDay(next, employeeId, date, value);
      return next;
    });

  const changeCount = Object.keys(edits).length;

  const confirmDiscard = () =>
    changeCount === 0 || window.confirm(`You have ${changeCount} unsaved change(s). Discard them?`);

  const go = (fn: () => void) => {
    if (!confirmDiscard()) return;
    setEdits({});
    fn();
  };

  const applyBulk = () => {
    if (selected.size === 0) return toast.error("Tick the employees to change first");
    if (bulkShift === "-") return toast.error("Choose a shift");
    if (!bulkFrom || !bulkTo || bulkTo < bulkFrom) return toast.error("Choose a valid date range");
    const range = days.filter((d) => d >= bulkFrom && d <= bulkTo);
    if (range.length === 0) return toast.error("The dates must be inside the roster shown");
    setEdits((prev) => {
      const next = { ...prev };
      for (const emp of selected) for (const d of range) setDay(next, emp, d, bulkShift);
      return next;
    });
    toast.success(`Set ${selected.size} employee(s) × ${range.length} day(s). Review, then save.`);
  };

  const save = async () => {
    if (!companyId || changeCount === 0) return;
    const changes: ShiftRosterChange[] = Object.entries(edits).map(([key, value]) => {
      const [employeeId, date] = key.split("|");
      return { employeeId, date, shiftId: value === REGULAR ? null : value };
    });
    setSaving(true);
    try {
      const r = await shiftService.saveShiftRoster({ companyId, changes, reason: reason.trim() || null });
      toast.success(
        `Roster saved: ${r?.created ?? 0} added, ${r?.updated ?? 0} changed, ${r?.removed ?? 0} back to regular shift.`,
      );
      setEdits({});
      setReason("");
      setReloadKey((k) => k + 1);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't save the roster"));
    } finally {
      setSaving(false);
    }
  };

  // Warn before leaving the page with unsaved changes.
  React.useEffect(() => {
    if (changeCount === 0) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [changeCount]);

  const allTicked = employees.length > 0 && employees.every((e) => selected.has(e.entityId as string));
  const totalPages = Math.max(1, Math.ceil(totalEmployees / pageSize));
  const tempCount = (roster?.employees ?? []).reduce((n, e) => n + e.days.filter((d) => d.source === "Temporary").length, 0);

  return (
    <KitPage>
      <KitHeader
        icon={IconCalendarWeek}
        title="Shift Roster"
        description="See every employee's shift day by day and change it. Changes are saved as temporary shifts, which attendance uses before the regular shift."
      />

      <Card className="rounded-xl border shadow-none">
        <CardContent className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-6">
          <div className="space-y-1.5 xl:col-span-2">
            <Label className="text-xs text-muted-foreground">Company</Label>
            <ScopedCompanySelect
              value={companyId}
              onChange={(id) =>
                go(() => {
                  setCompanyId(id);
                  setSelected(new Set());
                  setPage(1);
                })
              }
              className="h-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Department</Label>
            <NativeSelect
              value={departmentId === "" ? "" : String(departmentId)}
              onChange={(e) => go(() => { setDepartmentId(e.target.value ? Number(e.target.value) : ""); setPage(1); })}
              disabled={!company}
            >
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.nameEn}</option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Section</Label>
            <NativeSelect
              value={sectionId === "" ? "" : String(sectionId)}
              onChange={(e) => go(() => { setSectionId(e.target.value ? Number(e.target.value) : ""); setPage(1); })}
              disabled={departmentId === ""}
            >
              <option value="">All sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>{s.nameEn}</option>
              ))}
            </NativeSelect>
          </div>
          <form
            className="space-y-1.5 xl:col-span-2"
            onSubmit={(e) => {
              e.preventDefault();
              go(() => { setSearch(searchInput.trim()); setPage(1); });
            }}
          >
            <Label className="text-xs text-muted-foreground">Search</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <IconSearch className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Employee ID, name, punch no." className="h-9 pl-8" />
              </div>
              <Button type="submit" variant="outline" size="sm" className="h-9">Search</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden rounded-xl border shadow-none">
        <CardHeader className="gap-3 border-b bg-muted/20 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="mr-auto">
              <CardTitle className="text-base">
                {format(parseISO(fromDate), "dd MMM yyyy")} – {format(parseISO(toDate), "dd MMM yyyy")}
              </CardTitle>
              <CardDescription>
                {totalEmployees} employee(s) · {tempCount} temporary shift day(s) on this page
              </CardDescription>
            </div>
            <Button variant="outline" size="icon" className="size-8" aria-label="Previous period" onClick={() => go(() => setFromDate((d) => format(addDays(parseISO(d), -span), "yyyy-MM-dd")))}>
              <IconChevronLeft className="size-4" />
            </Button>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => e.target.value && go(() => setFromDate(e.target.value))}
              className="h-8 w-40"
              aria-label="Start date"
            />
            <Button variant="outline" size="icon" className="size-8" aria-label="Next period" onClick={() => go(() => setFromDate((d) => format(addDays(parseISO(d), span), "yyyy-MM-dd")))}>
              <IconChevronRight className="size-4" />
            </Button>
            <div className="flex rounded-md border p-0.5">
              {SPANS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => go(() => setSpan(s))}
                  className={cn("rounded px-2.5 py-1 text-xs", span === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
                >
                  {s} days
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" className="h-8" onClick={() => go(() => setReloadKey((k) => k + 1))} disabled={loading}>
              <IconRefresh className={cn("size-4", loading && "animate-spin")} /> Reload
            </Button>
          </div>

          {/* Bulk change */}
          <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-background p-2.5">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Change ticked employees ({selected.size}) to</Label>
              <NativeSelect value={bulkShift} onChange={(e) => setBulkShift(e.target.value)} className="h-8 w-56">
                <option value="-">Choose shift…</option>
                <option value={REGULAR}>Regular shift (remove temporary)</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.startTime}–{s.endTime})</option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">From</Label>
              <Input type="date" value={bulkFrom} min={fromDate} max={toDate} onChange={(e) => setBulkFrom(e.target.value)} className="h-8 w-40" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">To</Label>
              <Input type="date" value={bulkTo} min={fromDate} max={toDate} onChange={(e) => setBulkTo(e.target.value)} className="h-8 w-40" />
            </div>
            <Button size="sm" variant="secondary" className="h-8" onClick={applyBulk}>
              <IconWand className="size-4" /> Apply to roster
            </Button>
            <p className="basis-full text-xs text-muted-foreground">
              Apply fills the grid; nothing is saved until you press Save roster. You can also change any single day in the grid.
            </p>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {shifts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2 text-xs">
              {shifts.map((s) => (
                <span key={s.id} className={cn("rounded-md border px-2 py-0.5", chipOf.get(s.id))}>
                  {s.name} {s.startTime}–{s.endTime}{s.isCrossDay ? " (+1)" : ""}{s.isDefault ? " · default" : ""}
                </span>
              ))}
              <span className="ml-auto flex items-center gap-3 text-muted-foreground">
                <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-fuchsia-500" /> temporary</span>
                <span className="flex items-center gap-1"><span className="size-2 rounded-sm ring-2 ring-amber-500" /> unsaved</span>
              </span>
            </div>
          )}

          <div className="relative max-h-[65vh] overflow-auto">
            {loading && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-background/60">
                <IconLoader2 className="size-6 animate-spin text-muted-foreground" />
              </div>
            )}
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead className="sticky top-0 z-20 bg-background">
                <tr>
                  <th className="sticky left-0 z-30 border-b border-r bg-background px-2 py-2 text-left">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={allTicked}
                        onCheckedChange={(v) =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            for (const e of employees) {
                              if (v) next.add(e.entityId as string);
                              else next.delete(e.entityId as string);
                            }
                            return next;
                          })
                        }
                        aria-label="Tick all employees on this page"
                      />
                      <span className="font-medium">Employee</span>
                    </div>
                  </th>
                  {days.map((d) => {
                    const date = parseISO(d);
                    const friday = date.getDay() === 5;
                    return (
                      <th key={d} className={cn("min-w-[92px] border-b px-1 py-1.5 text-center font-medium", friday && "bg-muted/60")}>
                        <div className={cn(friday ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>{format(date, "EEE")}</div>
                        <div>{format(date, "dd MMM")}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {!loading && employees.length === 0 && (
                  <tr>
                    <td colSpan={days.length + 1} className="px-3 py-10 text-center text-muted-foreground">
                      {companyId ? "No active employees match the filters." : "Choose a company to see its roster."}
                    </td>
                  </tr>
                )}
                {employees.map((e) => {
                  const id = e.entityId as string;
                  const entry = rosterByEmployee.get(id);
                  return (
                    <tr key={id} className="group">
                      <td className="sticky left-0 z-10 border-b border-r bg-background px-2 py-1.5 group-hover:bg-muted/40">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            checked={selected.has(id)}
                            onCheckedChange={(v) =>
                              setSelected((prev) => {
                                const next = new Set(prev);
                                if (v) next.add(id);
                                else next.delete(id);
                                return next;
                              })
                            }
                            aria-label={`Tick ${e.fullNameEn ?? e.employeeId}`}
                          />
                          <div className="min-w-[170px] max-w-[220px]">
                            <div className="truncate font-medium">
                              <span className="font-mono">{e.employeeId}</span> · {e.fullNameEn}
                            </div>
                            <div className="truncate text-[11px] text-muted-foreground">
                              {e.designationName ?? "—"} · Regular: {entry?.emp.regularShiftName ?? defaultShift?.name ?? "none"}
                            </div>
                          </div>
                        </div>
                      </td>
                      {days.map((d) => {
                        const day = entry?.byDate.get(d);
                        const key = dayKey(id, d);
                        const edited = key in edits;
                        const value = edited ? edits[key] : day?.source === "Temporary" ? (day.shiftId ?? REGULAR) : REGULAR;
                        const fallback = fallbackOf(entry?.emp, day);
                        const shownId = value === REGULAR ? fallback.id : value;
                        const isTemp = value !== REGULAR;
                        const shown: RosterShift | undefined = shownId ? shiftById.get(shownId) : undefined;
                        const title = [
                          `${format(parseISO(d), "EEE dd MMM")}: ${shown?.name ?? fallback.name ?? "no shift"}`,
                          isTemp ? "Temporary shift" : fallback.source === "Default" ? "Company default shift" : "Regular shift",
                          !edited && day?.reason ? `Reason: ${day.reason}` : null,
                          edited ? "Not saved yet" : null,
                        ].filter(Boolean).join("\n");
                        return (
                          <td key={d} className="border-b px-1 py-1 group-hover:bg-muted/40">
                            <div
                              title={title}
                              className={cn(
                                "relative rounded-md border",
                                shownId ? chipOf.get(shownId) : "border-dashed text-muted-foreground",
                                edited && "ring-2 ring-amber-500",
                              )}
                            >
                              {isTemp && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-fuchsia-500" aria-hidden />}
                              <select
                                value={value}
                                onChange={(ev) => changeCell(id, d, ev.target.value)}
                                aria-label={`${e.employeeId} shift on ${d}`}
                                className="w-full cursor-pointer appearance-none bg-transparent px-1.5 py-1 text-center text-[11px] font-medium outline-none"
                              >
                                <option value={REGULAR}>{shortName(fallback.name)}{fallback.source === "Default" ? " (default)" : ""}</option>
                                {shifts.filter((s) => s.id !== fallback.id || value === s.id).map((s) => (
                                  <option key={s.id} value={s.id}>{s.name} · {s.startTime}–{s.endTime}</option>
                                ))}
                              </select>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
            <span>Page {page} of {totalPages}</span>
            <Button variant="outline" size="sm" className="h-7" disabled={page <= 1} onClick={() => go(() => setPage((p) => p - 1))}>Previous</Button>
            <Button variant="outline" size="sm" className="h-7" disabled={page >= totalPages} onClick={() => go(() => setPage((p) => p + 1))}>Next</Button>
            <NativeSelect value={String(pageSize)} onChange={(e) => go(() => { setPageSize(Number(e.target.value)); setPage(1); })} className="h-7 w-28" aria-label="Employees per page">
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>{n} per page</option>
              ))}
            </NativeSelect>
          </div>
        </CardContent>
      </Card>

      {changeCount > 0 && (
        <div className="sticky bottom-3 z-40 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/40 bg-background/95 p-3 shadow-lg backdrop-blur">
          <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
            {changeCount} unsaved change(s)
          </Badge>
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder="Reason (optional), e.g. Line 4 night production"
            className="h-9 min-w-[240px] flex-1"
            aria-label="Reason for the shift change"
          />
          <Button variant="outline" onClick={() => setEdits({})} disabled={saving}>
            <IconArrowBackUp className="size-4" /> Discard
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? <IconLoader2 className="size-4 animate-spin" /> : <IconDeviceFloppy className="size-4" />}
            Save roster
          </Button>
        </div>
      )}
    </KitPage>
  );
}
