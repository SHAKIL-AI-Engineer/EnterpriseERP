"use client"

import * as React from "react"
import { format } from "date-fns"
import {
    IconBeach,
    IconCalendarEvent,
    IconTrendingUp,
} from "@tabler/icons-react"

import { payrollService } from "@/lib/services/payroll"
import type { SalaryIncrementDto } from "@/lib/services/payroll-types"
import {
    leaveService,
    type BackendLeaveApplicationListItem,
    type BackendLeaveBalance,
} from "@/lib/services/leave"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { NativeSelect } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"
import {
    PanelMessage,
    PanelSkeleton,
    StatTile,
} from "@/components/hr/employee-monthly-summary"

function money(value?: number | null) {
    return `৳ ${(value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`
}

function formatDate(value?: string | null) {
    if (!value) return "—"
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : format(date, "dd MMM yyyy")
}

function days(value?: number | null) {
    return `${(value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}d`
}

function statusBadgeClass(status: string) {
    switch (status.toLowerCase()) {
        case "approved":
        case "paid":
            return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
        case "pending":
            return "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
        case "rejected":
            return "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
        case "cancelled":
            return "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300"
        default:
            return "border-border bg-muted/40 text-foreground"
    }
}

function useEmployeeIncrements(
    companyEntityId: string | undefined,
    employeeEntityId: string | undefined,
) {
    const [data, setData] = React.useState<SalaryIncrementDto[]>([])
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

        payrollService
            .getSalaryIncrements({ companyId: companyEntityId, employeeId: employeeEntityId })
            .then((rows) => {
                if (cancelled) return
                setData(
                    [...rows].sort(
                        (a, b) =>
                            new Date(b.effectiveFrom).getTime() -
                            new Date(a.effectiveFrom).getTime(),
                    ),
                )
            })
            .catch((err: unknown) => {
                if (!cancelled) {
                    setData([])
                    setError(err instanceof Error ? err.message : "Failed to load increments")
                }
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false)
            })

        return () => {
            cancelled = true
        }
    }, [companyEntityId, employeeEntityId])

    return { data, isLoading, error }
}

