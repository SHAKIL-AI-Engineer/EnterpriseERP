"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  IconAlertTriangle,
  IconCalendarStats,
  IconClock,
  IconDownload,
  IconFileSearch,
  IconInfoCircle,
  IconRefresh,
  IconShieldLock,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { NativeSelect } from "@/components/ui/native-select";
import { DataTable } from "@/components/data-table";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ComplianceShell } from "@/components/compliance/compliance-shell";
import { ConfidenceNote, SeverityBadge } from "@/components/compliance/badges";
import { FindingsTable } from "@/components/compliance/findings-table";
import { getHttpErrorMessage } from "@/lib/api-response";
import { useAuth } from "@/components/providers/auth-provider";
import {
  complianceService,
  type AttendanceSummaryRow,
  type AuditorReport,
  type AuditorScope,
  type ComplianceFinding,
  type CorrectionRow,
  type EmployeeRef,
  type JobCard,
  type LeaveRow,
  type OvertimeWeekRow,
  type PayrollRow,
  type ReportHeader,
  type TableReport,
} from "@/lib/services/compliance";

type TabKey = AuditorReport;

const tabs: { key: TabKey; label: string }[] = [
  { key: "attendance-summary", label: "Attendance" },
  { key: "overtime", label: "Overtime" },
  { key: "payroll", label: "Payroll" },
  { key: "leave", label: "Leave" },
  { key: "findings", label: "Warnings" },
  { key: "job-card", label: "Job card" },
  { key: "corrections", label: "Corrections" },
];

