"use client"

import * as React from "react"
import Link from "next/link"
import { ColumnDef } from "@tanstack/react-table"
import {
    IconAdjustmentsHorizontal,
    IconArrowRight,
    IconChevronDown,
    IconEye,
    IconLoader,
    IconPlus,
    IconRefresh,
    IconSearch,
    IconTrendingUp,
    IconX,
} from "@tabler/icons-react"
import { toast } from "sonner"

import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ManagementLegacyCompanySelect } from "@/components/hr/management-legacy-company-select"
import { DateField, EmployeeCell, KitHeader, KitPage, Pill, StatCards, fmtDate, money, sumBy } from "@/components/hr-kit/kit-ui"
import { companyGuidFromSelection } from "@/lib/payroll-utils"
import { companyService, type Company } from "@/lib/services/company"
import { REPORT_YEARS } from "@/lib/report-periods"
import {
    INCREMENT_STATUSES,
    incrementDetailsHref,
    incrementStatusTone,
    isApproved,
    loadIncrementRows,
    type IncrementRow,
} from "@/lib/increments"
import { cn } from "@/lib/utils"

interface Filters {
    search: string
    department: string
    designation: string
    status: string
    year: string
    from: string
    to: string
    minAmount: string
    maxAmount: string
    minPercent: string
}

const EMPTY_FILTERS: Filters = {
    search: "",
    department: "all",
    designation: "all",
    status: "all",
    year: "all",
    from: "",
    to: "",
    minAmount: "",
    maxAmount: "",
    minPercent: "",
}

/** One line per employee: their whole increment history rolled up. */
interface EmployeeSummary {
    id: string
    employeeId: string
    companyId: string
    employeeCode: string
    employeeName: string
    departmentName?: string
    designationName?: string
    count: number
    approvedCount: number
    pendingCount: number
    totalApproved: number
    startingGross: number
    currentGross: number
    growthPercent: number
    lastEffective: string
}

const pct = (n?: number | null) => `${(Number.isFinite(n) ? (n as number) : 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`
const num = (v: string) => (v.trim() === "" ? undefined : Number(v))

function applyFilters(rows: IncrementRow[], f: Filters) {
    const q = f.search.trim().toLowerCase()
    const min = num(f.minAmount)
    const max = num(f.maxAmount)
    const minPct = num(f.minPercent)
    return rows.filter((r) => {
        if (q && !`${r.employeeName} ${r.employeeCode}`.toLowerCase().includes(q)) return false
        if (f.department !== "all" && (r.departmentName ?? "") !== f.department) return false
        if (f.designation !== "all" && (r.designationName ?? "") !== f.designation) return false
        if (f.status !== "all" && r.status?.toLowerCase() !== f.status.toLowerCase()) return false
        if (f.year !== "all" && !r.effectiveFrom.startsWith(f.year)) return false
        if (f.from && r.effectiveFrom < f.from) return false
        if (f.to && r.effectiveFrom > f.to) return false
        if (min !== undefined && r.incrementAmount < min) return false
        if (max !== undefined && r.incrementAmount > max) return false
        if (minPct !== undefined && r.percent < minPct) return false
        return true
    })
}

function summarize(rows: IncrementRow[]): EmployeeSummary[] {
    const groups = new Map<string, IncrementRow[]>()
    rows.forEach((r) => {
        const key = `${r.companyId}:${r.employeeId}`
        groups.set(key, [...(groups.get(key) ?? []), r])
    })
    return Array.from(groups.values()).map((list) => {
        const sorted = [...list].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
        const approved = sorted.filter(isApproved)
        const first = approved[0] ?? sorted[0]
        const last = approved[approved.length - 1]
        const startingGross = first.oldGrossSalary
        const currentGross = last ? last.newGrossSalary : startingGross
        return {
            id: `${first.companyId}:${first.employeeId}`,
            employeeId: first.employeeId,
            companyId: first.companyId,
            employeeCode: first.employeeCode,
            employeeName: first.employeeName,
            departmentName: first.departmentName,
            designationName: first.designationName,
            count: sorted.length,
            approvedCount: approved.length,
            pendingCount: sorted.filter((r) => r.status?.toLowerCase() === "pending").length,
            totalApproved: sumBy(approved, (r) => r.incrementAmount),
            startingGross,
            currentGross,
            growthPercent: startingGross > 0 ? ((currentGross - startingGross) / startingGross) * 100 : 0,
            lastEffective: sorted[sorted.length - 1].effectiveFrom,
        }
    }).sort((a, b) => b.totalApproved - a.totalApproved)
}