export function EmployeeIncrementPanel({
    companyEntityId,
    employeeEntityId,
}: {
    companyEntityId?: string
    employeeEntityId?: string
}) {
    const { data, isLoading, error } = useEmployeeIncrements(
        companyEntityId,
        employeeEntityId,
    )

    if (isLoading) return <PanelSkeleton tiles={4} />
    if (error) {
        return <PanelMessage title="Unable to load increments" description={error} />
    }
    if (data.length === 0) {
        return (
            <PanelMessage
                title="No salary increments"
                description="Salary increment requests for this employee will appear here once they are created."
            />
        )
    }

    const approved = data.filter((row) => row.status?.toLowerCase() === "approved")
    const pending = data.filter((row) => row.status?.toLowerCase() === "pending")
    const totalApproved = approved.reduce(
        (sum, row) => sum + Number(row.incrementAmount || 0),
        0,
    )
    const latest = data[0]
    const latestPercentage =
        latest.incrementPercentage ||
        (latest.oldGrossSalary > 0
            ? (latest.incrementAmount / latest.oldGrossSalary) * 100
            : 0)

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <StatTile label="Total Increments" value={data.length} />
                <StatTile label="Approved" value={approved.length} tone="success" />
                <StatTile label="Pending" value={pending.length} tone="warning" />
                <StatTile label="Total Approved Amount" value={money(totalApproved)} tone="info" />
            </div>

            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-lg font-bold">
                            <IconTrendingUp className="size-4 text-primary" />
                            Increment History
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Salary revisions recorded for this employee
                        </p>
                    </div>
                    {latest && (
                        <Badge variant="outline" className="font-normal">
                            Latest gross {money(latest.newGrossSalary)}
                            {latestPercentage > 0
                                ? ` · +${latestPercentage.toFixed(1)}%`
                                : ""}
                        </Badge>
                    )}
                </CardHeader>
                <CardContent className="pt-0">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="bg-muted/50">
                                <tr className="border-b">
                                    <th className="px-4 py-3 text-left font-medium text-muted-foreground">Effective From</th>
                                    <th className="px-4 py-3 text-right font-medium text-muted-foreground">Old Gross</th>
                                    <th className="px-4 py-3 text-right font-medium text-muted-foreground">Increment</th>
                                    <th className="px-4 py-3 text-center font-medium text-muted-foreground">%</th>
                                    <th className="px-4 py-3 text-right font-medium text-muted-foreground">New Gross</th>
                                    <th className="px-4 py-3 text-center font-medium text-muted-foreground">Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.map((row) => {
                                    const percentage =
                                        row.incrementPercentage ||
                                        (row.oldGrossSalary > 0
                                            ? (row.incrementAmount / row.oldGrossSalary) * 100
                                            : 0)
                                    return (
                                        <tr
                                            key={row.id}
                                            className="border-b last:border-0 transition-colors hover:bg-muted/50"
                                        >
                                            <td className="px-4 py-2.5 font-medium">
                                                {formatDate(row.effectiveFrom)}
                                            </td>
                                            <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {money(row.oldGrossSalary)}
                                            </td>
                                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                                                +{money(row.incrementAmount)}
                                            </td>
                                            <td className="px-4 py-2.5 text-center tabular-nums text-muted-foreground">
                                                {percentage > 0 ? `${percentage.toFixed(1)}%` : "—"}
                                            </td>
                                            <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                                                {money(row.newGrossSalary)}
                                            </td>
                                            <td className="px-4 py-2.5 text-center">
                                                <Badge
                                                    variant="outline"
                                                    className={cn(
                                                        "text-xs font-normal capitalize",
                                                        statusBadgeClass(row.status),
                                                    )}
                                                >
                                                    {row.status || "—"}
                                                </Badge>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}

function useEmployeeLeaveBalances(
    companyEntityId: string | undefined,
    employeeEntityId: string | undefined,
    year: number,
) {
    const [data, setData] = React.useState<BackendLeaveBalance[]>([])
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

        leaveService
            .getEmployeeBalances(employeeEntityId, {
                companyId: companyEntityId,
                year,
            })
            .then((rows) => {
                if (!cancelled) setData(rows ?? [])
            })
            .catch((err: unknown) => {
                if (!cancelled) {
                    setData([])
                    setError(err instanceof Error ? err.message : "Failed to load leave balances")
                }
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

function useEmployeeLeaveApplications(
    companyEntityId: string | undefined,
    employeeEntityId: string | undefined,
) {
    const [data, setData] = React.useState<BackendLeaveApplicationListItem[]>([])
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

        leaveService
            .listLeaveApplicationsPage(companyEntityId, {
                getAll: true,
                employeeId: employeeEntityId,
            })
            .then((result) => {
                if (cancelled) return
                setData(
                    [...(result.items ?? [])].sort(
                        (a, b) =>
                            new Date(b.appliedAt).getTime() -
                            new Date(a.appliedAt).getTime(),
                    ),
                )
            })
            .catch((err: unknown) => {
                if (!cancelled) {
                    setData([])
                    setError(err instanceof Error ? err.message : "Failed to load leave applications")
                }
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false)
            })

        return () => {
            cancelled = true
        }
    }, [companyEntityId, employeeEntityId])

    return { data, isLoading, error }
}

export function EmployeeLeavePanel({
    companyEntityId,
    employeeEntityId,
}: {
    companyEntityId?: string
    employeeEntityId?: string
}) {
    const currentYear = new Date().getFullYear()
    const [year, setYear] = React.useState(currentYear)
    const balances = useEmployeeLeaveBalances(companyEntityId, employeeEntityId, year)
    const applications = useEmployeeLeaveApplications(companyEntityId, employeeEntityId)

    const yearOptions = React.useMemo(() => {
        const years: number[] = []
        for (let value = currentYear; value >= currentYear - 6; value -= 1) {
            years.push(value)
        }
        return years
    }, [currentYear])

    const totals = React.useMemo(
        () =>
            balances.data.reduce(
                (acc, row) => ({
                    entitled: acc.entitled + Number(row.entitledDays || 0),
                    accrued: acc.accrued + Number(row.accruedDays || 0),
                    used: acc.used + Number(row.usedDays || 0),
                    pending: acc.pending + Number(row.pendingDays || 0),
                    balance: acc.balance + Number(row.balanceDays || 0),
                }),
                { entitled: 0, accrued: 0, used: 0, pending: 0, balance: 0 },
            ),
        [balances.data],
    )

    const pendingApplications = applications.data.filter(
        (row) => row.status?.toLowerCase() === "pending",
    ).length

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 flex-1">
                    <StatTile label="Total Balance" value={days(totals.balance)} tone="info" />
                    <StatTile label="Used" value={days(totals.used)} tone="danger" />
                    <StatTile label="Pending" value={days(totals.pending)} tone="warning" />
                    <StatTile label="Applications" value={applications.data.length} />
                </div>
                <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                        Balance Year
                    </span>
                    <NativeSelect
                        value={String(year)}
                        onChange={(event) => setYear(Number(event.target.value))}
                        className="h-9 w-[140px] bg-background"
                        aria-label="Leave balance year"
                    >
                        {yearOptions.map((option) => (
                            <option key={option} value={option}>
                                {option}
                            </option>
                        ))}
                    </NativeSelect>
                </div>
            </div>

            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-lg font-bold">
                            <IconBeach className="size-4 text-primary" />
                            Leave Balance — {year}
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Entitlement, accrual and usage by leave type
                        </p>
                    </div>
                    <Badge variant="outline" className="font-normal">
                        {balances.data.length} leave type(s)
                    </Badge>
                </CardHeader>
                <CardContent className="pt-0">
                    {balances.isLoading ? (
                        <div className="space-y-2 py-4">
                            {Array.from({ length: 4 }).map((_, index) => (
                                <Skeleton key={index} className="h-9 w-full" />
                            ))}
                        </div>
                    ) : balances.error ? (
                        <p className="py-12 text-center text-xs text-muted-foreground">
                            {balances.error}
                        </p>
                    ) : balances.data.length === 0 ? (
                        <p className="py-12 text-center text-xs text-muted-foreground">
                            No leave balance generated for {year}.
                        </p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50">
                                    <tr className="border-b">
                                        <th className="px-4 py-3 text-left font-medium text-muted-foreground">Leave Type</th>
                                        <th className="px-4 py-3 text-right font-medium text-muted-foreground">Entitled</th>
                                        <th className="px-4 py-3 text-right font-medium text-muted-foreground">Accrued</th>
                                        <th className="px-4 py-3 text-right font-medium text-muted-foreground">Used</th>
                                        <th className="px-4 py-3 text-right font-medium text-muted-foreground">Pending</th>
                                        <th className="px-4 py-3 text-right font-medium text-muted-foreground">Balance</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {balances.data.map((row) => (
                                        <tr
                                            key={row.id}
                                            className="border-b last:border-0 transition-colors hover:bg-muted/50"
                                        >
                                            <td className="px-4 py-2.5 font-medium">
                                                {row.leaveName || row.leaveCode || "Leave"}
                                            </td>
                                            <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {days(row.entitledDays)}
                                            </td>
                                            <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                                                {days(row.accruedDays)}
                                            </td>
                                            <td className="px-4 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400">
                                                {days(row.usedDays)}
                                            </td>
                                            <td className="px-4 py-2.5 text-right tabular-nums text-amber-600 dark:text-amber-400">
                                                {days(row.pendingDays)}
                                            </td>
                                            <td className="px-4 py-2.5 text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                                                {days(row.balanceDays)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr className="border-t bg-muted/50 font-semibold">
                                        <td className="px-4 py-3">Total</td>
                                        <td className="px-4 py-3 text-right tabular-nums">{days(totals.entitled)}</td>
                                        <td className="px-4 py-3 text-right tabular-nums">{days(totals.accrued)}</td>
                                        <td className="px-4 py-3 text-right tabular-nums">{days(totals.used)}</td>
                                        <td className="px-4 py-3 text-right tabular-nums">{days(totals.pending)}</td>
                                        <td className="px-4 py-3 text-right tabular-nums">{days(totals.balance)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card className="border-none shadow-sm shadow-black/5">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-lg font-bold">
                            <IconCalendarEvent className="size-4 text-primary" />
                            Leave Applications
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                            All leave requests submitted by this employee
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        {pendingApplications > 0 && (
                            <Badge variant="outline" className={cn("font-normal", statusBadgeClass("pending"))}>
                                {pendingApplications} pending
                            </Badge>
                        )}
                        <Badge variant="outline" className="font-normal">
                            {applications.data.length} record(s)
                        </Badge>
                    </div>
                </CardHeader>
                <CardContent className="pt-0">
                    {applications.isLoading ? (
                        <div className="space-y-2 py-4">
                            {Array.from({ length: 5 }).map((_, index) => (
                                <Skeleton key={index} className="h-9 w-full" />
                            ))}
                        </div>
                    ) : applications.error ? (
                        <p className="py-12 text-center text-xs text-muted-foreground">
                            {applications.error}
                        </p>
                    ) : applications.data.length === 0 ? (
                        <p className="py-12 text-center text-xs text-muted-foreground">
                            No leave applications found for this employee.
                        </p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50">
                                    <tr className="border-b">
                                        <th className="px-4 py-3 text-left font-medium text-muted-foreground">Leave Type</th>
                                        <th className="px-4 py-3 text-left font-medium text-muted-foreground">From</th>
                                        <th className="px-4 py-3 text-left font-medium text-muted-foreground">To</th>
                                        <th className="px-4 py-3 text-center font-medium text-muted-foreground">Days</th>
                                        <th className="px-4 py-3 text-center font-medium text-muted-foreground">Status</th>
                                        <th className="px-4 py-3 text-left font-medium text-muted-foreground">Applied</th>
                                        <th className="px-4 py-3 text-left font-medium text-muted-foreground">Reason</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {applications.data.map((row) => (
                                        <tr
                                            key={row.id}
                                            className="border-b last:border-0 transition-colors hover:bg-muted/50"
                                        >
                                            <td className="px-4 py-2.5 font-medium">
                                                {row.leaveTypeName || row.leaveCode || "Leave"}
                                                {row.isHalfDay && (
                                                    <span className="ml-1 text-[10px] text-muted-foreground">
                                                        (half)
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-2.5 text-muted-foreground">
                                                {formatDate(row.fromDate)}
                                            </td>
                                            <td className="px-4 py-2.5 text-muted-foreground">
                                                {formatDate(row.toDate)}
                                            </td>
                                            <td className="px-4 py-2.5 text-center tabular-nums">
                                                {row.totalDays}
                                            </td>
                                            <td className="px-4 py-2.5 text-center">
                                                <Badge
                                                    variant="outline"
                                                    className={cn(
                                                        "text-xs font-normal capitalize",
                                                        statusBadgeClass(row.status),
                                                    )}
                                                >
                                                    {row.status}
                                                </Badge>
                                            </td>
                                            <td className="px-4 py-2.5 text-xs text-muted-foreground">
                                                {formatDate(row.appliedAt)}
                                            </td>
                                            <td className="max-w-[220px] truncate px-4 py-2.5 text-xs text-muted-foreground">
                                                {row.reason || "—"}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