function iso(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function monthStart(): string {
  const now = new Date();
  return iso(new Date(now.getFullYear(), now.getMonth(), 1));
}

function money(value: number): string {
  return `৳${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function hours(value: number | null | undefined): string {
  return value == null ? "—" : value.toFixed(2);
}

function employeeName(employee: EmployeeRef | null | undefined): string {
  if (!employee) return "—";
  return `${employee.employeeCode} · ${employee.name}`;
}

function HeaderBlock({ header }: { header: ReportHeader }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-4 text-xs">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="font-semibold text-foreground">{header.title}</div>
          <div className="text-muted-foreground">{header.companyName}</div>
        </div>
        <div>
          <div className="font-semibold text-foreground">Factory / work location</div>
          <div className="text-muted-foreground">
            {header.workLocations.length ? header.workLocations.join(", ") : "All"}
          </div>
        </div>
        <div>
          <div className="font-semibold text-foreground">Data period</div>
          <div className="text-muted-foreground">
            {header.periodFrom} → {header.periodTo}
          </div>
        </div>
        <div>
          <div className="font-semibold text-foreground">Generated</div>
          <div className="text-muted-foreground">
            {new Date(header.generatedAt).toLocaleString()} · {header.generatedBy}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1">
        {header.ruleVersions.length === 0 ? (
          <Badge variant="outline">No published rules in force</Badge>
        ) : (
          header.ruleVersions.map((version) => (
            <Badge key={`${version.ruleSetCode}-${version.versionId}`} variant="outline">
              {version.ruleSetCode} v{version.versionNo} · {version.category}
            </Badge>
          ))
        )}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{header.dataStatement}</p>
    </div>
  );
}

function ReportTable({
  report,
  columns,
  pageSize = 25,
}: {
  report: TableReport<any> | null;
  columns: ColumnDef<any>[];
  pageSize?: number;
}) {
  const rows = React.useMemo(
    () =>
      report
        ? report.rows.map((row, index) => ({
            ...(row as Record<string, unknown>),
            id: (row as { id?: string | number })?.id ?? index,
          }))
        : [],
    [report],
  );
  if (!report) return null;
  return (
    <div className="flex flex-col gap-3">
      <HeaderBlock header={report.header} />
      <DataTable
        data={rows}
        columns={columns}
        showTabs={false}
        showActions={false}
        showColumnCustomizer={false}
        pageSize={pageSize}
      />
      {report.coverage.length > 0 ? (
        <details className="rounded-md border p-3 text-xs">
          <summary className="cursor-pointer font-semibold">Rule coverage</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground">
            {report.coverage.map((coverage, index) => (
              <li key={`${coverage.ruleSetCode}-${coverage.ruleCode}-${index}`}>
                {coverage.ruleSetCode} · {coverage.ruleCode}: {coverage.evaluated} evaluated,{" "}
                {coverage.skipped} skipped
                {coverage.skippedReason ? ` (${coverage.skippedReason})` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

export default function AuditorPage() {
  const { user } = useAuth();
  const [scopes, setScopes] = React.useState<AuditorScope[]>([]);
  const [locations, setLocations] = React.useState<string[]>([]);
  const [employees, setEmployees] = React.useState<EmployeeRef[]>([]);
  const [employeesLoading, setEmployeesLoading] = React.useState(false);
  const [selectedEmployee, setSelectedEmployee] = React.useState("");
  const [tab, setTab] = React.useState<TabKey>("attendance-summary");
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(iso(new Date()));
  const [location, setLocation] = React.useState("");
  const [standard, setStandard] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [report, setReport] = React.useState<TableReport<unknown> | null>(null);
  const [jobCard, setJobCard] = React.useState<JobCard | null>(null);

  const isBuyerAuditor = user?.roles?.includes("Buyer Auditor") ?? false;
  const standards = React.useMemo(
    () => Array.from(new Set(scopes.flatMap((scope) => scope.ruleSetCodes))).sort(),
    [scopes],
  );

  const load = React.useCallback(
    async (target: TabKey = tab) => {
      setLoading(true);
      setError("");
      try {
        if (target === "job-card") {
          if (!selectedEmployee) {
            setJobCard(null);
            setLoading(false);
            return;
          }
          setJobCard(
            await complianceService.jobCard({
              employeeId: selectedEmployee,
              from,
              to,
              workLocation: location || undefined,
              standard: standard || undefined,
            }),
          );
          setReport(null);
          return;
        }
        const params = {
          from,
          to,
          workLocation: location || undefined,
          standard: standard || undefined,
        };
        let next: TableReport<unknown>;
        switch (target) {
          case "attendance-summary":
            next = await complianceService.attendanceSummary(params);
            break;
          case "overtime":
            next = await complianceService.overtime(params);
            break;
          case "payroll":
            next = await complianceService.payroll({
              year: Number(from.slice(0, 4)),
              month: Number(from.slice(5, 7)),
              workLocation: location || undefined,
              standard: standard || undefined,
            });
            break;
          case "leave":
            next = await complianceService.leave(params);
            break;
          case "findings":
            next = await complianceService.findings(params);
            break;
          case "corrections":
            next = await complianceService.corrections(params);
            break;
          default:
            return;
        }
        setReport(next);
        setJobCard(null);
      } catch (err) {
        setReport(null);
        setJobCard(null);
        setError(getHttpErrorMessage(err, "Could not load the auditor report."));
      } finally {
        setLoading(false);
      }
    },
    [from, to, location, standard, selectedEmployee, tab],
  );

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [myScopes, workLocations] = await Promise.all([
          complianceService.myScopes().catch(() => [] as AuditorScope[]),
          complianceService.auditorLocations().catch(() => [] as string[]),
        ]);
        if (cancelled) return;
        setScopes(myScopes);
        setLocations(workLocations);
      } catch (err) {
        if (!cancelled) setError(getHttpErrorMessage(err, "Could not load the auditor scope."));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    void load(tab);
    // Filters are applied with the Load button; the tab switch loads immediately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  React.useEffect(() => {
    if (tab !== "job-card" || employees.length > 0) return;
    let cancelled = false;
    setEmployeesLoading(true);
    complianceService
      .auditorEmployees({ workLocation: location || undefined })
      .then((rows) => {
        if (!cancelled) setEmployees(rows);
      })
      .catch((err) => {
        if (!cancelled) toast.error(getHttpErrorMessage(err, "Could not load employees."));
      })
      .finally(() => {
        if (!cancelled) setEmployeesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, employees.length, location]);

  const exportCurrent = async (format: "pdf" | "excel") => {
    try {
      await complianceService.exportReport(tab, format, {
        from: tab === "payroll" ? undefined : from,
        to: tab === "payroll" ? undefined : to,
        year: tab === "payroll" ? Number(from.slice(0, 4)) : undefined,
        month: tab === "payroll" ? Number(from.slice(5, 7)) : undefined,
        workLocation: location || undefined,
        standard: standard || undefined,
        employeeId: tab === "job-card" ? selectedEmployee : undefined,
      });
    } catch (err) {
      toast.error(getHttpErrorMessage(err, "Export failed."));
    }
  };

  // Columns ---------------------------------------------------------------

  const attendanceColumns = React.useMemo<ColumnDef<AttendanceSummaryRow>[]>(
    () => [
      {
        accessorKey: "employee",
        header: "Employee",
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="text-xs font-semibold">{row.original.employee.name}</span>
            <span className="text-[10px] text-muted-foreground">
              {row.original.employee.employeeCode} · {row.original.employee.department ?? "—"}
            </span>
          </div>
        ),
      },
      { accessorKey: "workedHours", header: "Worked h", cell: ({ row }) => hours(row.original.workedHours) },
      { accessorKey: "overtimeHours", header: "OT h (punches)", cell: ({ row }) => hours(row.original.overtimeHours) },
      {
        accessorKey: "recordedOvertimeHours",
        header: "OT h (recorded)",
        cell: ({ row }) => hours(row.original.recordedOvertimeHours),
      },
      {
        accessorKey: "manualExtraOtHours",
        header: "Manual extra OT h",
        cell: ({ row }) => hours(row.original.manualExtraOtHours),
      },
      { accessorKey: "daysWorked", header: "Days worked" },
      { accessorKey: "absent", header: "Absent" },
      { accessorKey: "leave", header: "Leave" },
      { accessorKey: "maxDailyHours", header: "Max day h", cell: ({ row }) => hours(row.original.maxDailyHours) },
      { accessorKey: "maxWeeklyHours", header: "Max week h", cell: ({ row }) => hours(row.original.maxWeeklyHours) },
      {
        accessorKey: "incompleteDays",
        header: "Missing punch",
        cell: ({ row }) => (
          <Badge variant={row.original.incompleteDays > 0 ? "destructive" : "outline"}>
            {row.original.incompleteDays}
          </Badge>
        ),
      },
      { accessorKey: "corrections", header: "Corrections" },
      { accessorKey: "findings", header: "Warnings" },
    ],
    [],
  );

  const overtimeColumns = React.useMemo<ColumnDef<OvertimeWeekRow>[]>(
    () => [
      {
        accessorKey: "employee",
        header: "Employee",
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="text-xs font-semibold">{row.original.employee.name}</span>
            <span className="text-[10px] text-muted-foreground">{employeeName(row.original.employee)}</span>
          </div>
        ),
      },
      { accessorKey: "weekStart", header: "Week" , cell: ({ row }) => `${row.original.weekStart} → ${row.original.weekEnd}` },
      { accessorKey: "daysWorked", header: "Days" },
      { accessorKey: "workedHours", header: "Worked h", cell: ({ row }) => hours(row.original.workedHours) },
      { accessorKey: "regularHours", header: "Regular h", cell: ({ row }) => hours(row.original.regularHours) },
      { accessorKey: "overtimeHours", header: "OT h (punches)", cell: ({ row }) => hours(row.original.overtimeHours) },
      {
        accessorKey: "recordedOvertimeHours",
        header: "OT h (recorded)",
        cell: ({ row }) => hours(row.original.recordedOvertimeHours),
      },
      {
        accessorKey: "manualExtraOtHours",
        header: "Manual extra OT h",
        cell: ({ row }) => hours(row.original.manualExtraOtHours),
      },
      { accessorKey: "incompleteDays", header: "Missing punch" },
    ],
    [],
  );

  const payrollColumns = React.useMemo<ColumnDef<PayrollRow>[]>(
    () => [
      {
        accessorKey: "employee",
        header: "Employee",
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="text-xs font-semibold">{row.original.employee.name}</span>
            <span className="text-[10px] text-muted-foreground">{row.original.employee.employeeCode}</span>
          </div>
        ),
      },
      {
        accessorKey: "month",
        header: "Month",
        cell: ({ row }) => `${row.original.year}-${`${row.original.month}`.padStart(2, "0")}`,
      },
      { accessorKey: "runStatus", header: "Run status" },
      { accessorKey: "basicSalary", header: "Basic", cell: ({ row }) => money(row.original.basicSalary) },
      { accessorKey: "grossSalary", header: "Gross", cell: ({ row }) => money(row.original.grossSalary) },
      { accessorKey: "overtimeHours", header: "OT h", cell: ({ row }) => hours(row.original.overtimeHours) },
      { accessorKey: "overtimeRate", header: "OT rate", cell: ({ row }) => money(row.original.overtimeRate) },
      { accessorKey: "overtimeAmount", header: "OT amount", cell: ({ row }) => money(row.original.overtimeAmount) },
      { accessorKey: "totalEarnings", header: "Earnings", cell: ({ row }) => money(row.original.totalEarnings) },
      { accessorKey: "totalDeduction", header: "Deductions", cell: ({ row }) => money(row.original.totalDeduction) },
      { accessorKey: "netPayable", header: "Net payable", cell: ({ row }) => money(row.original.netPayable) },
      { accessorKey: "paidAmount", header: "Paid", cell: ({ row }) => money(row.original.paidAmount) },
      { accessorKey: "fullyPaidOn", header: "Fully paid on", cell: ({ row }) => row.original.fullyPaidOn ?? "—" },
      { accessorKey: "correctionCount", header: "Corrections" },
    ],
    [],
  );

  const leaveColumns = React.useMemo<ColumnDef<LeaveRow>[]>(
    () => [
      {
        accessorKey: "employee",
        header: "Employee",
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="text-xs font-semibold">{row.original.employee.name}</span>
            <span className="text-[10px] text-muted-foreground">{row.original.employee.employeeCode}</span>
          </div>
        ),
      },
      { accessorKey: "leaveName", header: "Leave type", cell: ({ row }) => `${row.original.leaveCode} · ${row.original.leaveName}` },
      { accessorKey: "from", header: "From" },
      { accessorKey: "to", header: "To" },
      { accessorKey: "days", header: "Days" },
      { accessorKey: "status", header: "Status" },
    ],
    [],
  );

  const correctionColumns = React.useMemo<ColumnDef<CorrectionRow>[]>(
    () => [
      { accessorKey: "date", header: "Date" },
      {
        accessorKey: "employee",
        header: "Employee",
        cell: ({ row }) => employeeName(row.original.employee),
      },
      { accessorKey: "domain", header: "Record" },
      { accessorKey: "changeType", header: "Change" },
      { accessorKey: "source", header: "Source" },
      {
        accessorKey: "changedFields",
        header: "Fields",
        cell: ({ row }) => <span className="text-xs">{row.original.changedFields}</span>,
      },
      { accessorKey: "changedBy", header: "Changed by" },
      {
        accessorKey: "changedAt",
        header: "Changed at",
        cell: ({ row }) => new Date(row.original.changedAt).toLocaleString(),
      },
      {
        accessorKey: "reason",
        header: "Reason",
        cell: ({ row }) => (
          <div className="flex max-w-[280px] flex-col gap-0.5">
            <span className="text-xs">{row.original.reason ?? "—"}</span>
            {row.original.beforeJson || row.original.afterJson ? (
              <details className="text-[10px] text-muted-foreground">
                <summary className="cursor-pointer">Before / after</summary>
                <div className="mt-1 space-y-1 break-all">
                  <div>Before: {row.original.beforeJson ?? "—"}</div>
                  <div>After: {row.original.afterJson ?? "—"}</div>
                </div>
              </details>
            ) : null}
          </div>
        ),
      },
    ],
    [],
  );

  const findings = (report as TableReport<ComplianceFinding> | null)?.rows ?? [];

  return (
    <ComplianceShell
      title={isBuyerAuditor ? "Buyer auditor view" : "Auditor report preview"}
      subtitle="Read-only access to the ERP's original attendance, overtime, payroll and leave records. Hours and amounts are shown exactly as stored — never capped, reduced or recalculated for the audit."
      actions={
        <>
          <Button variant="outline" onClick={() => void load(tab)} disabled={loading}>
            <IconRefresh className={loading ? "size-4 animate-spin" : "size-4"} />
            {loading ? "Loading" : "Load report"}
          </Button>
          <Button variant="outline" onClick={() => void exportCurrent("pdf")} disabled={loading}>
            <IconDownload className="size-4" /> PDF
          </Button>
          <Button variant="outline" onClick={() => void exportCurrent("excel")} disabled={loading}>
            <IconDownload className="size-4" /> Excel
          </Button>
        </>
      }
    >
      <div className="px-6">
        <Alert>
          <IconShieldLock className="size-4" />
          <AlertTitle>Read-only auditor mode</AlertTitle>
          <AlertDescription>
            This area cannot create, edit or delete anything. Buyer Auditor accounts are additionally locked to
            these GET endpoints by the API. Every report view and export is written to the immutable audit log.
          </AlertDescription>
        </Alert>
      </div>

      {scopes.length > 0 ? (
        <div className="grid gap-3 px-6 md:grid-cols-2 xl:grid-cols-3">
          {scopes.map((scope) => (
            <Card key={scope.id} className="border-dashed">
              <CardContent className="space-y-1 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Auditor scope</span>
                  <Badge variant={scope.isActive ? "default" : "outline"}>
                    {scope.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <div className="text-muted-foreground">
                  {scope.validFrom} → {scope.validTo}
                  {scope.dataFrom ? ` · data from ${scope.dataFrom}` : ""}
                </div>
                <div>
                  <span className="font-medium">Factories:</span>{" "}
                  {scope.workLocations.length ? scope.workLocations.join(", ") : "All in company"}
                </div>
                <div>
                  <span className="font-medium">Standards:</span>{" "}
                  {scope.ruleSetCodes.length ? scope.ruleSetCodes.join(", ") : "All enabled"}
                </div>
                {scope.reason ? <div className="text-muted-foreground">{scope.reason}</div> : null}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : isBuyerAuditor ? (
        <div className="px-6">
          <Alert variant="destructive">
            <IconAlertTriangle className="size-4" />
            <AlertTitle>No active auditor scope</AlertTitle>
            <AlertDescription>
              Ask the factory&apos;s compliance administrator to grant a company/factory scope before opening
              reports.
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <div className="px-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <IconFileSearch className="size-4" /> Report
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <Label htmlFor="auditor-from">From</Label>
                <Input id="auditor-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="auditor-to">To</Label>
                <Input id="auditor-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="auditor-location">Factory / work location</Label>
                <NativeSelect
                  id="auditor-location"
                  value={location}
                  onChange={(event) => setLocation(event.target.value)}
                >
                  <option value="">All allowed locations</option>
                  {locations.map((workLocation) => (
                    <option key={workLocation} value={workLocation}>
                      {workLocation}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="auditor-standard">Standard</Label>
                <NativeSelect
                  id="auditor-standard"
                  value={standard}
                  onChange={(event) => setStandard(event.target.value)}
                >
                  <option value="">All standards in scope</option>
                  {standards.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex items-end">
                <Button className="w-full" onClick={() => void load(tab)} disabled={loading}>
                  {loading ? "Loading…" : "Apply filters"}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1 rounded-lg border bg-muted/40 p-1">
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={
                    tab === item.key
                      ? "rounded-md bg-background px-3 py-1.5 text-sm font-medium shadow-sm"
                      : "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
                  }
                >
                  {item.label}
                </button>
              ))}
            </div>

            {error ? (
              <Alert variant="destructive">
                <IconAlertTriangle className="size-4" />
                <AlertTitle>Report unavailable</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            {tab === "job-card" ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="auditor-employee">Employee</Label>
                    <NativeSelect
                      id="auditor-employee"
                      value={selectedEmployee}
                      onChange={(event) => setSelectedEmployee(event.target.value)}
                      disabled={employeesLoading}
                    >
                      <option value="">{employeesLoading ? "Loading employees…" : "Select an employee"}</option>
                      {employees.map((employee) => (
                        <option key={employee.employeeId} value={employee.employeeId}>
                          {employee.employeeCode} · {employee.name}
                          {employee.workLocation ? ` · ${employee.workLocation}` : ""}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="flex items-end">
                    <Button className="w-full" onClick={() => void load("job-card")} disabled={!selectedEmployee || loading}>
                      Load job card
                    </Button>
                  </div>
                </div>

                {jobCard ? (
                  <div className="space-y-3">
                    <HeaderBlock header={jobCard.header} />
                    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                      {[
                        ["Worked h", hours(jobCard.totals.workedHours)],
                        ["Regular h", hours(jobCard.totals.regularHours)],
                        ["OT h (punches)", hours(jobCard.totals.overtimeHours)],
                        ["OT h (recorded)", hours(jobCard.totals.recordedOvertimeHours)],
                        ["Manual extra OT h", hours(jobCard.totals.manualExtraOtHours)],
                        ["Corrections", String(jobCard.totals.corrections)],
                      ].map(([label, value]) => (
                        <div key={label} className="rounded-lg border p-3">
                          <div className="text-[11px] text-muted-foreground">{label}</div>
                          <div className="text-lg font-semibold tabular-nums">{value}</div>
                        </div>
                      ))}
                    </div>
                    <div className="overflow-hidden rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Date</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>In / out</TableHead>
                            <TableHead>Worked</TableHead>
                            <TableHead>Regular</TableHead>
                            <TableHead>OT (punches)</TableHead>
                            <TableHead>OT (recorded)</TableHead>
                            <TableHead>Manual extra OT</TableHead>
                            <TableHead>Late</TableHead>
                            <TableHead>Corrections</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {jobCard.days.map((day) => (
                            <TableRow key={day.date}>
                              <TableCell className="text-xs tabular-nums">
                                {day.date} <span className="text-muted-foreground">{day.day}</span>
                              </TableCell>
                              <TableCell className="text-xs">
                                {day.status}
                                {day.isRestDay ? " (rest day)" : ""}
                              </TableCell>
                              <TableCell className="text-xs tabular-nums">
                                {day.inTime ? new Date(day.inTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
                                {" / "}
                                {day.outTime ? new Date(day.outTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
                              </TableCell>
                              <TableCell className="text-xs tabular-nums">{hours(day.workedHours)}</TableCell>
                              <TableCell className="text-xs tabular-nums">{hours(day.regularHours)}</TableCell>
                              <TableCell className="text-xs tabular-nums">{hours(day.overtimeHours)}</TableCell>
                              <TableCell className="text-xs tabular-nums">{hours(day.recordedOvertimeHours)}</TableCell>
                              <TableCell className="text-xs tabular-nums">{hours(day.manualExtraOtHours)}</TableCell>
                              <TableCell className="text-xs tabular-nums">{day.lateMinutes} min</TableCell>
                              <TableCell className="text-xs">{day.correctionCount}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    {jobCard.findings.length > 0 ? (
                      <div className="space-y-2">
                        <h3 className="text-sm font-semibold">Warnings on this job card</h3>
                        <FindingsTable findings={jobCard.findings} />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : tab === "findings" ? (
              <div className="space-y-3">
                {(report as TableReport<ComplianceFinding> | null) ? (
                  <HeaderBlock header={(report as TableReport<ComplianceFinding>).header} />
                ) : null}
                <ConfidenceNote />
                <FindingsTable findings={findings} />
              </div>
            ) : tab === "attendance-summary" ? (
              <ReportTable report={report} columns={attendanceColumns} />
            ) : tab === "overtime" ? (
              <ReportTable report={report} columns={overtimeColumns} />
            ) : tab === "payroll" ? (
              <ReportTable report={report} columns={payrollColumns} />
            ) : tab === "leave" ? (
              <ReportTable report={report} columns={leaveColumns} />
            ) : (
              <ReportTable report={report} columns={correctionColumns} />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center gap-2 px-6 text-xs text-muted-foreground">
        <IconInfoCircle className="size-4" />
        Payroll uses the month of the “From” date. Overtime is shown both as measured from punches and as recorded
        by payroll; neither value replaces the other.
      </div>
      <div className="flex items-center gap-2 px-6 text-xs text-muted-foreground">
        <IconClock className="size-4" />
        Data period shown in every export: {from} → {to}.
        <IconCalendarStats className="ml-2 size-4" />
      </div>
    </ComplianceShell>
  );
}