export default function IncrementSheetPage() {
    const [companies, setCompanies] = React.useState<Company[]>([])
    const [companyId, setCompanyId] = React.useState("all")
    const [rows, setRows] = React.useState<IncrementRow[]>([])
    const [loading, setLoading] = React.useState(true)
    const [draft, setDraft] = React.useState<Filters>(EMPTY_FILTERS)
    const [filters, setFilters] = React.useState<Filters>(EMPTY_FILTERS)
    const [advancedOpen, setAdvancedOpen] = React.useState(true)
    const [view, setView] = React.useState<"records" | "employees">("records")

    const load = React.useCallback(async (selected: string, list: Company[]) => {
        setLoading(true)
        try {
            const companyGuid = companyGuidFromSelection(list, selected)
            setRows(await loadIncrementRows({ companyGuid, companies: list }))
        } catch {
            toast.error("Failed to load increment records")
            setRows([])
        } finally {
            setLoading(false)
        }
    }, [])

    React.useEffect(() => {
        companyService
            .getAll()
            .then((list) => {
                setCompanies(list)
                return load("all", list)
            })
            .catch(() => {
                toast.error("Failed to load companies")
                setLoading(false)
            })
    }, [load])

    const onCompanyChange = (value: string) => {
        setCompanyId(value)
        load(value, companies)
    }

    const departments = React.useMemo(
        () => Array.from(new Set(rows.map((r) => r.departmentName).filter(Boolean) as string[])).sort(),
        [rows],
    )
    const designations = React.useMemo(
        () =>
            Array.from(
                new Set(
                    rows
                        .filter((r) => draft.department === "all" || r.departmentName === draft.department)
                        .map((r) => r.designationName)
                        .filter(Boolean) as string[],
                ),
            ).sort(),
        [rows, draft.department],
    )

    const filtered = React.useMemo(() => applyFilters(rows, filters), [rows, filters])
    const summaries = React.useMemo(() => summarize(filtered), [filtered])

    const activeCount = (Object.keys(EMPTY_FILTERS) as (keyof Filters)[]).filter(
        (k) => filters[k] !== EMPTY_FILTERS[k],
    ).length

    const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setDraft((d) => ({ ...d, [key]: value }))
    const apply = () => setFilters(draft)
    const reset = () => {
        setDraft(EMPTY_FILTERS)
        setFilters(EMPTY_FILTERS)
    }
    const removeFilter = (key: keyof Filters) => {
        const next = { ...filters, [key]: EMPTY_FILTERS[key] }
        setFilters(next)
        setDraft(next)
    }

    const approved = filtered.filter(isApproved)
    const totalApproved = sumBy(approved, (r) => r.incrementAmount)

    const recordColumns: ColumnDef<IncrementRow>[] = [
        {
            id: "sl",
            header: "SL",
            meta: { align: "center", className: "w-12" },
            cell: ({ row, table }) => {
                const { pageIndex, pageSize } = table.getState().pagination
                return <span className="text-muted-foreground tabular-nums">{pageIndex * pageSize + row.index + 1}</span>
            },
        },
        {
            accessorKey: "employeeName",
            header: "Employee",
            cell: ({ row }) => (
                <EmployeeCell name={row.original.employeeName} id={row.original.employeeCode} sub={row.original.designationName} />
            ),
        },
        {
            accessorKey: "departmentName",
            header: "Department",
            cell: ({ row }) => <span className="text-sm">{row.original.departmentName ?? "—"}</span>,
        },
        {
            accessorKey: "oldGrossSalary",
            header: "Old gross",
            meta: { align: "right" },
            cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{money(row.original.oldGrossSalary)}</span>,
        },
        {
            accessorKey: "incrementAmount",
            header: "Increment",
            meta: { align: "right" },
            cell: ({ row }) => (
                <div className="flex flex-col items-end">
                    <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">+{money(row.original.incrementAmount)}</span>
                    <span className="text-[11px] tabular-nums text-muted-foreground">{pct(row.original.percent)}</span>
                </div>
            ),
        },
        {
            accessorKey: "newGrossSalary",
            header: "New gross",
            meta: { align: "right" },
            cell: ({ row }) => (
                <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                    <IconArrowRight className="size-3 text-muted-foreground" />
                    {money(row.original.newGrossSalary)}
                </span>
            ),
        },
        {
            accessorKey: "effectiveFrom",
            header: "Effective",
            cell: ({ row }) => <span className="whitespace-nowrap text-sm">{fmtDate(row.original.effectiveFrom)}</span>,
        },
        {
            accessorKey: "status",
            header: "Status",
            meta: { align: "center" },
            cell: ({ row }) => <Pill tone={incrementStatusTone(row.original.status)}>{row.original.status}</Pill>,
        },
        {
            id: "actions",
            header: "",
            meta: { align: "right" },
            cell: ({ row }) => (
                <Button variant="ghost" size="sm" className="h-8 gap-1.5" asChild>
                    <Link href={incrementDetailsHref(row.original)}>
                        <IconEye className="size-4" />
                        Details
                    </Link>
                </Button>
            ),
        },
    ]

    const employeeColumns: ColumnDef<EmployeeSummary>[] = [
        {
            id: "sl",
            header: "SL",
            meta: { align: "center", className: "w-12" },
            cell: ({ row, table }) => {
                const { pageIndex, pageSize } = table.getState().pagination
                return <span className="text-muted-foreground tabular-nums">{pageIndex * pageSize + row.index + 1}</span>
            },
        },
        {
            accessorKey: "employeeName",
            header: "Employee",
            cell: ({ row }) => (
                <EmployeeCell name={row.original.employeeName} id={row.original.employeeCode} sub={row.original.designationName} />
            ),
        },
        {
            accessorKey: "departmentName",
            header: "Department",
            cell: ({ row }) => <span className="text-sm">{row.original.departmentName ?? "—"}</span>,
        },
        {
            accessorKey: "count",
            header: "Increments",
            meta: { align: "center" },
            cell: ({ row }) => (
                <span className="tabular-nums">
                    {row.original.approvedCount}
                    <span className="text-muted-foreground"> / {row.original.count}</span>
                    {row.original.pendingCount > 0 && (
                        <span className="ml-1.5 text-[11px] text-amber-600 dark:text-amber-400">{row.original.pendingCount} pending</span>
                    )}
                </span>
            ),
        },
        {
            accessorKey: "startingGross",
            header: "Starting gross",
            meta: { align: "right" },
            cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{money(row.original.startingGross)}</span>,
        },
        {
            accessorKey: "totalApproved",
            header: "Total increment",
            meta: { align: "right" },
            cell: ({ row }) => (
                <div className="flex flex-col items-end">
                    <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">+{money(row.original.totalApproved)}</span>
                    <span className="text-[11px] tabular-nums text-muted-foreground">{pct(row.original.growthPercent)} growth</span>
                </div>
            ),
        },
        {
            accessorKey: "currentGross",
            header: "Current gross",
            meta: { align: "right" },
            cell: ({ row }) => <span className="font-semibold tabular-nums">{money(row.original.currentGross)}</span>,
        },
        {
            accessorKey: "lastEffective",
            header: "Last increment",
            cell: ({ row }) => <span className="whitespace-nowrap text-sm">{fmtDate(row.original.lastEffective)}</span>,
        },
        {
            id: "actions",
            header: "",
            meta: { align: "right" },
            cell: ({ row }) => (
                <Button variant="ghost" size="sm" className="h-8 gap-1.5" asChild>
                    <Link href={incrementDetailsHref(row.original)}>
                        <IconEye className="size-4" />
                        Details
                    </Link>
                </Button>
            ),
        },
    ]

    const chips: { key: keyof Filters; label: string }[] = [
        filters.search && { key: "search" as const, label: `Search: ${filters.search}` },
        filters.department !== "all" && { key: "department" as const, label: filters.department },
        filters.designation !== "all" && { key: "designation" as const, label: filters.designation },
        filters.status !== "all" && { key: "status" as const, label: filters.status },
        filters.year !== "all" && { key: "year" as const, label: `Year ${filters.year}` },
        filters.from && { key: "from" as const, label: `From ${fmtDate(filters.from)}` },
        filters.to && { key: "to" as const, label: `To ${fmtDate(filters.to)}` },
        filters.minAmount && { key: "minAmount" as const, label: `≥ ৳${filters.minAmount}` },
        filters.maxAmount && { key: "maxAmount" as const, label: `≤ ৳${filters.maxAmount}` },
        filters.minPercent && { key: "minPercent" as const, label: `≥ ${filters.minPercent}%` },
    ].filter(Boolean) as { key: keyof Filters; label: string }[]

    return (
        <KitPage>
            <KitHeader
                icon={IconTrendingUp}
                title="Salary Increment"
                description="Increment history across employees. Open Details for one employee's full increment record."
                actions={
                    <>
                        <Button variant="outline" size="sm" asChild>
                            <Link href="/management/hr-letters/increment-letter">Increment letter</Link>
                        </Button>
                        <Button size="sm" className="gap-2">
                            <IconPlus className="size-4" />
                            Add Increment
                        </Button>
                    </>
                }
            />

            <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
                <Card className="gap-0 py-0 shadow-none">
                    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <CollapsibleTrigger asChild>
                            <button type="button" className="flex items-center gap-2 text-sm font-semibold">
                                <IconAdjustmentsHorizontal className="size-4 text-primary" />
                                Advanced filter
                                {activeCount > 0 && (
                                    <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{activeCount}</span>
                                )}
                                <IconChevronDown className={cn("size-4 text-muted-foreground transition-transform", advancedOpen && "rotate-180")} />
                            </button>
                        </CollapsibleTrigger>
                        <div className="ml-auto flex items-center gap-2">
                            <Label className="text-xs text-muted-foreground">Company</Label>
                            <ManagementLegacyCompanySelect
                                value={companyId}
                                onChange={onCompanyChange}
                                allOptionLabel="Every company"
                                className="h-9 w-48"
                            />
                            <Button size="sm" variant="outline" className="h-9 gap-2" onClick={() => load(companyId, companies)} disabled={loading}>
                                {loading ? <IconLoader className="size-4 animate-spin" /> : <IconRefresh className="size-4" />}
                                Refresh
                            </Button>
                        </div>
                    </div>
                    <CollapsibleContent>
                        <CardContent className="border-t px-4 py-4">
                            <form
                                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
                                onSubmit={(e) => {
                                    e.preventDefault()
                                    apply()
                                }}
                            >
                                <FilterField label="Employee" className="lg:col-span-2">
                                    <div className="relative">
                                        <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            value={draft.search}
                                            onChange={(e) => set("search", e.target.value)}
                                            placeholder="Name or employee ID"
                                            className="h-9 pl-8"
                                        />
                                    </div>
                                </FilterField>
                                <FilterField label="Department">
                                    <NativeSelect
                                        value={draft.department}
                                        onChange={(e) => setDraft((d) => ({ ...d, department: e.target.value, designation: "all" }))}
                                        className="h-9 w-full"
                                    >
                                        <option value="all">All departments</option>
                                        {departments.map((d) => <option key={d} value={d}>{d}</option>)}
                                    </NativeSelect>
                                </FilterField>
                                <FilterField label="Designation">
                                    <NativeSelect value={draft.designation} onChange={(e) => set("designation", e.target.value)} className="h-9 w-full">
                                        <option value="all">All designations</option>
                                        {designations.map((d) => <option key={d} value={d}>{d}</option>)}
                                    </NativeSelect>
                                </FilterField>
                                <FilterField label="Status">
                                    <NativeSelect value={draft.status} onChange={(e) => set("status", e.target.value)} className="h-9 w-full">
                                        <option value="all">All statuses</option>
                                        {INCREMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                                    </NativeSelect>
                                </FilterField>
                                <FilterField label="Effective year">
                                    <NativeSelect value={draft.year} onChange={(e) => set("year", e.target.value)} className="h-9 w-full">
                                        <option value="all">All years</option>
                                        {[...REPORT_YEARS].reverse().map((y) => <option key={y} value={y}>{y}</option>)}
                                    </NativeSelect>
                                </FilterField>
                                <FilterField label="Effective from">
                                    <DateField value={draft.from} onChange={(v) => set("from", v)} placeholder="Any date" />
                                </FilterField>
                                <FilterField label="Effective to">
                                    <DateField value={draft.to} onChange={(v) => set("to", v)} placeholder="Any date" />
                                </FilterField>
                                <FilterField label="Increment amount (৳)" className="lg:col-span-2">
                                    <div className="flex items-center gap-2">
                                        <Input type="number" min={0} value={draft.minAmount} onChange={(e) => set("minAmount", e.target.value)} placeholder="Min" className="h-9" />
                                        <span className="text-muted-foreground">–</span>
                                        <Input type="number" min={0} value={draft.maxAmount} onChange={(e) => set("maxAmount", e.target.value)} placeholder="Max" className="h-9" />
                                    </div>
                                </FilterField>
                                <FilterField label="Minimum increment %">
                                    <Input type="number" min={0} step="0.1" value={draft.minPercent} onChange={(e) => set("minPercent", e.target.value)} placeholder="e.g. 5" className="h-9" />
                                </FilterField>
                                <div className="flex items-end gap-2">
                                    <Button type="submit" className="h-9 flex-1 gap-2">
                                        <IconSearch className="size-4" />
                                        Apply
                                    </Button>
                                    <Button type="button" variant="outline" className="h-9" onClick={reset}>
                                        Reset
                                    </Button>
                                </div>
                            </form>
                        </CardContent>
                    </CollapsibleContent>
                    {chips.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 border-t px-4 py-2.5">
                            <span className="text-xs text-muted-foreground">Filtered by</span>
                            {chips.map((c) => (
                                <button
                                    key={c.key}
                                    type="button"
                                    onClick={() => removeFilter(c.key)}
                                    className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs hover:bg-muted"
                                >
                                    {c.label}
                                    <IconX className="size-3" />
                                </button>
                            ))}
                            <button type="button" onClick={reset} className="text-xs font-medium text-primary hover:underline">
                                Clear all
                            </button>
                        </div>
                    )}
                </Card>
            </Collapsible>

            <StatCards
                loading={loading}
                items={[
                    { key: "n", label: "Increment records", value: filtered.length, hint: `${summaries.length} employees` },
                    { key: "amt", label: "Total approved increment", value: money(totalApproved, true), hint: `${approved.length} approved`, tone: "green" },
                    {
                        key: "avg",
                        label: "Average increment",
                        value: approved.length ? pct(sumBy(approved, (r) => r.percent) / approved.length) : "—",
                        hint: approved.length ? `${money(totalApproved / approved.length, true)} per increment` : undefined,
                        tone: "blue",
                    },
                    { key: "pending", label: "Pending approval", value: filtered.filter((r) => r.status?.toLowerCase() === "pending").length, tone: "amber" },
                ]}
            />

            <Card className="min-w-0 gap-0 py-0 shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
                    <div>
                        <p className="text-sm font-semibold">{view === "records" ? "Increment records" : "Increments by employee"}</p>
                        <p className="text-xs text-muted-foreground">
                            {view === "records"
                                ? "Every increment, newest first."
                                : "Each employee's increments added up. Totals count approved increments only."}
                        </p>
                    </div>
                    <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}>
                        <TabsList className="h-9">
                            <TabsTrigger value="records" className="text-xs">Records</TabsTrigger>
                            <TabsTrigger value="employees" className="text-xs">By employee</TabsTrigger>
                        </TabsList>
                    </Tabs>
                </div>
                {loading ? (
                    <div className="flex h-48 items-center justify-center">
                        <IconLoader className="size-6 animate-spin text-primary" />
                    </div>
                ) : view === "records" ? (
                    <DataTable key="records" columns={recordColumns} data={filtered} showColumnCustomizer={false} pageSize={25} />
                ) : (
                    <DataTable
                        key="employees"
                        columns={employeeColumns}
                        data={summaries}
                        showColumnCustomizer={false}
                        pageSize={25}
                    />
                )}
            </Card>
            <p className="sr-only" aria-live="polite">
                {loading ? "Loading" : `${filtered.length} increment records`}
            </p>
        </KitPage>
    )
}

function FilterField({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
    return (
        <div className={cn("space-y-1.5", className)}>
            <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
            {children}
        </div>
    )
}
