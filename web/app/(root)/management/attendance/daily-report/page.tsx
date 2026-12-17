"use client";

import * as React from "react";
import {
  IconFingerprint,
  IconRefresh,
  IconUserCheck,
  IconUserX,
  IconClock,
  IconUsers,
  IconLoader2,
} from "@tabler/icons-react";
import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  attendanceApi,
  type AttendanceQuery,
  type AttendanceRecord,
  toAttendanceExportParams,
} from "@/lib/services/attendance-api";
import { HrReportExportButtons } from "@/components/reports/hr-report-export-buttons";
import {
  DailyActivityFilters,
  type DailyActivityFilterState,
} from "@/components/attendance/daily-activity-filters";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { formatAttendanceDate, formatPunchTime } from "@/lib/format-attendance-time";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination/types";

type AttendanceRow = AttendanceRecord & {
  sequence: number;
};

function filtersToAttendanceQuery(filters: DailyActivityFilterState): AttendanceQuery {
  return {
    companyId: filters.companyEntityId,
    fromDate: filters.date,
    toDate: filters.date,
    date: filters.date,
    departmentId: filters.departmentEntityId || undefined,
    sectionId: filters.sectionEntityId || undefined,
    groupId: filters.groupEntityId || undefined,
    lineName: filters.lineName || undefined,
    attendanceStatus:
      filters.attendanceStatus !== "all" ? filters.attendanceStatus : undefined,
  };
}

interface ReportSummary {
  totalHeadcount: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  leaveCount: number;
  attendanceRate: number;
}

function isGuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function buildSummary(rows: AttendanceRecord[]): ReportSummary {
  const employeeIDs = new Set(rows.map((r) => r.employeeId).filter(Boolean));
  const totalHeadcount = employeeIDs.size || rows.length;

  let presentCount = 0;
  let absentCount = 0;
  let lateCount = 0;
  let leaveCount = 0;

  for (const row of rows) {
    const status = row.status.toLowerCase();
    if (status.includes("absent")) absentCount += 1;
    else if (status.includes("leave")) leaveCount += 1;
    else if (
      status.includes("present") ||
      status.includes("late") ||
      status.includes("early")
    ) {
      presentCount += 1;
    }
    if (status.includes("late")) lateCount += 1;
  }

  const attendanceRate =
    totalHeadcount > 0 ? Math.round((presentCount / totalHeadcount) * 100) : 0;

  return {
    totalHeadcount,
    presentCount,
    absentCount,
    lateCount,
    leaveCount,
    attendanceRate,
  };
}

/** Status badge tones: light tint + dark text in light mode, translucent tint + light text in dark mode. */
const STATUS_TONES = {
  present: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/25",
  late: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/25",
  early: "bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/25",
  absent: "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/25",
  leave: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/25",
  holiday: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-400/25",
  off: "bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/15 dark:text-slate-300 dark:ring-slate-400/25",
} as const;

function statusClass(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized.includes("holiday")) return STATUS_TONES.holiday;
  if (normalized.includes("weekly") || normalized.includes("weekend") || normalized === "off") return STATUS_TONES.off;
  if (normalized.includes("late")) return STATUS_TONES.late;
  if (normalized.includes("early")) return STATUS_TONES.early;
  if (normalized.includes("absent")) return STATUS_TONES.absent;
  if (normalized.includes("leave")) return STATUS_TONES.leave;
  if (normalized.includes("present")) return STATUS_TONES.present;
  return "bg-muted text-muted-foreground ring-border";
}

