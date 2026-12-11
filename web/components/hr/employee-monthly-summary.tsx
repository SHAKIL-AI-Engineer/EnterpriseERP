"use client"

import * as React from "react"
import { format } from "date-fns"
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Pie,
    PieChart,
    XAxis,
    YAxis,
} from "recharts"
import {
    IconBuildingBank,
    IconCalendarCheck,
    IconClock,
    IconLoader2,
} from "@tabler/icons-react"

import {
    attendanceApi,
    type JobCardRecord,
    type JobCardResponse,
} from "@/lib/services/attendance-api"
import { payrollService } from "@/lib/services/payroll"
import type { EmployeePayrollDto } from "@/lib/services/payroll-types"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
    type ChartConfig,
} from "@/components/ui/chart"
import { cn } from "@/lib/utils"

function money(value?: number | null) {
    return `৳ ${(value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`
}

function monthRange(year: number, month: number) {
    const padded = String(month).padStart(2, "0")
    const lastDay = new Date(year, month, 0).getDate()
    return {
        fromDate: `${year}-${padded}-01`,
        toDate: `${year}-${padded}-${String(lastDay).padStart(2, "0")}`,
    }
}

function yearRange(year: number) {
    return {
        fromDate: `${year}-01-01`,
        toDate: `${year}-12-31`,
    }
}

function monthLabel(year: number, month: number) {
    return format(new Date(year, month - 1, 1), "MMMM yyyy")
}

function useEmployeeAttendance(
    companyEntityId: string | undefined,
    employeeCode: string | undefined,
    year: number,
    month: number | "all",
) {
    const [data, setData] = React.useState<JobCardResponse | null>(null)
    const [isLoading, setIsLoading] = React.useState(true)
    const [error, setError] = React.useState<string | null>(null)

    React.useEffect(() => {
        if (!companyEntityId || !employeeCode) {
            setData(null)
            setIsLoading(false)
            setError(null)
            return
        }

        let cancelled = false
        setIsLoading(true)
        setError(null)
        const { fromDate, toDate } = month === "all" ? yearRange(year) : monthRange(year, month)

        attendanceApi
            .getJobCard(
                { companyId: companyEntityId, fromDate, toDate },
                { employeeId: employeeCode },
            )
            .then((result) => {
                if (!cancelled) setData(result)
            })
            .catch((err: unknown) => {
                if (!cancelled) {
                    setData(null)
                    setError(err instanceof Error ? err.message : "Failed to load attendance data")
                }
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false)
            })

        return () => {
            cancelled = true
        }
    }, [companyEntityId, employeeCode, year, month])

    return { data, isLoading, error }
}

function useEmployeePayrollMonth(
    companyEntityId: string | undefined,
    employeeEntityId: string | undefined,
    year: number,
    month: number,
) {
    const [data, setData] = React.useState<EmployeePayrollDto | null>(null)
    const [isLoading, setIsLoading] = React.useState(true)
    const [error, setError] = React.useState<string | null>(null)

    React.useEffect(() => {
        if (!companyEntityId || !employeeEntityId) {
            setData(null)
            setIsLoading(false)
            setError(null)
            return
        }

        let cancelled = false
        setIsLoading(true)
        setError(null)

        payrollService
            .getEmployeePayroll(companyEntityId, year, month, employeeEntityId)
            .then((rows) => {
                if (!cancelled) setData(rows && rows.length > 0 ? rows[0] : null)
            })
            .catch((err: unknown) => {
                if (!cancelled) {
                    setData(null)
                    setError(err instanceof Error ? err.message : "Failed to load salary data")
                }
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false)
            })

        return () => {
            cancelled = true
        }
    }, [companyEntityId, employeeEntityId, year, month])

    return { data, isLoading, error }
}

interface PayrollMonthEntry {
    month: number
    payroll: EmployeePayrollDto
}

function useEmployeePayrollYear(
    companyEntityId: string | undefined,
    employeeEntityId: string | undefined,
    year: number,
) {
    const [data, setData] = React.useState<PayrollMonthEntry[]>([])
    const [isLoading, setIsLoading] = React.useState(true)
    const [error, setError] = React.useState<string | null>(null)

    React.useEffect(() => {
        if (!companyEntityId || !employeeEntityId) {
            setData([])
            setIsLoading(false)
            setError(null)
            return
        }

        let cancelled = false
        setIsLoading(true)
        setError(null)

        const requests = Array.from({ length: 12 }, (_, index) => {
            const month = index + 1
            return payrollService
                .getEmployeePayroll(companyEntityId, year, month, employeeEntityId)
                .then((rows) =>
                    rows && rows.length > 0 ? { month, payroll: rows[0] } : null,
                )
        })

        Promise.allSettled(requests)
            .then((results) => {
                if (cancelled) return
                const entries: PayrollMonthEntry[] = []
                let rejected: unknown = null
                let fulfilled = 0
                for (const result of results) {
                    if (result.status === "fulfilled") {
                        fulfilled += 1
                        if (result.value) entries.push(result.value)
                    } else {
                        rejected = result.reason
                    }
                }
                if (fulfilled === 0) {
                    setData([])
                    setError(
                        rejected instanceof Error
                            ? rejected.message
                            : "Failed to load salary data",
                    )
                    return
                }
                entries.sort((a, b) => a.month - b.month)
                setData(entries)
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false)
            })

        return () => {
            cancelled = true
        }
    }, [companyEntityId, employeeEntityId, year])

    return { data, isLoading, error }
}

