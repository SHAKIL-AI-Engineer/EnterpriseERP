"use client"

import * as React from "react"
import {
    IconSearch,
    IconLoader,
    IconFileSpreadsheet,
    IconCalendar,
    IconBuildingBank,
    IconEye,
    IconUser,
    IconCreditCard,
    IconFilter,
    IconCash,
    IconClockHour4,
} from "@tabler/icons-react"
import { ChevronDown } from "lucide-react"
import Link from "next/link"
import { toast } from "sonner"
import type { ColumnDef } from "@tanstack/react-table"
import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { NativeSelect } from "@/components/ui/native-select"
import { Label } from "@/components/ui/label"
import { TableCell, TableRow } from "@/components/ui/table"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { payrollService, type MonthlySalarySheet } from "@/lib/services/payroll"
import { organogramService } from "@/lib/services/organogram"
import { ManagementLegacyCompanySelect } from "@/components/hr/management-legacy-company-select"
import { getHttpErrorMessage } from "@/lib/api-response"
import { cn } from "@/lib/utils"
import { REPORT_YEARS } from "@/lib/report-periods"

const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
].map((label, i) => ({ label, value: i + 1 }))

const CURRENT_YEAR = new Date().getFullYear()
const YEARS = REPORT_YEARS

type Department = { id: number | string; nameEn: string }
type Row = MonthlySalarySheet

const amount = (n: number | null | undefined) =>
    (n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qty = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })
const taka = (n: number) => `৳${amount(n)}`

const payableDays = (r: Row) => (r.presentDays || 0) + (r.weekendDays || 0) + (r.holidays || 0) + (r.leaveDays || 0)
const wagesPayable = (r: Row) => (r.totalEarning || 0) - (r.otAmount || 0)

type Tone = "default" | "muted" | "negative" | "positive" | "strong"
const TONE_CLASS: Record<Tone, string> = {
    default: "",
    muted: "text-muted-foreground",
    negative: "text-rose-600 dark:text-rose-400",
    positive: "text-emerald-600 dark:text-emerald-400",
    strong: "font-semibold",
}

/** Numeric column: right-aligned, tabular figures, zero shown muted. */
function numberColumn(
    id: string,
    header: string,
    value: (r: Row) => number,
    opts: { decimals?: boolean; tone?: Tone; width?: string } = {},
): ColumnDef<Row> {
    const { decimals = true, tone = "default", width = "min-w-[92px]" } = opts
    return {
        id,
        accessorFn: value,
        header: () => <div className="text-right">{header}</div>,
        meta: { align: "right", headerClassName: width },
        cell: ({ row }) => {
            const v = value(row.original)
            return (
                <span className={cn("text-xs tabular-nums", v === 0 ? "text-muted-foreground/60" : TONE_CLASS[tone])}>
                    {decimals ? amount(v) : qty(v)}
                </span>
            )
        },
    }
}

const group = (header: string, columns: ColumnDef<Row>[]): ColumnDef<Row> => ({
    id: `group-${header.toLowerCase().replace(/\s+/g, "-")}`,
    header: () => <div className="text-center text-[11px] uppercase tracking-wider">{header}</div>,
    meta: { headerClassName: "border-x border-border/70 bg-muted text-center" },
    columns,
})

