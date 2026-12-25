"use client";

import * as React from "react";
import { addDays, format, parseISO } from "date-fns";
import {
  IconArrowBackUp,
  IconCalendarWeek,
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconChevronsRight,
  IconDeviceFloppy,
  IconInfinity,
  IconLoader2,
  IconRefresh,
  IconUsers,
  IconWand,
} from "@tabler/icons-react";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { KitHeader, KitPage } from "@/components/hr-kit/kit-ui";
import { EmployeeIdMultiSelect } from "@/components/hr/employee-id-multi-select";
import { HrFilterCard, HrFilterField } from "@/components/hr/hr-filter-card";
import { ScopedCompanySelect } from "@/components/hr/scoped-company-select";
import { useCompanyFilterScope } from "@/hooks/use-company-filter-scope";
import { getHttpErrorMessage } from "@/lib/api-response";
import { employeeService, type Employee } from "@/lib/services/employee";
import {
  organogramService,
  type Department,
  type Designation,
  type Group,
  type Line,
  type Section,
  type Shift,
} from "@/lib/services/organogram";
import {
  shiftService,
  type RosterDay,
  type RosterEmployee,
  type RosterShift,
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
/** A page never shows more than 50 employees; "all" loads the whole list and pages through it. */
const PAGE_SIZES = [10, 25, 50] as const;
const MAX_PER_PAGE = 50;
/** Server limits: employees per roster query, and changes per save. */
const QUERY_CHUNK = 1000;
const SAVE_CHUNK = 10000;
const MAX_CHANGES = 60000;

type RowsMode = (typeof PAGE_SIZES)[number] | "all";
type Id = number | "All";

type RosterFilters = {
  departmentId: Id;
  sectionId: Id;
  lineId: Id;
  designationId: Id;
  groupId: Id;
  shiftId: Id | "None";
  status: string;
  gender: string;
  religion: string;
  joined: DateRange | undefined;
  employeeIds: string[];
};

const NO_FILTERS: RosterFilters = {
  departmentId: "All",
  sectionId: "All",
  lineId: "All",
  designationId: "All",
  groupId: "All",
  shiftId: "All",
  status: "Active",
  gender: "All",
  religion: "All",
  joined: undefined,
  employeeIds: [],
};

const idOf = (v: Id | "None") => (typeof v === "number" ? v : undefined);
const toId = (v: string): Id => (v === "All" ? "All" : Number(v));

function toQuery(f: RosterFilters) {
  return {
    departmentId: idOf(f.departmentId),
    sectionId: idOf(f.sectionId),
    lineId: idOf(f.lineId),
    designationId: idOf(f.designationId),
    groupId: idOf(f.groupId),
    shiftId: idOf(f.shiftId),
    withoutShift: f.shiftId === "None" || undefined,
    status: f.status,
    gender: f.gender,
    religion: f.religion,
    joinDateFrom: f.joined?.from ? format(f.joined.from, "yyyy-MM-dd") : undefined,
    joinDateTo: f.joined?.from ? format(f.joined.to ?? f.joined.from, "yyyy-MM-dd") : undefined,
    employeeId: f.employeeIds.length ? f.employeeIds.join(",") : undefined,
    // A unique order, so nobody is repeated or missed between pages.
    sortBy: "employeeId",
    sortOrder: "asc" as const,
  };
}

type RosterEntry = { emp: RosterEmployee; byDate: Map<string, RosterDay> };
/** Rosters loaded so far for one company and period. */
type RosterCache = { key: string; shifts: RosterShift[]; byEmployee: Map<string, RosterEntry> };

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
  const [lines, setLines] = React.useState<Line[]>([]);
  const [designations, setDesignations] = React.useState<Designation[]>([]);
  const [groups, setGroups] = React.useState<Group[]>([]);
  const [companyShifts, setCompanyShifts] = React.useState<Shift[]>([]);
  /** What the filter card shows; sent only on Apply. */
  const [draft, setDraft] = React.useState<RosterFilters>(NO_FILTERS);
  const [applied, setApplied] = React.useState<RosterFilters>(NO_FILTERS);
  const patch = (p: Partial<RosterFilters>) => setDraft((prev) => ({ ...prev, ...p }));

  const [fromDate, setFromDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"));
  const [span, setSpan] = React.useState<number>(7);
  const [page, setPage] = React.useState(1);
  const [rows, setRows] = React.useState<RowsMode>(50);
  const showAll = rows === "all";
  const perPage = showAll ? MAX_PER_PAGE : rows;

  /** The current page, or every matching employee when "All" is chosen. */
  const [loaded, setLoaded] = React.useState<Employee[]>([]);
  const [totalEmployees, setTotalEmployees] = React.useState(0);
  const [cache, setCache] = React.useState<RosterCache | null>(null);
  const [loadingEmployees, setLoadingEmployees] = React.useState(false);
  const [loadingRoster, setLoadingRoster] = React.useState(false);
  const [selectingAll, setSelectingAll] = React.useState(false);
  const [applying, setApplying] = React.useState(false);
  const loading = loadingEmployees || loadingRoster;
  const [reloadKey, setReloadKey] = React.useState(0);

  /** Unsaved changes: day → shift id, or REGULAR to go back to the regular shift. */
  const [edits, setEdits] = React.useState<Record<string, string>>({});
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set());
  const [bulkShift, setBulkShift] = React.useState("-");
  const [bulkRange, setBulkRange] = React.useState<DateRange | undefined>();
  const [reason, setReason] = React.useState("");
  /** dates: fill days of the grid (temporary shifts). permanent: a new regular shift with no end date. */
  const [bulkMode, setBulkMode] = React.useState<"dates" | "permanent">("dates");
  const [permanentFrom, setPermanentFrom] = React.useState<Date | undefined>(() => new Date());
  const [removeTemporary, setRemoveTemporary] = React.useState(false);
  const [confirmPermanent, setConfirmPermanent] = React.useState(false);
  const [submittingPermanent, setSubmittingPermanent] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const days = React.useMemo(
    () => Array.from({ length: span }, (_, i) => format(addDays(parseISO(fromDate), i), "yyyy-MM-dd")),
    [fromDate, span],
  );
  const toDate = days[days.length - 1];

  React.useEffect(() => {
    setBulkRange({ from: parseISO(fromDate), to: parseISO(toDate) });
  }, [fromDate, toDate]);

  // Filter choices.
  React.useEffect(() => {
    setDepartments([]);
    setGroups([]);
    setCompanyShifts([]);
    if (!company?.id) return;
    let alive = true;
    Promise.all([
      organogramService.getDepartments({ companyId: company.id }),
      organogramService.getGroups({ companyId: company.id }),
      organogramService.getShifts({ companyId: company.id }),
    ])
      .then(([d, g, s]) => {
        if (!alive) return;
        setDepartments(d);
        setGroups(g);
        setCompanyShifts(s);
      })
      .catch((err) => alive && toast.error(getHttpErrorMessage(err, "Couldn't load the filter choices")));
    return () => {
      alive = false;
    };
  }, [company?.id]);

  React.useEffect(() => {
    setSections([]);
    if (draft.departmentId === "All") return;
    let alive = true;
    organogramService.getSections({ departmentId: draft.departmentId }).then((s) => alive && setSections(s)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [draft.departmentId]);

  React.useEffect(() => {
    setLines([]);
    setDesignations([]);
    if (draft.sectionId === "All") return;
    let alive = true;
    organogramService.getLines({ sectionId: draft.sectionId }).then((l) => alive && setLines(l)).catch(() => {});
    organogramService.getDesignations({ sectionId: draft.sectionId }).then((d) => alive && setDesignations(d)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [draft.sectionId]);

  // Employees: one page from the server, or the whole list once for "All".
  const serverPage = showAll ? 1 : page;
  React.useEffect(() => {
    if (!company?.id) {
      setLoaded([]);
      setTotalEmployees(0);
      return;
    }
    let alive = true;
    setLoadingEmployees(true);
    employeeService
      .getEmployeesPage({
        ...toQuery(applied),
        companyId: company.id,
        page: serverPage,
        pageSize: perPage,
        getAll: showAll || undefined,
      })
      .then((result) => {
        if (!alive) return;
        const list = (result.items ?? []).filter((e) => !!e.entityId);
        setLoaded(list);
        setTotalEmployees(showAll ? list.length : (result.totalCount ?? list.length));
      })
      .catch((err) => {
        if (!alive) return;
        setLoaded([]);
        setTotalEmployees(0);
        toast.error(getHttpErrorMessage(err, "Couldn't load the employees"));
      })
      .finally(() => alive && setLoadingEmployees(false));
    return () => {
      alive = false;
    };
  }, [company?.id, applied, serverPage, perPage, showAll, reloadKey]);

  const totalPages = Math.max(1, Math.ceil(totalEmployees / perPage));
  const employees = React.useMemo(
    () => (showAll ? loaded.slice((page - 1) * MAX_PER_PAGE, page * MAX_PER_PAGE) : loaded),
    [loaded, showAll, page],
  );

  // Rosters of the employees on screen. Pages already seen are kept until the period changes.
  const rosterKey = `${companyId}|${fromDate}|${toDate}|${reloadKey}`;
  const cacheRef = React.useRef<RosterCache | null>(null);
  const loadRosters = React.useCallback(
    async (ids: string[]): Promise<RosterCache> => {
      const known = cacheRef.current?.key === rosterKey ? cacheRef.current : null;
      const missing = ids.filter((id) => !known?.byEmployee.has(id));
      if (known && missing.length === 0) return known;
      const byEmployee = new Map(known?.byEmployee);
      let shiftList = known?.shifts ?? [];
      for (let i = 0; i < missing.length; i += QUERY_CHUNK) {
        const data = await shiftService.getShiftRoster({ companyId, fromDate, toDate, employeeIds: missing.slice(i, i + QUERY_CHUNK) });
        shiftList = data.shifts;
        for (const emp of data.employees) {
          byEmployee.set(emp.employeeId, { emp, byDate: new Map(emp.days.map((d) => [isoDay(d.date), d])) });
        }
      }
      return { key: rosterKey, shifts: shiftList, byEmployee };
    },
    [rosterKey, companyId, fromDate, toDate],
  );
  const storeCache = (next: RosterCache) => {
    cacheRef.current = next;
    setCache(next);
  };

  React.useEffect(() => {
    if (!companyId || employees.length === 0) return;
    let alive = true;
    setLoadingRoster(true);
    loadRosters(employees.map((e) => e.entityId as string))
      .then((next) => alive && storeCache(next))
      .catch((err) => alive && toast.error(getHttpErrorMessage(err, "Couldn't load the roster")))
      .finally(() => alive && setLoadingRoster(false));
    return () => {
      alive = false;
    };
  }, [companyId, employees, loadRosters]);

  const roster = cache?.key === rosterKey ? cache : null;
  const shifts = React.useMemo(() => roster?.shifts ?? [], [roster]);
  const chipOf = React.useMemo(() => {
    const m = new Map<string, string>();
    shifts.forEach((s, i) => m.set(s.id, CHIP[i % CHIP.length]));
    return m;
  }, [shifts]);
  const shiftById = React.useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);
  const defaultShift = shifts.find((s) => s.isDefault);

  const rosterByEmployee = React.useMemo(() => roster?.byEmployee ?? new Map<string, RosterEntry>(), [roster]);

  /** The shift a day falls back to without a temporary shift. */
  const fallbackOf = (day: RosterDay | undefined) => {
    if (day && day.source !== "Temporary") return { id: day.shiftId, name: day.shiftName, source: day.source };
    if (day) return { id: day.baseShiftId ?? null, name: day.baseShiftName ?? null, source: day.baseSource ?? null };
    return { id: defaultShift?.id ?? null, name: defaultShift?.name ?? null, source: "Default" as const };
  };

  /** Normalises an edit: drop it when it would leave the day as it is now. */
  const setDay = (
    next: Record<string, string>,
    employeeId: string,
    date: string,
    value: string,
    source: Map<string, RosterEntry> = rosterByEmployee,
  ) => {
    const day = source.get(employeeId)?.byDate.get(date);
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

  const applyFilters = (next: RosterFilters) =>
    go(() => {
      setApplied(next);
      setSelected(new Set());
      setPage(1);
    });

  /** Ticks every matching employee, on every page, and shows the whole list. */
  const selectEveryone = async () => {
    if (!company?.id) return;
    setSelectingAll(true);
    try {
      const list = showAll
        ? loaded
        : (await employeeService.getEmployeesPage({ ...toQuery(applied), companyId: company.id, getAll: true })).items;
      setSelected(new Set(list.flatMap((e) => (e.entityId ? [e.entityId] : []))));
      if (!showAll) {
        setRows("all");
        setPage(1);
      }
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't select all employees"));
    } finally {
      setSelectingAll(false);
    }
  };

  const applyBulk = async () => {
    if (selected.size === 0) return toast.error("Tick the employees to change first");
    if (bulkShift === "-") return toast.error("Choose a shift");
    if (!bulkRange?.from) return toast.error("Choose the dates to change");
    const from = format(bulkRange.from, "yyyy-MM-dd");
    const to = format(bulkRange.to ?? bulkRange.from, "yyyy-MM-dd");
    const range = days.filter((d) => d >= from && d <= to);
    if (range.length === 0) return toast.error("The dates must be inside the roster shown");
    if (selected.size * range.length > MAX_CHANGES) {
      return toast.error(`That is ${(selected.size * range.length).toLocaleString()} day changes; the most at once is ${MAX_CHANGES.toLocaleString()}. Choose fewer days or employees.`);
    }
    setApplying(true);
    try {
      // Employees on other pages: their current days are needed to tell real changes from days that stay as they are.
      const full = await loadRosters([...selected]);
      storeCache(full);
      setEdits((prev) => {
        const next = { ...prev };
        for (const emp of selected) for (const d of range) setDay(next, emp, d, bulkShift, full.byEmployee);
        return next;
      });
      toast.success(`Set ${selected.size} employee(s) × ${range.length} day(s). Review, then save.`);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't load the roster of the ticked employees"));
    } finally {
      setApplying(false);
    }
  };

  const permanentShift = shiftById.get(bulkShift);

  const askPermanent = () => {
    if (selected.size === 0) return toast.error("Tick the employees to change first");
    if (!permanentShift) return toast.error("Choose a shift");
    if (!permanentFrom) return toast.error("Choose the start date");
    setConfirmPermanent(true);
  };

  const submitPermanent = async () => {
    if (!companyId || !permanentShift || !permanentFrom || selected.size === 0) return;
    setSubmittingPermanent(true);
    try {
      const r = await shiftService.assignPermanentShift({
        companyId,
        employeeIds: [...selected],
        shiftId: permanentShift.id,
        effectiveFrom: format(permanentFrom, "yyyy-MM-dd"),
        removeTemporaryShifts: removeTemporary,
      });
      const notes = [
        r.unchanged > 0 ? `${r.unchanged} already had it` : null,
        r.temporaryDays > 0
          ? removeTemporary
            ? `${r.temporaryDays} temporary shift day(s) removed`
            : `${r.temporaryDays} temporary shift day(s) kept, which still come first on those days`
          : null,
      ].filter(Boolean);
      toast.success(`${permanentShift.name} is now permanent for ${r.assigned} employee(s) from ${format(permanentFrom, "dd MMM yyyy")}.`, {
        description: notes.length ? `${notes.join("; ")}.` : undefined,
      });
      setConfirmPermanent(false);
      setSelected(new Set());
      setReloadKey((k) => k + 1);
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Couldn't save the permanent shift"));
    } finally {
      setSubmittingPermanent(false);
    }
  };

  const save = async () => {
    if (!companyId || changeCount === 0) return;
    const changes: ShiftRosterChange[] = Object.entries(edits).map(([key, value]) => {
      const [employeeId, date] = key.split("|");
      return { employeeId, date, shiftId: value === REGULAR ? null : value };
    });
    setSaving(true);
    const total = { created: 0, updated: 0, removed: 0 };
    let saved = 0;
    try {
      for (let i = 0; i < changes.length; i += SAVE_CHUNK) {
        const part = changes.slice(i, i + SAVE_CHUNK);
        const r = await shiftService.saveShiftRoster({ companyId, changes: part, reason: reason.trim() || null });
        total.created += r?.created ?? 0;
        total.updated += r?.updated ?? 0;
        total.removed += r?.removed ?? 0;
        saved += part.length;
      }
      toast.success(`Roster saved: ${total.created} added, ${total.updated} changed, ${total.removed} back to regular shift.`);
      setEdits({});
      setReason("");
    } catch (err) {
      const message = getHttpErrorMessage(err, "Couldn't save the roster");
      toast.error(saved > 0 ? `${saved} of ${changes.length} changes were saved, then: ${message}` : message);
      // Keep only what was not saved, so saving again finishes the job.
      if (saved > 0) setEdits(Object.fromEntries(Object.entries(edits).slice(saved)));
    } finally {
      if (saved > 0) setReloadKey((k) => k + 1);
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

  /** The header tick box covers the page, or the whole list when "All" is chosen. */
  const tickScope = showAll ? loaded : employees;
  const allTicked = tickScope.length > 0 && tickScope.every((e) => selected.has(e.entityId as string));
  const tempCount = employees.reduce(
    (n, e) => n + (rosterByEmployee.get(e.entityId as string)?.emp.days.filter((d) => d.source === "Temporary").length ?? 0),
    0,
  );

  return (
    <KitPage>
      <KitHeader
        icon={IconCalendarWeek}
        title="Shift Roster"
        description="See every employee's shift day by day. Change chosen days (temporary shifts), or give employees a permanent shift with no end date. Attendance uses a temporary shift before the permanent one."
      />

      <HrFilterCard
        recordCount={totalEmployees}
        isLoading={loadingEmployees}
        onApply={() => applyFilters(draft)}
        onReset={() => {
          setDraft(NO_FILTERS);
          applyFilters(NO_FILTERS);
        }}
      >
        <HrFilterField label="Company">
          <ScopedCompanySelect
            value={companyId}
            onChange={(id) =>
              go(() => {
                setCompanyId(id);
                setDraft(NO_FILTERS);
                setApplied(NO_FILTERS);
                setSelected(new Set());
                setPage(1);
              })
            }
            className="h-9"
          />
        </HrFilterField>
        <HrFilterField label="Department" htmlFor="roster-dept">
          <NativeSelect id="roster-dept" value={String(draft.departmentId)} onChange={(e) => patch({ departmentId: toId(e.target.value), sectionId: "All", lineId: "All", designationId: "All" })} className="h-9">
            <option value="All">All Departments</option>
            {departments.map((x) => (
              <option key={x.id} value={x.id}>{x.nameEn}</option>
            ))}
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Section" htmlFor="roster-section">
          <NativeSelect id="roster-section" value={String(draft.sectionId)} onChange={(e) => patch({ sectionId: toId(e.target.value), lineId: "All", designationId: "All" })} className="h-9" disabled={draft.departmentId === "All"}>
            <option value="All">All Sections</option>
            {sections.map((x) => (
              <option key={x.id} value={x.id}>{x.nameEn}</option>
            ))}
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Line" htmlFor="roster-line">
          <NativeSelect id="roster-line" value={String(draft.lineId)} onChange={(e) => patch({ lineId: toId(e.target.value) })} className="h-9" disabled={draft.sectionId === "All"}>
            <option value="All">All Lines</option>
            {lines.map((x) => (
              <option key={x.id} value={x.id}>{x.nameEn}</option>
            ))}
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Designation" htmlFor="roster-designation">
          <NativeSelect id="roster-designation" value={String(draft.designationId)} onChange={(e) => patch({ designationId: toId(e.target.value) })} className="h-9" disabled={draft.sectionId === "All"}>
            <option value="All">All Designations</option>
            {designations.map((x) => (
              <option key={x.id} value={x.id}>{x.nameEn}</option>
            ))}
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Group" htmlFor="roster-group">
          <NativeSelect id="roster-group" value={String(draft.groupId)} onChange={(e) => patch({ groupId: toId(e.target.value) })} className="h-9">
            <option value="All">All Groups</option>
            {groups.map((x) => (
              <option key={x.id} value={x.id}>{x.nameEn}</option>
            ))}
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Shift" htmlFor="roster-shift">
          <NativeSelect id="roster-shift" value={String(draft.shiftId)} onChange={(e) => patch({ shiftId: e.target.value === "None" ? "None" : toId(e.target.value) })} className="h-9">
            <option value="All">All Shifts</option>
            <option value="None">No regular shift</option>
            {companyShifts.map((s) => (
              <option key={s.id} value={s.id}>{s.nameEn} ({s.inTime.slice(0, 5)}–{s.outTime.slice(0, 5)})</option>
            ))}
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Status" htmlFor="roster-status">
          <NativeSelect id="roster-status" value={String(draft.status)} onChange={(e) => patch({ status: e.target.value })} className="h-9">
            <option value="All">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="On Leave">On Leave</option>
            <option value="Probation">Probation</option>
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Floor" htmlFor="roster-floor">
          <NativeSelect id="roster-floor" value="All" disabled title="Employees have no floor recorded, so there is nothing to filter by" className="h-9">
            <option value="All">All Floors</option>
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Gender" htmlFor="roster-gender">
          <NativeSelect id="roster-gender" value={String(draft.gender)} onChange={(e) => patch({ gender: e.target.value })} className="h-9">
            <option value="All">All Genders</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Others">Others</option>
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Religion" htmlFor="roster-religion">
          <NativeSelect id="roster-religion" value={String(draft.religion)} onChange={(e) => patch({ religion: e.target.value })} className="h-9">
            <option value="All">All Religions</option>
            <option value="Islam">Islam</option>
            <option value="Hinduism">Hinduism</option>
            <option value="Christianity">Christianity</option>
            <option value="Buddhism">Buddhism</option>
          </NativeSelect>
        </HrFilterField>
        <HrFilterField label="Search by Employee ID" htmlFor="roster-ids">
          <EmployeeIdMultiSelect
            id="roster-ids"
            value={draft.employeeIds}
            onChange={(employeeIds) => patch({ employeeIds })}
            companyId={company?.id}
            status={draft.status}
            onEnter={() => applyFilters(draft)}
          />
        </HrFilterField>
        <HrFilterField label="Joining Date Range" className="lg:col-span-2">
          <DateRangePicker date={draft.joined} setDate={(joined) => patch({ joined })} />
        </HrFilterField>
      </HrFilterCard>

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
            <DatePicker
              date={parseISO(fromDate)}
              setDate={(d) => d && go(() => setFromDate(format(d, "yyyy-MM-dd")))}
              className="h-8 w-40"
              showShortcuts={false}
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
            <div className="flex basis-full">
              <div className="flex rounded-md border p-0.5" role="group" aria-label="How long the change lasts">
                {([["dates", "Selected dates"], ["permanent", "Permanent (no end date)"]] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={bulkMode === mode}
                    onClick={() => {
                      setBulkMode(mode);
                      if (mode === "permanent" && bulkShift === REGULAR) setBulkShift("-");
                    }}
                    className={cn("rounded px-3 py-1 text-xs", bulkMode === mode ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Change ticked employees ({selected.size}) to</Label>
              <NativeSelect value={bulkShift} onChange={(e) => setBulkShift(e.target.value)} className="h-9 w-56">
                <option value="-">Choose shift…</option>
                {bulkMode === "dates" && <option value={REGULAR}>Regular shift (remove temporary)</option>}
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.startTime}–{s.endTime})</option>
                ))}
              </NativeSelect>
            </div>
            {bulkMode === "permanent" ? (
              <>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Start date (no end date)</Label>
                  <DatePicker date={permanentFrom} setDate={setPermanentFrom} className="h-9 w-44" />
                </div>
                <label className="flex h-9 items-center gap-2 text-xs">
                  <Checkbox checked={removeTemporary} onCheckedChange={(v) => setRemoveTemporary(v === true)} />
                  Remove temporary shifts from that date
                </label>
                <Button size="sm" className="h-9" onClick={askPermanent} disabled={submittingPermanent || selectingAll}>
                  <IconInfinity className="size-4" /> Submit permanent shift
                </Button>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Dates to change</Label>
                  <DateRangePicker
                    date={bulkRange}
                    setDate={setBulkRange}
                    numberOfMonths={1}
                    disabled={[{ before: parseISO(fromDate) }, { after: parseISO(toDate) }]}
                    className="w-64"
                  />
                </div>
                <Button size="sm" variant="secondary" className="h-9" onClick={applyBulk} disabled={applying || selectingAll}>
                  {applying ? <IconLoader2 className="size-4 animate-spin" /> : <IconWand className="size-4" />} Apply to roster
                </Button>
              </>
            )}
            <Button size="sm" variant="outline" className="h-9" onClick={selectEveryone} disabled={loading || selectingAll || totalEmployees === 0}>
              {selectingAll ? <IconLoader2 className="size-4 animate-spin" /> : <IconUsers className="size-4" />} Select all {totalEmployees}
            </Button>
            {selected.size > 0 && (
              <Button size="sm" variant="ghost" className="h-9" onClick={() => setSelected(new Set())}>Clear selection</Button>
            )}
            <p className="basis-full text-xs text-muted-foreground">
              {bulkMode === "permanent"
                ? "Ticks stay when you change page. The shift becomes the employees' regular shift from the start date until you change it. Days before the start date keep their old shift."
                : "Ticks stay when you change page. Apply fills the grid; nothing is saved until you press Save roster. You can also change any single day in the grid."}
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
                            for (const e of tickScope) {
                              if (v) next.add(e.entityId as string);
                              else next.delete(e.entityId as string);
                            }
                            return next;
                          })
                        }
                        aria-label={showAll ? "Tick all employees in the list" : "Tick all employees on this page"}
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
                              {entry?.emp.regularFrom && isoDay(entry.emp.regularFrom) > format(new Date(), "yyyy-MM-dd") && ` from ${format(parseISO(isoDay(entry.emp.regularFrom)), "dd MMM yyyy")}`}
                            </div>
                          </div>
                        </div>
                      </td>
                      {days.map((d) => {
                        const day = entry?.byDate.get(d);
                        const key = dayKey(id, d);
                        const edited = key in edits;
                        const value = edited ? edits[key] : day?.source === "Temporary" ? (day.shiftId ?? REGULAR) : REGULAR;
                        const fallback = fallbackOf(day);
                        const shownId = value === REGULAR ? fallback.id : value;
                        const isTemp = value !== REGULAR;
                        const shown: RosterShift | undefined = shownId ? shiftById.get(shownId) : undefined;
                        const title = [
                          `${format(parseISO(d), "EEE dd MMM")}: ${shown?.name ?? fallback.name ?? "no shift"}`,
                          isTemp ? "Temporary shift" : !shownId ? "No regular shift assigned" : fallback.source === "Default" ? "Company default shift" : "Regular shift",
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
            <span>
              {totalEmployees === 0 ? "No employees" : `${(page - 1) * perPage + 1}–${Math.min(page * perPage, totalEmployees)} of ${totalEmployees} employees`}
              {selected.size > 0 && ` · ${selected.size} ticked`}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <span>Employees</span>
              <NativeSelect
                value={String(rows)}
                onChange={(e) => {
                  setRows(e.target.value === "all" ? "all" : (Number(e.target.value) as RowsMode));
                  setPage(1);
                }}
                className="h-8 w-40"
                aria-label="Employees per page"
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>{n} per page</option>
                ))}
                <option value="all">All (50 per page)</option>
              </NativeSelect>
            </div>
            <Button variant="outline" size="icon" className="size-8" aria-label="First page" disabled={loading || page <= 1} onClick={() => setPage(1)}><IconChevronsLeft className="size-4" /></Button>
            <Button variant="outline" size="icon" className="size-8" aria-label="Previous page" disabled={loading || page <= 1} onClick={() => setPage((p) => p - 1)}><IconChevronLeft className="size-4" /></Button>
            <span>Page {page} of {totalPages}</span>
            <Button variant="outline" size="icon" className="size-8" aria-label="Next page" disabled={loading || page >= totalPages} onClick={() => setPage((p) => p + 1)}><IconChevronRight className="size-4" /></Button>
            <Button variant="outline" size="icon" className="size-8" aria-label="Last page" disabled={loading || page >= totalPages} onClick={() => setPage(totalPages)}><IconChevronsRight className="size-4" /></Button>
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

      <AlertDialog open={confirmPermanent} onOpenChange={(open) => !submittingPermanent && setConfirmPermanent(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Set a permanent shift for {selected.size} employee(s)?</AlertDialogTitle>
            <AlertDialogDescription>
              {permanentShift?.name} ({permanentShift?.startTime}–{permanentShift?.endTime}) becomes their regular shift from{" "}
              {permanentFrom ? format(permanentFrom, "dd MMM yyyy") : ""}, with no end date.{" "}
              {removeTemporary
                ? "Their temporary shifts from that date on are deleted."
                : "Temporary shifts already set for later days stay and come first on those days."}
              {permanentFrom && format(permanentFrom, "yyyy-MM-dd") < format(new Date(), "yyyy-MM-dd") &&
                " The start date is in the past: run the Daily Process again for those days to update attendance."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submittingPermanent}>Cancel</AlertDialogCancel>
            <Button onClick={submitPermanent} disabled={submittingPermanent}>
              {submittingPermanent && <IconLoader2 className="size-4 animate-spin" />} Submit
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </KitPage>
  );
}