export function PanelSkeleton({ tiles = 4 }: { tiles?: number }) {
    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {Array.from({ length: tiles }).map((_, index) => (
                    <div key={index} className="rounded-xl border p-4">
                        <Skeleton className="mb-3 h-3 w-20" />
                        <Skeleton className="h-6 w-24" />
                    </div>
                ))}
            </div>
            <div className="rounded-xl border p-4">
                <Skeleton className="mb-3 h-4 w-40" />
                <div className="space-y-2">
                    {Array.from({ length: 6 }).map((_, index) => (
                        <Skeleton key={index} className="h-8 w-full" />
                    ))}
                </div>
            </div>
        </div>
    )
}

export function PanelMessage({
    title,
    description,
    loading = false,
}: {
    title: string
    description?: string
    loading?: boolean
}) {
    return (
        <Card className="border-dashed shadow-none">
            <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
                {loading ? (
                    <IconLoader2 className="size-8 animate-spin text-primary" />
                ) : (
                    <IconCalendarCheck className="size-8 text-muted-foreground" />
                )}
                <p className="text-sm font-semibold">{title}</p>
                {description ? (
                    <p className="max-w-md text-xs text-muted-foreground">{description}</p>
                ) : null}
            </CardContent>
        </Card>
    )
}

export function StatTile({
    label,
    value,
    tone = "default",
}: {
    label: string
    value: React.ReactNode
    tone?: "default" | "success" | "danger" | "warning" | "info"
}) {
    const tones: Record<string, string> = {
        default: "border-border bg-muted/40 text-foreground",
        success: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
        danger: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300",
        warning: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
        info: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300",
    }
    return (
        <div className={cn("rounded-xl border p-4", tones[tone])}>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider opacity-80">
                {label}
            </p>
            <p className="text-xl font-bold tabular-nums">{value}</p>
        </div>
    )
}

function statusBadgeClass(status: string) {
    switch (status) {
        case "Present":
            return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900"
        case "Absent":
            return "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900"
        case "Weekend":
            return "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700"
        case "WeeklyOffPresent":
            return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900"
        case "Holiday":
        case "HolidayPresent":
            return "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900"
        default:
            return ""
    }
}

const PAID_SALARY_STATUSES = new Set([
    "paid",
    "processed",
    "approved",
    "finalized",
    "disbursed",
])

function salaryPaymentState(status?: string | null) {
    const normalized = (status ?? "").trim().toLowerCase()
    if (PAID_SALARY_STATUSES.has(normalized)) {
        return { paid: true, label: "Paid" }
    }
    if (!normalized || normalized === "draft" || normalized === "pending") {
        return { paid: false, label: "Pending" }
    }
    return { paid: false, label: status ?? "Pending" }
}

function paymentBadgeClass(paid: boolean) {
    return paid
        ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
        : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
}

function paymentMethodLabel(bankAccountNo?: string, bankAccountType?: string) {
    if (bankAccountNo) return "Bank Transfer"
    if (bankAccountType === "mCash Account") return "Mobile Banking"
    return bankAccountType || "Cash"
}

interface MonthlyPanelProps {
    companyEntityId?: string
    employeeEntityId?: string
    employeeCode?: string
    year: number
    month: number | "all"
}

type AttendancePanelProps = MonthlyPanelProps

const PRESENT_STATUSES = new Set(["Present", "Late", "EarlyOut"])

interface MonthAggregate {
    month: number
    label: string
    days: number
    present: number
    absent: number
    weekend: number
    holiday: number
    otHours: number
    lateMinutes: number
    totalHours: number
}

function aggregateAttendanceByMonth(records: JobCardRecord[], year: number): MonthAggregate[] {
    const buckets = new Map<number, MonthAggregate>()
    for (let month = 1; month <= 12; month += 1) {
        buckets.set(month, {
            month,
            label: format(new Date(year, month - 1, 1), "MMM"),
            days: 0,
            present: 0,
            absent: 0,
            weekend: 0,
            holiday: 0,
            otHours: 0,
            lateMinutes: 0,
            totalHours: 0,
        })
    }

    for (const row of records) {
        const month = Number(row.date.slice(5, 7))
        const bucket = buckets.get(month)
        if (!bucket) continue

        bucket.days += 1
        if (PRESENT_STATUSES.has(row.status)) bucket.present += 1
        if (row.status === "Absent") bucket.absent += 1
        if (row.status === "Weekend") bucket.weekend += 1
        if (row.status === "Holiday" || row.status === "HolidayPresent") bucket.holiday += 1
        bucket.otHours += Number(row.otHours || 0)
        bucket.lateMinutes += Number(row.lateMinutes || 0)
        bucket.totalHours += Number(row.totalHours || 0)
    }

    return Array.from(buckets.values())
}