const COLUMNS: ColumnDef<Row>[] = [
    {
        id: "sl",
        header: () => <div className="text-center">SL</div>,
        meta: { align: "center" },
        cell: ({ row }) => <span className="text-xs text-muted-foreground tabular-nums">{row.index + 1}</span>,
    },
    group("Employee", [
        {
            accessorKey: "employeeName",
            header: "Name / ID",
            meta: { headerClassName: "min-w-[190px]" },
            cell: ({ row }) => (
                <div className="flex flex-col leading-tight">
                    <span className="text-xs font-medium whitespace-nowrap">{row.original.employeeName}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{row.original.employeeId}</span>
                </div>
            ),
        },
        {
            id: "designation",
            accessorFn: (r) => r.designation,
            header: "Designation / Joined",
            meta: { headerClassName: "min-w-[150px]" },
            cell: ({ row }) => (
                <div className="flex flex-col leading-tight">
                    <span className="text-xs">{row.original.designation || "—"}</span>
                    <span className="text-[11px] text-muted-foreground">
                        {row.original.joinedDate
                            ? new Date(row.original.joinedDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
                            : "—"}
                    </span>
                </div>
            ),
        },
    ]),
    group("Attendance (days)", [
        numberColumn("totalDays", "Month", (r) => r.totalDays, { decimals: false, width: "min-w-[64px]" }),
        numberColumn("weekendDays", "Weekly off", (r) => r.weekendDays, { decimals: false, width: "min-w-[64px]" }),
        numberColumn("leaveDays", "Leave", (r) => r.leaveDays, { decimals: false, width: "min-w-[64px]" }),
        numberColumn("absentDays", "Absent", (r) => r.absentDays, { decimals: false, tone: "negative", width: "min-w-[64px]" }),
        numberColumn("payableDays", "Payable", payableDays, { decimals: false, tone: "strong", width: "min-w-[64px]" }),
    ]),
    group("Salary structure", [
        numberColumn("basicSalary", "Basic", (r) => r.basicSalary),
        numberColumn("houseRent", "House rent", (r) => r.houseRent),
        numberColumn("medicalAllowance", "Medical", (r) => r.medicalAllowance),
        numberColumn("foodAllowance", "Food", (r) => r.foodAllowance),
        numberColumn("conveyance", "Conveyance", (r) => r.conveyance),
        numberColumn("grossSalary", "Gross", (r) => r.grossSalary, { tone: "strong", width: "min-w-[100px]" }),
    ]),
    group("Earnings", [
        numberColumn("wagesPayable", "Wages payable", wagesPayable, { width: "min-w-[100px]" }),
        numberColumn("otHours", "OT hours", (r) => r.otHours, { decimals: false, width: "min-w-[64px]" }),
        numberColumn("otRate", "OT rate", (r) => r.otRate, { tone: "muted", width: "min-w-[72px]" }),
        numberColumn("otAmount", "OT pay", (r) => r.otAmount, { tone: "positive" }),
        numberColumn("attendanceBonus", "Att. bonus", (r) => r.attendanceBonus, { tone: "positive" }),
        numberColumn("totalEarning", "Total", (r) => r.totalEarning, { tone: "strong", width: "min-w-[100px]" }),
    ]),
    group("Deductions", [
        numberColumn("absentDeduction", "Absent", (r) => r.absentDeduction, { tone: "negative" }),
        numberColumn("totalDeduction", "Total", (r) => r.totalDeduction, { tone: "negative" }),
    ]),
    {
        id: "netPayable",
        accessorFn: (r) => r.netPayable,
        header: () => <div className="text-right">Net payable</div>,
        meta: { align: "right", headerClassName: "min-w-[110px]", className: "bg-emerald-500/5" },
        cell: ({ row }) => (
            <span className="text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {amount(row.original.netPayable)}
            </span>
        ),
    },
    {
        accessorKey: "bankAccountNo",
        header: "Account no.",
        meta: { headerClassName: "min-w-[130px]" },
        cell: ({ row }) => <span className="font-mono text-[11px]">{row.original.bankAccountNo || "—"}</span>,
    },
    {
        id: "actions",
        header: () => <div className="text-center">Payslip</div>,
        meta: { align: "center" },
        cell: ({ row }) => (
            <Link href={`/management/payroll/payslip/${row.original.periodId}/${row.original.employeeGuid}`}>
                <Button size="icon" variant="ghost" className="h-7 w-7" title="View payslip">
                    <IconEye className="size-3.5" />
                </Button>
            </Link>
        ),
    },
]

/** Leaf column order for the totals footer: which columns get a total, and how it is formatted. */
const FOOTER: { id: string; total?: (r: Row) => number; decimals?: boolean; tone?: Tone }[] = [
    { id: "sl" }, { id: "employeeName" }, { id: "designation" },
    { id: "totalDays" }, { id: "weekendDays" }, { id: "leaveDays" },
    { id: "absentDays", total: (r) => r.absentDays, decimals: false, tone: "negative" },
    { id: "payableDays", total: payableDays, decimals: false },
    { id: "basicSalary", total: (r) => r.basicSalary },
    { id: "houseRent", total: (r) => r.houseRent },
    { id: "medicalAllowance", total: (r) => r.medicalAllowance },
    { id: "foodAllowance", total: (r) => r.foodAllowance },
    { id: "conveyance", total: (r) => r.conveyance },
    { id: "grossSalary", total: (r) => r.grossSalary },
    { id: "wagesPayable", total: wagesPayable },
    { id: "otHours", total: (r) => r.otHours, decimals: false },
    { id: "otRate" },
    { id: "otAmount", total: (r) => r.otAmount, tone: "positive" },
    { id: "attendanceBonus", total: (r) => r.attendanceBonus, tone: "positive" },
    { id: "totalEarning", total: (r) => r.totalEarning },
    { id: "absentDeduction", total: (r) => r.absentDeduction, tone: "negative" },
    { id: "totalDeduction", total: (r) => r.totalDeduction, tone: "negative" },
    { id: "netPayable", total: (r) => r.netPayable, tone: "positive" },
    { id: "bankAccountNo" }, { id: "actions" },
]

export default function SalarySheetPage() {
    const [year, setYear] = React.useState(CURRENT_YEAR)
    const [month, setMonth] = React.useState(new Date().getMonth() + 1)
    const [selectedCompanyId, setSelectedCompanyId] = React.useState<string>("all")
    const [departmentId, setDepartmentId] = React.useState("all")
    const [searchTerm, setSearchTerm] = React.useState("")

    const [isLoading, setIsLoading] = React.useState(false)
    const [exporting, setExporting] = React.useState<"master" | "salary" | null>(null)
    const [records, setRecords] = React.useState<Row[]>([])
    const [departments, setDepartments] = React.useState<Department[]>([])
    const [loadedPeriod, setLoadedPeriod] = React.useState<string | null>(null)

    const filterParams = () => ({
        year,
        month,
        companyId: selectedCompanyId === "all" ? undefined : parseInt(selectedCompanyId),
        departmentId: departmentId === "all" ? undefined : parseInt(departmentId),
        searchTerm: searchTerm.trim() || undefined,
    })

    async function handleSearch() {
        setIsLoading(true)
        try {
            const data = await payrollService.getMonthlySheet(filterParams())
            setRecords(data)
            setLoadedPeriod(`${MONTHS[month - 1]?.label} ${year}`)
        } catch (error) {
            toast.error(getHttpErrorMessage(error, "Failed to load salary sheet. Check that the backend is running."))
        } finally {
            setIsLoading(false)
        }
    }

    React.useEffect(() => {
        handleSearch()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    React.useEffect(() => {
        const load = selectedCompanyId !== "all"
            ? organogramService.getDepartments({ companyId: parseInt(selectedCompanyId) })
            : organogramService.getDepartments()
        load.then((d) => setDepartments(d as Department[])).catch(() => setDepartments([]))
    }, [selectedCompanyId])

    const handleExport = async (exportType: "master" | "salary") => {
        const label = exportType === "master" ? "Master sheet" : "Salary sheet"
        setExporting(exportType)
        try {
            await payrollService.exportPaySlips({ ...filterParams(), exportType })
            toast.success(`${label} downloaded`)
        } catch (error) {
            toast.error(getHttpErrorMessage(error, `Failed to export ${label.toLowerCase()}`))
        } finally {
            setExporting(null)
        }
    }

    const totals = React.useMemo(() => {
        const sum = (f: (r: Row) => number) => records.reduce((s, r) => s + (f(r) || 0), 0)
        return {
            gross: sum((r) => r.grossSalary),
            ot: sum((r) => r.otAmount),
            deductions: sum((r) => r.totalDeduction),
            net: sum((r) => r.netPayable),
            byColumn: Object.fromEntries(FOOTER.filter((c) => c.total).map((c) => [c.id, sum(c.total!)])),
        }
    }, [records])

    const footer = records.length > 0 ? (
        <TableRow>
            <TableCell colSpan={3} className="text-xs">
                Total <span className="font-normal text-muted-foreground">· {records.length} employees</span>
            </TableCell>
            {FOOTER.slice(3).map((c) => (
                <TableCell key={c.id} className={cn("text-right text-xs tabular-nums", c.tone && TONE_CLASS[c.tone])}>
                    {c.total ? (c.decimals === false ? qty(totals.byColumn[c.id]) : amount(totals.byColumn[c.id])) : ""}
                </TableCell>
            ))}
        </TableRow>
    ) : undefined

    return (
        <div className="flex flex-col gap-6 py-6 animate-in fade-in duration-500">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Salary Sheet</h1>
                    <p className="text-muted-foreground text-sm">Monthly payroll by employee, with totals</p>
                </div>
                <div className="flex gap-2">
                    <Link href="/management/payroll/bank-sheet">
                        <Button variant="outline" className="gap-2">
                            <IconBuildingBank className="size-4" />
                            Bank Sheet
                        </Button>
                    </Link>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button disabled={isLoading || records.length === 0 || exporting !== null} className="gap-2">
                                {exporting ? <IconLoader className="size-4 animate-spin" /> : <IconFileSpreadsheet className="size-4" />}
                                {exporting ? "Exporting..." : "Export Excel"}
                                <ChevronDown className="size-4 opacity-70" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-72">
                            <DropdownMenuLabel className="text-xs text-muted-foreground">
                                Uses the filters below · totals row included
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => handleExport("salary")} className="flex-col items-start gap-0.5 py-2 cursor-pointer">
                                <span className="font-medium">Salary sheet</span>
                                <span className="text-xs text-muted-foreground">The columns on this page, with a signature column</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleExport("master")} className="flex-col items-start gap-0.5 py-2 cursor-pointer">
                                <span className="font-medium">Master sheet</span>
                                <span className="text-xs text-muted-foreground">Adds department, section, line, every allowance and deduction, and bank details</span>
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            {loadedPeriod && (
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 px-6">
                    <KPICard title="Employees" value={records.length.toLocaleString()} hint={loadedPeriod} icon={IconUser} />
                    <KPICard title="Gross salary" value={taka(totals.gross)} icon={IconCash} />
                    <KPICard title="Overtime" value={taka(totals.ot)} icon={IconClockHour4} tone="emerald" />
                    <KPICard title="Deductions" value={taka(totals.deductions)} icon={IconCreditCard} tone="rose" />
                    <KPICard title="Net payable" value={taka(totals.net)} icon={IconBuildingBank} tone="emerald" strong />
                </div>
            )}

            <div className="px-6">
                <Card className="shadow-none">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base font-semibold flex items-center gap-2">
                            <IconFilter className="size-4 opacity-70" />
                            Filters
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
                            <div className="space-y-1.5">
                                <Label className="text-xs text-muted-foreground">Month</Label>
                                <NativeSelect value={month} onChange={(e) => setMonth(parseInt(e.target.value))}>
                                    {MONTHS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                                </NativeSelect>
                            </div>
                            <div className="space-y-1.5">
                                <Label className="text-xs text-muted-foreground">Year</Label>
                                <NativeSelect value={year} onChange={(e) => setYear(parseInt(e.target.value))}>
                                    {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
                                </NativeSelect>
                            </div>
                            <div className="space-y-1.5">
                                <Label className="text-xs text-muted-foreground">Company</Label>
                                <ManagementLegacyCompanySelect value={selectedCompanyId} onChange={setSelectedCompanyId} />
                            </div>
                            <div className="space-y-1.5">
                                <Label className="text-xs text-muted-foreground">Department</Label>
                                <NativeSelect value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                                    <option value="all">All departments</option>
                                    {departments.map((d) => <option key={d.id} value={d.id}>{d.nameEn}</option>)}
                                </NativeSelect>
                            </div>
                            <div className="space-y-1.5">
                                <Label className="text-xs text-muted-foreground">Search</Label>
                                <div className="relative">
                                    <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                                    <Input
                                        placeholder="ID or name"
                                        className="pl-9"
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                        onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                                    />
                                </div>
                            </div>
                            <Button className="gap-2" onClick={handleSearch} disabled={isLoading}>
                                {isLoading ? <IconLoader className="size-4 animate-spin" /> : <IconSearch className="size-4" />}
                                Load
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </div>

            <div className="px-6">
                <Card className="shadow-none gap-0">
                    <CardHeader className="pb-3 border-b">
                        <CardTitle className="text-base font-semibold flex items-center gap-2">
                            <IconCalendar className="size-4 opacity-70" />
                            Salary records {loadedPeriod && <span className="font-normal text-muted-foreground">· {loadedPeriod}</span>}
                        </CardTitle>
                        <CardDescription>Amounts in BDT. Totals cover every row, not only the current page.</CardDescription>
                    </CardHeader>
                    <DataTable
                        columns={COLUMNS}
                        data={records}
                        isLoading={isLoading}
                        showColumnCustomizer={false}
                        searchKey="employeeName"
                        pageSize={50}
                        footer={footer}
                    />
                </Card>
            </div>
        </div>
    )
}

const KPI_TONES = {
    primary: "bg-primary/10 text-primary",
    emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    rose: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
} as const

function KPICard({
    title,
    value,
    hint,
    icon: Icon,
    tone = "primary",
    strong,
}: {
    title: string
    value: string
    hint?: string
    icon: React.ComponentType<{ className?: string }>
    tone?: keyof typeof KPI_TONES
    strong?: boolean
}) {
    return (
        <Card className="shadow-none">
            <CardContent className="p-4 flex items-center gap-3">
                <div className={cn("h-10 w-10 shrink-0 rounded-lg flex items-center justify-center", KPI_TONES[tone])}>
                    <Icon className="size-5" />
                </div>
                <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">{title}</p>
                    <p className={cn("text-lg font-bold tabular-nums break-all leading-tight", strong && "text-emerald-700 dark:text-emerald-400")}>{value}</p>
                    {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
                </div>
            </CardContent>
        </Card>
    )
}