export default function DailyAttendanceReportPage() {
  const [activeFilters, setActiveFilters] = React.useState<DailyActivityFilterState | null>(
    null,
  );
  const [hasSearched, setHasSearched] = React.useState(false);
  const [records, setRecords] = React.useState<AttendanceRow[]>([]);
  const [summary, setSummary] = React.useState<ReportSummary | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isProcessing, setIsProcessing] = React.useState(false);

  const fetchData = React.useCallback(async (filters: DailyActivityFilterState) => {
    if (!filters.companyEntityId) {
      toast.error("Select a company");
      return;
    }
    if (!isGuid(filters.companyEntityId)) {
      toast.error("Company id must be a valid GUID");
      return;
    }

    setIsLoading(true);
    try {
      const rows = await attendanceApi.getDailyReport(filtersToAttendanceQuery(filters));

      const mapped: AttendanceRow[] = rows.map((row, index) => ({
        ...row,
        sequence: index + 1,
      }));

      setRecords(mapped);
      setSummary(buildSummary(rows));
      setActiveFilters(filters);
      setHasSearched(true);
    } catch (error) {
      console.error(error);
      toast.error(
        error instanceof Error ? error.message : "Failed to fetch attendance data",
      );
      setRecords([]);
      setSummary(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleApply = (filters: DailyActivityFilterState) => {
    void fetchData(filters);
  };

  const handleReset = () => {
    setHasSearched(false);
    setActiveFilters(null);
    setRecords([]);
    setSummary(null);
  };

  const runProcess = async () => {
    const filters = activeFilters;
    if (!filters?.companyEntityId || !isGuid(filters.companyEntityId)) {
      toast.error("Apply filters with a company first, or select a company in filters");
      return;
    }
    setIsProcessing(true);
    try {
      const result = await attendanceApi.processRange({
        companyId: filters.companyEntityId,
        startDate: filters.date,
        endDate: filters.date,
      });
      if (result.errors.length > 0) {
        toast.warning(
          `Processed ${result.daysProcessed} day(s), ${result.recordsProcessed} record(s). ${result.errors.length} day(s) failed — see console.`,
        );
        console.warn("Attendance process range errors:", result.errors);
      } else {
        toast.success(
          `Processed ${result.recordsProcessed} employee-day(s) (${result.presentCount} present, ${result.absentCount} absent)`,
        );
      }
      if (hasSearched) {
        await fetchData(filters);
      }
    } catch (error: unknown) {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "Processing failed");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRefresh = () => {
    if (!hasSearched || !activeFilters) return;
    void fetchData(activeFilters);
  };

  const selectedDateLabel = activeFilters?.date
    ? format(new Date(`${activeFilters.date}T00:00:00`), "dd MMM yyyy")
    : format(new Date(), "dd MMM yyyy");

  const columns: ColumnDef<AttendanceRow>[] = [
    {
      accessorKey: "sequence",
      header: () => <div className="text-center">SL</div>,
      cell: ({ row }) => (
        <span className="block text-center text-xs font-medium text-muted-foreground tabular-nums">
          {row.original.sequence.toString().padStart(2, "0")}
        </span>
      ),
    },
    {
      accessorKey: "employeeId",
      header: "Employee ID",
      cell: ({ row }) => (
        <span className="font-bold text-xs tabular-nums text-foreground max-w-[140px] truncate block">
          {row.original.employeeId || "—"}
        </span>
      ),
    },
    {
      accessorKey: "employeeName",
      header: "Name",
      cell: ({ row }) => (
        <span className="text-xs font-medium">{row.original.employeeName || "—"}</span>
      ),
    },
    {
      accessorKey: "department",
      header: "Department",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="text-xs font-semibold">{row.original.department || "—"}</span>
          <span className="text-[10px] text-muted-foreground uppercase">
            {row.original.section || ""}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => (
        <span className="text-xs font-medium">{formatAttendanceDate(row.original.date)}</span>
      ),
    },
    {
      accessorKey: "shift",
      header: "Shift",
      cell: ({ row }) => (
        <Badge variant="outline" className="font-bold text-[10px] uppercase py-0">
          {row.original.shift || "—"}
        </Badge>
      ),
    },
    {
      accessorKey: "inTime",
      header: "Check-In",
      cell: ({ row }) => (
        <span
          className={cn(
            "text-xs font-bold tabular-nums",
            !row.original.inTime && "text-rose-600 dark:text-rose-400",
          )}
        >
          {row.original.inTime
            ? formatPunchTime(row.original.inTime, row.original.date)
            : "—"}
        </span>
      ),
    },
    {
      accessorKey: "outTime",
      header: "Check-Out",
      cell: ({ row }) => (
        <span className="text-xs font-bold tabular-nums">
          {row.original.outTime
            ? formatPunchTime(row.original.outTime, row.original.date)
            : "—"}
        </span>
      ),
    },
    {
      accessorKey: "otHours",
      header: "OT (h)",
      cell: ({ row }) => (
        <span
          className={cn(
            "text-xs font-bold tabular-nums",
            row.original.otHours > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground",
          )}
        >
          {row.original.otHours}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge
          variant="outline"
          className={cn(
            "h-6 rounded-full border-none px-2.5 text-[10px] font-semibold uppercase ring-1 ring-inset",
            statusClass(row.original.status),
          )}
        >
          {row.original.status}
        </Badge>
      ),
    },
  ];

  const tableData = hasSearched ? records : [];
  const displaySummary = hasSearched ? summary : null;

  return (
    <div className="flex flex-col gap-6 py-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
            <IconFingerprint className="size-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Daily Activity</h1>
            <p className="text-muted-foreground text-sm">
              Platform attendance for {selectedDateLabel}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="default"
            className="gap-2 h-9"
            onClick={runProcess}
            disabled={isProcessing || isLoading || !activeFilters?.companyEntityId}
          >
            {isProcessing ? (
              <IconLoader2 className="size-4 animate-spin" />
            ) : (
              <IconRefresh className="size-4" />
            )}
            Run Process
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-2 h-9"
            onClick={handleRefresh}
            disabled={isLoading || isProcessing || !hasSearched}
          >
            {isLoading ? (
              <IconLoader2 className="size-4 animate-spin" />
            ) : (
              <IconRefresh className="size-4" />
            )}
            Refresh
          </Button>
          {hasSearched && activeFilters?.companyEntityId && (
            <HrReportExportButtons
              exportUrl="/api/v1/attendance/reports/daily-report"
              params={toAttendanceExportParams(filtersToAttendanceQuery(activeFilters))}
              filePrefix={`daily-report-${activeFilters.date ?? "export"}`}
              disabled={isLoading || isProcessing}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 px-6">
        <StatCard
          title="Headcount"
          value={displaySummary?.totalHeadcount ?? 0}
          subtitle={hasSearched ? "Employees in result" : "Apply filters to load"}
          icon={IconUsers}
          tone="primary"
        />
        <StatCard
          title="Present"
          value={displaySummary?.presentCount ?? 0}
          subtitle={
            hasSearched
              ? `${displaySummary?.attendanceRate ?? 0}% participation`
              : "—"
          }
          icon={IconUserCheck}
          tone="emerald"
        />
        <StatCard
          title="Away"
          value={displaySummary?.absentCount ?? 0}
          subtitle={
            hasSearched ? `${displaySummary?.leaveCount ?? 0} on leave` : "—"
          }
          icon={IconUserX}
          tone="rose"
        />
        <StatCard
          title="Delayed"
          value={displaySummary?.lateCount ?? 0}
          subtitle={hasSearched ? "Late status" : "—"}
          icon={IconClock}
          tone="amber"
        />
      </div>

      <div className="px-6">
        <DailyActivityFilters
          recordCount={hasSearched ? records.length : 0}
          isLoading={isLoading}
          onApply={handleApply}
          onReset={handleReset}
        />
      </div>

      <div className="px-6">
        <Card className="overflow-hidden shadow-none">
          <CardHeader className="pb-4 border-b">
            <CardTitle className="text-base font-bold">Detailed Logs</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {!hasSearched && !isLoading ? (
              <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                <IconFilterPlaceholder />
                <p className="mt-4 text-sm font-medium">No data loaded yet</p>
                <p className="text-xs mt-1 max-w-sm">
                  Select company, date, and other filters, then click Apply Filters to load
                  attendance records.
                </p>
              </div>
            ) : (
              <DataTable
                data={tableData}
                columns={columns}
                showActions={false}
                showTabs={false}
                searchKey="employeeId"
                isLoading={isLoading}
                pageSize={DEFAULT_PAGE_SIZE}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function IconFilterPlaceholder() {
  return (
    <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center">
      <IconFingerprint className="size-6 text-muted-foreground/50" />
    </div>
  );
}

const STAT_TONES = {
  primary: { value: "text-foreground", chip: "bg-primary/10 text-primary", dot: "bg-primary" },
  emerald: { value: "text-emerald-600 dark:text-emerald-400", chip: "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400", dot: "bg-emerald-500" },
  rose: { value: "text-rose-600 dark:text-rose-400", chip: "bg-rose-500/10 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400", dot: "bg-rose-500" },
  amber: { value: "text-amber-600 dark:text-amber-400", chip: "bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400", dot: "bg-amber-500" },
} as const;

function StatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  tone = "primary",
}: {
  title: string;
  value: number;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: keyof typeof STAT_TONES;
}) {
  const t = STAT_TONES[tone];
  return (
    <Card className="shadow-none transition-colors hover:bg-muted/30">
      <CardContent className="flex items-start justify-between p-5">
        <div>
          <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">{title}</p>
          <h3 className={cn("mt-2 text-3xl font-bold tracking-tight tabular-nums", t.value)}>{value}</h3>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={cn("size-1.5 rounded-full", t.dot)} />
            {subtitle}
          </p>
        </div>
        <div className={cn("rounded-xl p-2.5", t.chip)}>
          <Icon className="size-5" />
        </div>
      </CardContent>
    </Card>
  );
}