function AttendanceYearSummary({ data, year }: { data: JobCardResponse; year: number }) {
    const monthly = React.useMemo(
        () => aggregateAttendanceByMonth(data.attendanceRecords, year),
        [data.attendanceRecords, year],
    )

    const totals = React.useMemo(
        () =>
            monthly.reduce(
                (acc, row) => ({
                    days: acc.days + row.days,
                    present: acc.present + row.present,
                    absent: acc.absent + row.absent,
                    weekend: acc.weekend + row.weekend,
                    holiday: acc.holiday + row.holiday,
                    otHours: acc.otHours + row.otHours,
                    lateMinutes: acc.lateMinutes + row.lateMinutes,
                    totalHours: acc.totalHours + row.totalHours,
                }),
                {
                    days: 0,
                    present: 0,
                    absent: 0,
                    weekend: 0,
                    holiday: 0,
                    otHours: 0,
                    lateMinutes: 0,
                    totalHours: 0,
                },
            ),
        [monthly],
    )

    return (
        <Card className="border-none shadow-sm shadow-black/5">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                <div>
                    <CardTitle className="text-lg font-bold">
                        Attendance Summary — {year}
                    </CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                        {data.employee.employeeName} ({data.employee.employeeId}) · {data.employee.department || "N/A"} · {data.employee.shift || "No shift"} · All months
                    </p>
                </div>
                <Badge variant="outline" className="font-normal">
                    {totals.days} day(s)
                </Badge>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-7">
                    <StatTile label="Present" value={totals.present} tone="success" />
                    <StatTile label="Absent" value={totals.absent} tone="danger" />
                    <StatTile label="Weekend" value={totals.weekend} />
                    <StatTile label="Holiday" value={totals.holiday} tone="info" />
                    <StatTile label="Total OT" value={`${Math.round(totals.otHours * 100) / 100}h`} tone="warning" />
                    <StatTile label="Late" value={`${totals.lateMinutes}m`} tone="warning" />
                    <StatTile label="Worked" value={`${Math.round(totals.totalHours)}h`} />
                </div>

                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50">
                            <tr className="border-b">
                                <th className="px-4 py-3 text-left font-medium text-muted-foreground">Month</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Days</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Present</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Absent</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Weekend</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Holiday</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Late</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">OT</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Worked</th>
                            </tr>
                        </thead>
                        <tbody>
                            {monthly.map((row) => {
                                const empty = row.days === 0
                                return (
                                    <tr
                                        key={row.month}
                                        className={cn(
                                            "border-b last:border-0 transition-colors hover:bg-muted/50",
                                            empty && "text-muted-foreground",
                                        )}
                                    >
                                        <td className="px-4 py-2.5 font-medium">{row.label}</td>
                                        <td className="px-4 py-2.5 text-center tabular-nums">{empty ? "—" : row.days}</td>
                                        <td className="px-4 py-2.5 text-center font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                                            {empty ? "—" : row.present}
                                        </td>
                                        <td className="px-4 py-2.5 text-center font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                                            {empty ? "—" : row.absent}
                                        </td>
                                        <td className="px-4 py-2.5 text-center tabular-nums">{empty ? "—" : row.weekend}</td>
                                        <td className="px-4 py-2.5 text-center tabular-nums">{empty ? "—" : row.holiday}</td>
                                        <td className="px-4 py-2.5 text-center font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                                            {empty || row.lateMinutes === 0 ? "—" : `${row.lateMinutes}m`}
                                        </td>
                                        <td className="px-4 py-2.5 text-center font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                                            {empty || row.otHours === 0 ? "—" : `${Math.round(row.otHours * 100) / 100}h`}
                                        </td>
                                        <td className="px-4 py-2.5 text-center tabular-nums">
                                            {empty || row.totalHours === 0 ? "—" : `${Math.round(row.totalHours)}h`}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                        <tfoot>
                            <tr className="border-t bg-muted/50 font-semibold">
                                <td className="px-4 py-3">Total</td>
                                <td className="px-4 py-3 text-center tabular-nums">{totals.days}</td>
                                <td className="px-4 py-3 text-center tabular-nums text-emerald-600 dark:text-emerald-400">{totals.present}</td>
                                <td className="px-4 py-3 text-center tabular-nums text-rose-600 dark:text-rose-400">{totals.absent}</td>
                                <td className="px-4 py-3 text-center tabular-nums">{totals.weekend}</td>
                                <td className="px-4 py-3 text-center tabular-nums">{totals.holiday}</td>
                                <td className="px-4 py-3 text-center tabular-nums">{totals.lateMinutes}m</td>
                                <td className="px-4 py-3 text-center tabular-nums">{Math.round(totals.otHours * 100) / 100}h</td>
                                <td className="px-4 py-3 text-center tabular-nums">{Math.round(totals.totalHours)}h</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>

                <p className="text-xs text-muted-foreground">
                    Months without processed attendance are shown as —. Pick a single month above to see day-by-day records.
                </p>
            </CardContent>
        </Card>
    )
}

export function EmployeeAttendancePanel({
    companyEntityId,
    employeeCode,
    year,
    month,
}: AttendancePanelProps) {
    const { data, isLoading, error } = useEmployeeAttendance(
        companyEntityId,
        employeeCode,
        year,
        month,
    )

    if (month === "all") {
        if (isLoading) return <PanelSkeleton tiles={7} />
        if (error) {
            return <PanelMessage title="Unable to load attendance" description={error} />
        }
        if (!data || data.attendanceRecords.length === 0) {
            return (
                <PanelMessage
                    title={`No processed attendance for ${year}`}
                    description="Process attendance for this year from Attendance → Daily Report, then come back."
                />
            )
        }
        return <AttendanceYearSummary data={data} year={year} />
    }

    const period = monthLabel(year, month)

    if (isLoading) return <PanelSkeleton tiles={6} />
    if (error) {
        return (
            <PanelMessage
                title="Unable to load attendance"
                description={error}
            />
        )
    }
    if (!data || data.attendanceRecords.length === 0) {
        return (
            <PanelMessage
                title={`No processed attendance for ${period}`}
                description="Process the attendance for this month from Attendance → Daily Report, then come back."
            />
        )
    }

    const totalHours = data.attendanceRecords.reduce(
        (sum, row) => sum + Number(row.totalHours || 0),
        0,
    )

    return (
        <Card className="border-none shadow-sm shadow-black/5">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                <div>
                    <CardTitle className="text-lg font-bold">
                        Attendance Summary — {period}
                    </CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                        {data.employee.employeeName} ({data.employee.employeeId}) · {data.employee.department || "N/A"} · {data.employee.shift || "No shift"}
                    </p>
                </div>
                <Badge variant="outline" className="font-normal">
                    {data.attendanceRecords.length} day(s)
                </Badge>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-7">
                    <StatTile label="Present" value={data.summary.presentDays} tone="success" />
                    <StatTile label="Absent" value={data.summary.absentDays} tone="danger" />
                    <StatTile label="Weekend" value={data.summary.weekendDays} />
                    <StatTile label="Holiday" value={data.summary.holidayDays} tone="info" />
                    <StatTile label="Total OT" value={`${data.summary.totalOTHours}h`} tone="warning" />
                    <StatTile label="Late" value={`${data.summary.totalLateMinutes}m`} tone="warning" />
                    <StatTile label="Worked" value={`${Math.round(totalHours)}h`} />
                </div>

                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50">
                            <tr className="border-b">
                                <th className="px-4 py-3 text-left font-medium text-muted-foreground">Date</th>
                                <th className="px-4 py-3 text-left font-medium text-muted-foreground">Day</th>
                                <th className="px-4 py-3 text-left font-medium text-muted-foreground">Shift</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">In</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Out</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Late</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">OT</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Total</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Status</th>
                                <th className="px-4 py-3 text-left font-medium text-muted-foreground">Remarks</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.attendanceRecords.map((row) => (
                                <tr
                                    key={row.date}
                                    className={cn(
                                        "border-b last:border-0 transition-colors hover:bg-muted/50",
                                        row.isOffDay && "bg-slate-100/80 font-medium dark:bg-slate-800/40",
                                        row.status === "Absent" && !row.isOffDay && "bg-rose-50/30 dark:bg-rose-950/20",
                                        row.status === "Holiday" && !row.isOffDay && "bg-blue-50/30 dark:bg-blue-950/20",
                                    )}
                                >
                                    <td className="px-4 py-2.5 font-medium">{row.date}</td>
                                    <td className="px-4 py-2.5 text-xs text-muted-foreground">{row.day}</td>
                                    <td className="px-4 py-2.5 text-xs font-semibold">{row.shift || "-"}</td>
                                    <td className="px-4 py-2.5 text-center font-mono text-xs">{row.inTime || "-"}</td>
                                    <td className="px-4 py-2.5 text-center font-mono text-xs">{row.outTime || "-"}</td>
                                    <td className="px-4 py-2.5 text-center text-xs font-semibold text-rose-600 dark:text-rose-400">
                                        {row.lateMinutes > 0 ? `${row.lateMinutes}m` : "-"}
                                    </td>
                                    <td className="px-4 py-2.5 text-center text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                        {row.otHours > 0 ? `+${row.otHours}h` : "-"}
                                    </td>
                                    <td className="px-4 py-2.5 text-center text-xs font-semibold">
                                        {row.totalHours > 0 ? `${row.totalHours}h` : "-"}
                                    </td>
                                    <td className="px-4 py-2.5 text-center">
                                        <Badge
                                            variant="outline"
                                            className={cn(
                                                "text-xs font-normal",
                                                statusBadgeClass(row.status),
                                            )}
                                        >
                                            {row.status}
                                        </Badge>
                                    </td>
                                    <td className="px-4 py-2.5 text-xs text-muted-foreground">
                                        {row.remarks || "-"}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </CardContent>
        </Card>
    )
}

interface SalaryPanelProps extends MonthlyPanelProps {
    bankName?: string
    bankBranchName?: string
    bankAccountNo?: string
    bankAccountType?: string
}

export function EmployeeSalaryPanel(props: SalaryPanelProps) {
    if (props.month === "all") {
        return <SalaryYearPanel {...props} />
    }
    return <SalaryMonthPanel {...props} month={props.month} />
}

type SalaryMonthPanelProps = Omit<SalaryPanelProps, "month"> & { month: number }

function SalaryMonthPanel({
    companyEntityId,
    employeeEntityId,
    year,
    month,
    bankName,
    bankBranchName,
    bankAccountNo,
    bankAccountType,
}: SalaryMonthPanelProps) {
    const { data, isLoading, error } = useEmployeePayrollMonth(
        companyEntityId,
        employeeEntityId,
        year,
        month,
    )
    const period = monthLabel(year, month)
    const paymentMethod = paymentMethodLabel(bankAccountNo, bankAccountType)
    const bankLabel =
        [bankName, bankBranchName].filter(Boolean).join(" · ") || "—"

    if (isLoading) return <PanelSkeleton tiles={4} />
    if (error) {
        return <PanelMessage title="Unable to load salary payment" description={error} />
    }

    if (!data) {
        return (
            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                    <div>
                        <CardTitle className="text-lg font-bold">
                            Salary Payment — {period}
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                            This month&apos;s salary has not been paid yet.
                        </p>
                    </div>
                    <Badge
                        variant="outline"
                        className={cn("font-normal", paymentBadgeClass(false))}
                    >
                        Pending
                    </Badge>
                </CardHeader>
                <CardContent className="space-y-6 pt-6">
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                        <StatTile label="Net Paid" value={money(0)} tone="info" />
                        <StatTile label="Gross Salary" value={money(0)} />
                        <StatTile label="Total Deduction" value={money(0)} tone="danger" />
                        <StatTile label="Payment Status" value="Not paid" tone="warning" />
                    </div>

                    <div className="grid grid-cols-2 gap-x-8 gap-y-4 md:grid-cols-4">
                        <SalaryDetail label="Salary Month" value={period} />
                        <SalaryDetail label="Payment Method" value={paymentMethod} />
                        <SalaryDetail label="Bank" value={bankLabel} />
                        <SalaryDetail label="Account No" value={bankAccountNo || "—"} />
                    </div>
                </CardContent>
            </Card>
        )
    }

    const payment = salaryPaymentState(data.status)

    return (
        <div className="space-y-6">
            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                    <div>
                        <CardTitle className="text-lg font-bold">
                            Salary Payment — {period}
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {payment.paid
                                ? `Amount paid for ${period}`
                                : `Payment for ${period} is pending`}{" "}
                            · Payroll status: {data.status || "N/A"}
                        </p>
                    </div>
                    <Badge
                        variant="outline"
                        className={cn("font-normal", paymentBadgeClass(payment.paid))}
                    >
                        {payment.label}
                    </Badge>
                </CardHeader>
                <CardContent className="space-y-6 pt-6">
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                        <StatTile
                            label={payment.paid ? "Net Paid" : "Net Payable"}
                            value={money(data.netSalary)}
                            tone="info"
                        />
                        <StatTile label="Gross Salary" value={money(data.grossSalary)} />
                        <StatTile label="Total Deduction" value={money(data.totalDeduction)} tone="danger" />
                        <StatTile
                            label="Payment Status"
                            value={payment.label}
                            tone={payment.paid ? "success" : "warning"}
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-x-8 gap-y-4 md:grid-cols-4">
                        <SalaryDetail label="Salary Month" value={period} />
                        <SalaryDetail label="Payment Method" value={paymentMethod} />
                        <SalaryDetail label="Bank" value={bankLabel} />
                        <SalaryDetail label="Account No" value={bankAccountNo || "—"} />
                        <SalaryDetail label="Working Days" value={String(data.workingDays ?? 0)} />
                        <SalaryDetail label="Present Days" value={String(data.presentDays ?? 0)} />
                        <SalaryDetail label="Absent Days" value={String(data.absentDays ?? 0)} />
                        <SalaryDetail label="OT Hours" value={`${data.overtimeHours ?? 0}h`} />
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}

function SalaryDetail({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                {label}
            </p>
            <p className="text-sm font-semibold tabular-nums text-foreground">{value}</p>
        </div>
    )
}

function SalaryYearPanel({
    companyEntityId,
    employeeEntityId,
    year,
    bankName,
    bankBranchName,
    bankAccountNo,
    bankAccountType,
}: SalaryPanelProps) {
    const { data, isLoading, error } = useEmployeePayrollYear(
        companyEntityId,
        employeeEntityId,
        year,
    )
    const paymentMethod = paymentMethodLabel(bankAccountNo, bankAccountType)
    const bankLabel =
        [bankName, bankBranchName].filter(Boolean).join(" · ") || "—"

    if (isLoading) return <PanelSkeleton tiles={4} />
    if (error) {
        return <PanelMessage title="Unable to load salary payments" description={error} />
    }

    if (data.length === 0) {
        return (
            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                    <div>
                        <CardTitle className="text-lg font-bold">
                            Salary Payment History — {year}
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                            No salary has been paid for this year yet.
                        </p>
                    </div>
                    <Badge
                        variant="outline"
                        className={cn("font-normal", paymentBadgeClass(false))}
                    >
                        Pending
                    </Badge>
                </CardHeader>
                <CardContent className="space-y-6 pt-6">
                    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                        <StatTile label="Total Net Paid" value={money(0)} tone="info" />
                        <StatTile label="Paid Months" value="0 / 12" />
                        <StatTile label="Total Deduction" value={money(0)} tone="danger" />
                        <StatTile label="Last Payment" value="—" tone="warning" />
                    </div>

                    <div className="grid grid-cols-2 gap-x-8 gap-y-4 md:grid-cols-4">
                        <SalaryDetail label="Payment Method" value={paymentMethod} />
                        <SalaryDetail label="Bank" value={bankLabel} />
                        <SalaryDetail label="Account No" value={bankAccountNo || "—"} />
                    </div>
                </CardContent>
            </Card>
        )
    }

    const paidEntries = data.filter((entry) =>
        salaryPaymentState(entry.payroll.status).paid,
    )
    const totals = paidEntries.reduce(
        (acc, entry) => ({
            gross: acc.gross + Number(entry.payroll.grossSalary || 0),
            deduction: acc.deduction + Number(entry.payroll.totalDeduction || 0),
            net: acc.net + Number(entry.payroll.netSalary || 0),
            present: acc.present + Number(entry.payroll.presentDays || 0),
            working: acc.working + Number(entry.payroll.workingDays || 0),
        }),
        { gross: 0, deduction: 0, net: 0, present: 0, working: 0 },
    )

    const lastPaid =
        paidEntries.length > 0
            ? format(
                  new Date(year, paidEntries[paidEntries.length - 1].month - 1, 1),
                  "MMM yyyy",
              )
            : "—"

    const byMonth = new Map(data.map((entry) => [entry.month, entry.payroll]))
    const months = Array.from({ length: 12 }, (_, index) => ({
        month: index + 1,
        label: format(new Date(year, index, 1), "MMM"),
        payroll: byMonth.get(index + 1) ?? null,
    }))

    return (
        <Card className="border-none shadow-sm shadow-black/5">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                <div>
                    <CardTitle className="text-lg font-bold">
                        Salary Payment History — {year}
                    </CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                        Payment mode: {paymentMethod} · Bank: {bankLabel}
                    </p>
                </div>
                <Badge
                    variant="outline"
                    className={cn(
                        "font-normal",
                        paymentBadgeClass(paidEntries.length > 0),
                    )}
                >
                    {paidEntries.length}/12 paid
                </Badge>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <StatTile label="Total Net Paid" value={money(totals.net)} tone="info" />
                    <StatTile label="Paid Months" value={`${paidEntries.length} / 12`} />
                    <StatTile label="Total Deduction" value={money(totals.deduction)} tone="danger" />
                    <StatTile label="Last Payment" value={lastPaid} tone="success" />
                </div>

                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50">
                            <tr className="border-b">
                                <th className="px-4 py-3 text-left font-medium text-muted-foreground">Month</th>
                                <th className="px-4 py-3 text-left font-medium text-muted-foreground">Payment Status</th>
                                <th className="px-4 py-3 text-right font-medium text-muted-foreground">Net Paid</th>
                                <th className="px-4 py-3 text-right font-medium text-muted-foreground">Gross</th>
                                <th className="px-4 py-3 text-right font-medium text-muted-foreground">Deduction</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Present</th>
                                <th className="px-4 py-3 text-center font-medium text-muted-foreground">Working Days</th>
                            </tr>
                        </thead>
                        <tbody>
                            {months.map((row) => {
                                const payroll = row.payroll
                                const payment = payroll
                                    ? salaryPaymentState(payroll.status)
                                    : { paid: false, label: "Not paid" }
                                return (
                                    <tr
                                        key={row.month}
                                        className={cn(
                                            "border-b last:border-0 transition-colors hover:bg-muted/50",
                                            !payment.paid && "text-muted-foreground",
                                        )}
                                    >
                                        <td className="px-4 py-2.5 font-medium">{row.label}</td>
                                        <td className="px-4 py-2.5 text-xs">
                                            <Badge
                                                variant="outline"
                                                className={cn(
                                                    "text-xs font-normal",
                                                    paymentBadgeClass(payment.paid),
                                                )}
                                            >
                                                {payment.label}
                                            </Badge>
                                        </td>
                                        <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                                            {payment.paid && payroll ? money(payroll.netSalary) : "—"}
                                        </td>
                                        <td className="px-4 py-2.5 text-right tabular-nums">
                                            {payment.paid && payroll ? money(payroll.grossSalary) : "—"}
                                        </td>
                                        <td className="px-4 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400">
                                            {payment.paid && payroll ? money(payroll.totalDeduction) : "—"}
                                        </td>
                                        <td className="px-4 py-2.5 text-center tabular-nums">
                                            {payment.paid && payroll ? payroll.presentDays ?? 0 : "—"}
                                        </td>
                                        <td className="px-4 py-2.5 text-center tabular-nums">
                                            {payment.paid && payroll ? payroll.workingDays ?? 0 : "—"}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                        <tfoot>
                            <tr className="border-t bg-muted/50 font-semibold">
                                <td className="px-4 py-3" colSpan={2}>
                                    Total ({paidEntries.length} paid month)
                                </td>
                                <td className="px-4 py-3 text-right tabular-nums">{money(totals.net)}</td>
                                <td className="px-4 py-3 text-right tabular-nums">{money(totals.gross)}</td>
                                <td className="px-4 py-3 text-right tabular-nums text-rose-600 dark:text-rose-400">{money(totals.deduction)}</td>
                                <td className="px-4 py-3 text-center tabular-nums">{totals.present}</td>
                                <td className="px-4 py-3 text-center tabular-nums">{totals.working}</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>

                <p className="text-xs text-muted-foreground">
                    Only months with a completed salary payment show amounts. Pick a single month above to see that payment&apos;s details.
                </p>
            </CardContent>
        </Card>
    )
}

const attendanceStatusConfig = {
    Present: { label: "Present", color: "#10b981" },
    Absent: { label: "Absent", color: "#ef4444" },
    Weekend: { label: "Weekend", color: "#94a3b8" },
    Holiday: { label: "Holiday", color: "#3b82f6" },
} satisfies ChartConfig

const dailyTrendConfig = {
    ot: { label: "OT hours", color: "#f59e0b" },
    late: { label: "Late minutes", color: "#ef4444" },
} satisfies ChartConfig

const salaryChartConfig = {
    value: { label: "Amount", color: "#0ea5e9" },
} satisfies ChartConfig

export function EmployeeChartsPanel(props: MonthlyPanelProps) {
    if (props.month === "all") {
        return <ChartsYearPanel {...props} />
    }
    return <ChartsMonthPanel {...props} month={props.month} />
}

type ChartsMonthPanelProps = Omit<MonthlyPanelProps, "month"> & { month: number }

function ChartsMonthPanel({
    companyEntityId,
    employeeEntityId,
    employeeCode,
    year,
    month,
}: ChartsMonthPanelProps) {
    const attendance = useEmployeeAttendance(
        companyEntityId,
        employeeCode,
        year,
        month,
    )
    const payroll = useEmployeePayrollMonth(
        companyEntityId,
        employeeEntityId,
        year,
        month,
    )
    const period = monthLabel(year, month)

    const statusData = React.useMemo(() => {
        if (!attendance.data) return []
        const summary = attendance.data.summary
        return [
            { name: "Present", value: summary.presentDays, fill: "#10b981" },
            { name: "Absent", value: summary.absentDays, fill: "#ef4444" },
            { name: "Weekend", value: summary.weekendDays, fill: "#94a3b8" },
            { name: "Holiday", value: summary.holidayDays, fill: "#3b82f6" },
        ].filter((item) => item.value > 0)
    }, [attendance.data])

    const dailyData = React.useMemo(() => {
        if (!attendance.data) return []
        return attendance.data.attendanceRecords.map((row) => ({
            day: row.date.slice(-2),
            ot: Number(row.otHours || 0),
            late: Number(row.lateMinutes || 0),
        }))
    }, [attendance.data])

    const salaryData = React.useMemo(() => {
        if (!payroll.data) return []
        return [
            { name: "Earnings", value: payroll.data.totalEarnings, color: "#10b981", fill: "#10b981" },
            { name: "Deductions", value: payroll.data.totalDeduction, color: "#ef4444", fill: "#ef4444" },
            { name: "Net Salary", value: payroll.data.netSalary, color: "#0ea5e9", fill: "#0ea5e9" },
        ]
    }, [payroll.data])

    if (attendance.isLoading && payroll.isLoading) {
        return <PanelSkeleton tiles={4} />
    }

    const hasAttendance = statusData.length > 0 || dailyData.length > 0

    return (
        <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="border-b">
                    <CardTitle className="flex items-center gap-2 text-base font-bold">
                        <IconCalendarCheck className="size-4 text-primary" />
                        Attendance Breakdown — {period}
                    </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                    {attendance.isLoading ? (
                        <Skeleton className="h-[260px] w-full" />
                    ) : attendance.error ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            {attendance.error}
                        </p>
                    ) : !hasAttendance ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            No processed attendance for this month.
                        </p>
                    ) : (
                        <ChartContainer
                            config={attendanceStatusConfig}
                            className="mx-auto aspect-square h-[260px]"
                        >
                            <PieChart>
                                <Pie
                                    data={statusData}
                                    dataKey="value"
                                    nameKey="name"
                                    innerRadius={60}
                                    outerRadius={95}
                                    paddingAngle={2}
                                    strokeWidth={2}
                                >
                                    {statusData.map((entry) => (
                                        <Cell
                                            key={entry.name}
                                            fill={entry.fill}
                                        />
                                    ))}
                                </Pie>
                                <ChartTooltip
                                    content={<ChartTooltipContent nameKey="name" hideLabel />}
                                />
                            </PieChart>
                        </ChartContainer>
                    )}
                </CardContent>
            </Card>

            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="border-b">
                    <CardTitle className="flex items-center gap-2 text-base font-bold">
                        <IconClock className="size-4 text-primary" />
                        Daily OT &amp; Late — {period}
                    </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                    {attendance.isLoading ? (
                        <Skeleton className="h-[260px] w-full" />
                    ) : attendance.error ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            {attendance.error}
                        </p>
                    ) : dailyData.length === 0 ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            No daily records for this month.
                        </p>
                    ) : (
                        <ChartContainer
                            config={dailyTrendConfig}
                            className="aspect-auto h-[260px] w-full"
                        >
                            <BarChart data={dailyData}>
                                <CartesianGrid vertical={false} />
                                <XAxis
                                    dataKey="day"
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={8}
                                />
                                <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    width={32}
                                />
                                <ChartTooltip
                                    content={<ChartTooltipContent />}
                                />
                                <Bar dataKey="ot" fill="#f59e0b" radius={4} />
                                <Bar dataKey="late" fill="#ef4444" radius={4} />
                            </BarChart>
                        </ChartContainer>
                    )}
                </CardContent>
            </Card>

            <Card className="border-none shadow-sm shadow-black/5 lg:col-span-2">
                <CardHeader className="border-b">
                    <CardTitle className="flex items-center gap-2 text-base font-bold">
                        <IconBuildingBank className="size-4 text-primary" />
                        Salary Breakdown — {period}
                    </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                    {payroll.isLoading ? (
                        <Skeleton className="h-[260px] w-full" />
                    ) : payroll.error ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            {payroll.error}
                        </p>
                    ) : salaryData.length === 0 ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            Payroll has not been processed for this month.
                        </p>
                    ) : (
                        <ChartContainer
                            config={salaryChartConfig}
                            className="aspect-auto h-[280px] w-full"
                        >
                            <BarChart data={salaryData} margin={{ left: 8, right: 16 }}>
                                <CartesianGrid vertical={false} />
                                <XAxis
                                    dataKey="name"
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={8}
                                />
                                <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    width={48}
                                    tickFormatter={(value) =>
                                        `৳${Math.round(Number(value) / 1000)}k`
                                    }
                                />
                                <ChartTooltip
                                    content={
                                        <ChartTooltipContent
                                            nameKey="name"
                                            formatter={(value) => money(Number(value))}
                                        />
                                    }
                                />
                                <Bar dataKey="value" radius={6}>
                                    {salaryData.map((entry) => (
                                        <Cell key={entry.name} fill={entry.color} />
                                    ))}
                                </Bar>
                            </BarChart>
                        </ChartContainer>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}

const yearlyAttendanceConfig = {
    present: { label: "Present", color: "#10b981" },
    absent: { label: "Absent", color: "#ef4444" },
    weekend: { label: "Weekend", color: "#94a3b8" },
    holiday: { label: "Holiday", color: "#3b82f6" },
} satisfies ChartConfig

const yearlyOtConfig = {
    ot: { label: "OT hours", color: "#f59e0b" },
} satisfies ChartConfig

const yearlySalaryConfig = {
    earnings: { label: "Earnings", color: "#10b981" },
    deduction: { label: "Deduction", color: "#ef4444" },
    net: { label: "Net Salary", color: "#0ea5e9" },
} satisfies ChartConfig

function ChartsYearPanel({
    companyEntityId,
    employeeEntityId,
    employeeCode,
    year,
}: MonthlyPanelProps) {
    const attendance = useEmployeeAttendance(companyEntityId, employeeCode, year, "all")
    const payroll = useEmployeePayrollYear(companyEntityId, employeeEntityId, year)

    const monthly = React.useMemo(() => {
        if (!attendance.data) return []
        return aggregateAttendanceByMonth(attendance.data.attendanceRecords, year).map((row) => ({
            month: row.label,
            present: row.present,
            absent: row.absent,
            weekend: row.weekend,
            holiday: row.holiday,
            ot: Math.round(row.otHours * 100) / 100,
        }))
    }, [attendance.data, year])

    const salaryMonthly = React.useMemo(() => {
        if (payroll.data.length === 0) return []
        const byMonth = new Map(payroll.data.map((entry) => [entry.month, entry.payroll]))
        return Array.from({ length: 12 }, (_, index) => {
            const payrollEntry = byMonth.get(index + 1)
            return {
                month: format(new Date(year, index, 1), "MMM"),
                earnings: payrollEntry?.totalEarnings ?? 0,
                deduction: payrollEntry?.totalDeduction ?? 0,
                net: payrollEntry?.netSalary ?? 0,
            }
        })
    }, [payroll.data, year])

    if (attendance.isLoading && payroll.isLoading) {
        return <PanelSkeleton tiles={4} />
    }

    const hasAttendance = Boolean(
        attendance.data && attendance.data.attendanceRecords.length > 0,
    )

    return (
        <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-none shadow-sm shadow-black/5 lg:col-span-2">
                <CardHeader className="border-b">
                    <CardTitle className="flex items-center gap-2 text-base font-bold">
                        <IconCalendarCheck className="size-4 text-primary" />
                        Monthly Attendance — {year}
                    </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                    {attendance.isLoading ? (
                        <Skeleton className="h-[300px] w-full" />
                    ) : attendance.error ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            {attendance.error}
                        </p>
                    ) : !hasAttendance ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            No processed attendance for this year.
                        </p>
                    ) : (
                        <ChartContainer
                            config={yearlyAttendanceConfig}
                            className="aspect-auto h-[300px] w-full"
                        >
                            <BarChart data={monthly} margin={{ left: 8, right: 16 }}>
                                <CartesianGrid vertical={false} />
                                <XAxis
                                    dataKey="month"
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={8}
                                />
                                <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    width={32}
                                    allowDecimals={false}
                                />
                                <ChartTooltip content={<ChartTooltipContent />} />
                                <Bar dataKey="present" fill="#10b981" radius={[3, 3, 0, 0]} />
                                <Bar dataKey="absent" fill="#ef4444" radius={[3, 3, 0, 0]} />
                                <Bar dataKey="weekend" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                                <Bar dataKey="holiday" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                            </BarChart>
                        </ChartContainer>
                    )}
                </CardContent>
            </Card>

            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="border-b">
                    <CardTitle className="flex items-center gap-2 text-base font-bold">
                        <IconClock className="size-4 text-primary" />
                        Monthly OT — {year}
                    </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                    {attendance.isLoading ? (
                        <Skeleton className="h-[260px] w-full" />
                    ) : attendance.error ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            {attendance.error}
                        </p>
                    ) : !hasAttendance ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            No processed attendance for this year.
                        </p>
                    ) : (
                        <ChartContainer
                            config={yearlyOtConfig}
                            className="aspect-auto h-[260px] w-full"
                        >
                            <BarChart data={monthly} margin={{ left: 8, right: 16 }}>
                                <CartesianGrid vertical={false} />
                                <XAxis
                                    dataKey="month"
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={8}
                                />
                                <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    width={32}
                                />
                                <ChartTooltip content={<ChartTooltipContent />} />
                                <Bar dataKey="ot" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                            </BarChart>
                        </ChartContainer>
                    )}
                </CardContent>
            </Card>

            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="border-b">
                    <CardTitle className="flex items-center gap-2 text-base font-bold">
                        <IconBuildingBank className="size-4 text-primary" />
                        Monthly Salary — {year}
                    </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                    {payroll.isLoading ? (
                        <Skeleton className="h-[260px] w-full" />
                    ) : payroll.error ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            {payroll.error}
                        </p>
                    ) : salaryMonthly.length === 0 ? (
                        <p className="py-16 text-center text-xs text-muted-foreground">
                            Payroll has not been processed for this year.
                        </p>
                    ) : (
                        <ChartContainer
                            config={yearlySalaryConfig}
                            className="aspect-auto h-[260px] w-full"
                        >
                            <BarChart data={salaryMonthly} margin={{ left: 8, right: 16 }}>
                                <CartesianGrid vertical={false} />
                                <XAxis
                                    dataKey="month"
                                    tickLine={false}
                                    axisLine={false}
                                    tickMargin={8}
                                />
                                <YAxis
                                    tickLine={false}
                                    axisLine={false}
                                    width={48}
                                    tickFormatter={(value) =>
                                        `৳${Math.round(Number(value) / 1000)}k`
                                    }
                                />
                                <ChartTooltip
                                    content={
                                        <ChartTooltipContent
                                            formatter={(value) => money(Number(value))}
                                        />
                                    }
                                />
                                <Bar dataKey="earnings" fill="#10b981" radius={[3, 3, 0, 0]} />
                                <Bar dataKey="deduction" fill="#ef4444" radius={[3, 3, 0, 0]} />
                                <Bar dataKey="net" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
                            </BarChart>
                        </ChartContainer>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
