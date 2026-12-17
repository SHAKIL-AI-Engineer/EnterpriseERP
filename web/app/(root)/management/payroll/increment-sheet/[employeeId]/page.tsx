"use client"

import * as React from "react"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"
import {
    IconArrowLeft,
    IconArrowRight,
    IconCalendar,
    IconCircleCheck,
    IconClock,
    IconLoader,
    IconPrinter,
    IconTrendingUp,
    IconUser,
    IconX,
} from "@tabler/icons-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { NativeSelect } from "@/components/ui/native-select"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { KitPage, Pill, StatCards, fmtDate, money, sumBy } from "@/components/hr-kit/kit-ui"
import { INCREMENT_STATUSES, incrementStatusTone, isApproved, loadIncrementRows, type IncrementRow } from "@/lib/increments"
import { employeeService, type Employee } from "@/lib/services/employee"
import { cn } from "@/lib/utils"

const pct = (n?: number | null) => `${(Number.isFinite(n) ? (n as number) : 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`

const chartConfig = {
    gross: { label: "Gross salary", color: "#0ea5e9" },
} satisfies ChartConfig

function serviceLength(joinDate?: string) {
    if (!joinDate) return undefined
    const start = new Date(joinDate)
    if (Number.isNaN(start.getTime())) return undefined
    const months = (new Date().getFullYear() - start.getFullYear()) * 12 + new Date().getMonth() - start.getMonth()
    if (months < 1) return "Less than a month"
    const y = Math.floor(months / 12)
    const m = months % 12
    return [y ? `${y} yr` : null, m ? `${m} mo` : null].filter(Boolean).join(" ")
}

export default function EmployeeIncrementDetailsPage() {
    const params = useParams()
    const router = useRouter()
    const search = useSearchParams()
    const employeeGuid = String(params.employeeId ?? "")
    const companyGuid = search.get("company") ?? undefined

    const [rows, setRows] = React.useState<IncrementRow[]>([])
    const [employee, setEmployee] = React.useState<Employee | null>(null)
    const [loading, setLoading] = React.useState(true)
    const [status, setStatus] = React.useState("all")

    React.useEffect(() => {
        if (!employeeGuid) return
        let cancelled = false
        setLoading(true)
        Promise.all([
            loadIncrementRows({ companyGuid, employeeGuid }),
            employeeService.getEmployeesByEntityIds([employeeGuid]).catch(() => []),
        ])
            .then(([list, people]) => {
                if (cancelled) return
                setRows(list)
                setEmployee(people[0] ?? null)
            })
            .catch(() => !cancelled && toast.error("Failed to load increment details"))
            .finally(() => !cancelled && setLoading(false))
        return () => {
            cancelled = true
        }
    }, [employeeGuid, companyGuid])

    // Oldest first: the order a salary actually grew in.
    const chronological = React.useMemo(
        () => [...rows].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)),
        [rows],
    )
    const approved = chronological.filter(isApproved)
    const pending = chronological.filter((r) => r.status?.toLowerCase() === "pending")
    const first = approved[0]
    const last = approved[approved.length - 1]
    const startingGross = first?.oldGrossSalary ?? chronological[0]?.oldGrossSalary ?? 0
    const currentGross = last?.newGrossSalary ?? startingGross
    const totalApproved = sumBy(approved, (r) => r.incrementAmount)
    const growth = startingGross > 0 ? ((currentGross - startingGross) / startingGross) * 100 : 0
    const avgPercent = approved.length ? sumBy(approved, (r) => r.percent) / approved.length : 0

    const chartData = React.useMemo(() => {
        if (!approved.length) return []
        return [
            { label: `Before ${fmtDate(approved[0].effectiveFrom, "MMM yyyy")}`, gross: approved[0].oldGrossSalary },
            ...approved.map((r) => ({ label: fmtDate(r.effectiveFrom, "MMM yyyy"), gross: r.newGrossSalary })),
        ]
    }, [approved])

    const visible = status === "all" ? [...chronological].reverse() : [...chronological].reverse().filter((r) => r.status?.toLowerCase() === status.toLowerCase())

    const name = employee?.fullNameEn ?? rows[0]?.employeeName ?? "Employee"
    const code = employee?.employeeId ?? rows[0]?.employeeCode
    const designation = employee?.designationName ?? rows[0]?.designationName
    const department = employee?.departmentName ?? rows[0]?.departmentName
    const joinDate = employee?.joinDate || rows[0]?.joinDate

    if (loading) {
        return (
            <div className="flex h-[70vh] items-center justify-center">
                <IconLoader className="size-8 animate-spin text-primary" />
            </div>
        )
    }

    return (
        <KitPage className="print:p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <Button variant="ghost" className="gap-2" onClick={() => router.back()}>
                    <IconArrowLeft className="size-4" />
                    Back
                </Button>
                <div className="flex gap-2">
                    {employee?.employeeId && employee.companyId ? (
                        <Button variant="outline" size="sm" asChild>
                            <Link href={`/management/human-resource/employee-info/${employee.employeeId}?companyId=${employee.companyId}`}>
                                <IconUser className="mr-1.5 size-4" />
                                Employee profile
                            </Link>
                        </Button>
                    ) : null}
                    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => window.print()}>
                        <IconPrinter className="size-4" />
                        Print
                    </Button>
                </div>
            </div>

            {/* Employee header */}
            <Card className="gap-0 overflow-hidden py-0 shadow-none">
                <div className="flex flex-col gap-4 bg-linear-to-r from-primary/10 via-primary/5 to-transparent p-5 sm:flex-row sm:items-center">
                    <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary/15 text-lg font-bold text-primary">
                        {name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Personal increment details</p>
                        <h1 className="truncate text-2xl font-bold tracking-tight">{name}</h1>
                        <p className="text-sm text-muted-foreground">
                            {[code, designation, department, rows[0]?.companyName].filter(Boolean).join(" · ")}
                        </p>
                    </div>
                    <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:text-right">
                        <span className="text-muted-foreground">Joined</span>
                        <span className="font-medium">{fmtDate(joinDate) || "—"}</span>
                        <span className="text-muted-foreground">Service</span>
                        <span className="font-medium">{serviceLength(joinDate) ?? "—"}</span>
                        <span className="text-muted-foreground">Status</span>
                        <span className="font-medium">{employee?.status ?? "—"}</span>
                    </div>
                </div>
            </Card>

            <StatCards
                items={[
                    { key: "count", label: "Total increments", value: approved.length, hint: `${rows.length} requested · ${pending.length} pending` },
                    { key: "amt", label: "Total increment amount", value: money(totalApproved, true), hint: "approved increments", tone: "green" },
                    { key: "growth", label: "Salary growth", value: pct(growth), hint: `average ${pct(avgPercent)} per increment`, tone: "blue" },
                    { key: "last", label: "Last increment", value: last ? fmtDate(last.effectiveFrom) : "—", hint: last ? `+${money(last.incrementAmount, true)} (${pct(last.percent)})` : "none approved yet", tone: "violet" },
                ]}
            />

            {rows.length === 0 ? (
                <Card className="shadow-none">
                    <CardContent className="flex flex-col items-center gap-2 py-16 text-center">
                        <IconTrendingUp className="size-10 text-muted-foreground/50" />
                        <p className="font-medium">No salary increments for this employee</p>
                        <p className="text-sm text-muted-foreground">Increments will show here once they are requested.</p>
                    </CardContent>
                </Card>
            ) : (
                <>
                    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
                        <Card className="shadow-none">
                            <CardHeader>
                                <CardTitle className="text-base">Gross salary over time</CardTitle>
                                <CardDescription>After each approved increment.</CardDescription>
                            </CardHeader>
                            <CardContent>
                                {chartData.length > 1 ? (
                                    <ChartContainer config={chartConfig} className="h-64 w-full">
                                        <LineChart data={chartData} margin={{ left: 8, right: 16, top: 8 }}>
                                            <CartesianGrid vertical={false} strokeDasharray="3 3" />
                                            <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                                            <YAxis tickLine={false} axisLine={false} fontSize={11} width={64} tickFormatter={(v: number) => `৳${v.toLocaleString()}`} />
                                            <ChartTooltip content={<ChartTooltipContent />} />
                                            <Line type="stepAfter" dataKey="gross" stroke="var(--color-gross)" strokeWidth={2.5} dot={{ r: 4 }} />
                                        </LineChart>
                                    </ChartContainer>
                                ) : (
                                    <p className="py-16 text-center text-sm text-muted-foreground">No approved increment to chart yet.</p>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="shadow-none">
                            <CardHeader>
                                <CardTitle className="text-base">Salary journey</CardTitle>
                                <CardDescription>From the first approved increment to today.</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <JourneyRow label="Starting gross" value={money(startingGross, true)} />
                                <JourneyRow label="Total increase" value={`+${money(totalApproved, true)}`} className="text-emerald-600 dark:text-emerald-400" />
                                <div className="border-t" />
                                <JourneyRow label="Current gross" value={money(currentGross, true)} strong />
                                {last?.newBasicSalary ? (
                                    <JourneyRow
                                        label="Basic salary"
                                        value={`${money(first?.oldBasicSalary ?? 0, true)} → ${money(last.newBasicSalary, true)}`}
                                    />
                                ) : null}
                                {pending.length > 0 && (
                                    <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                                        {pending.length} increment{pending.length > 1 ? "s" : ""} worth +{money(sumBy(pending, (r) => r.incrementAmount), true)} waiting for approval.
                                    </p>
                                )}
                            </CardContent>
                        </Card>
                    </div>

                    <Card className="gap-0 py-0 shadow-none">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
                            <div>
                                <p className="text-sm font-semibold">Increment history</p>
                                <p className="text-xs text-muted-foreground">Newest first. Totals count approved increments only.</p>
                            </div>
                            <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-40 print:hidden">
                                <option value="all">All statuses</option>
                                {INCREMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                            </NativeSelect>
                        </div>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-12 text-center">SL</TableHead>
                                    <TableHead>Effective</TableHead>
                                    <TableHead className="text-right">Old gross</TableHead>
                                    <TableHead className="text-right">Increment</TableHead>
                                    <TableHead className="text-right">New gross</TableHead>
                                    <TableHead className="text-right">Basic</TableHead>
                                    <TableHead>Reason</TableHead>
                                    <TableHead className="text-center">Status</TableHead>
                                    <TableHead>Requested / approved</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {visible.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">No increments with this status.</TableCell>
                                    </TableRow>
                                ) : (
                                    visible.map((r, i) => (
                                        <TableRow key={r.id}>
                                            <TableCell className="text-center tabular-nums text-muted-foreground">{i + 1}</TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <span className="inline-flex items-center gap-1.5">
                                                    <IconCalendar className="size-3.5 text-muted-foreground" />
                                                    {fmtDate(r.effectiveFrom)}
                                                </span>
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums text-muted-foreground">{money(r.oldGrossSalary)}</TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex flex-col items-end">
                                                    <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">+{money(r.incrementAmount)}</span>
                                                    <span className="text-[11px] tabular-nums text-muted-foreground">{pct(r.percent)}</span>
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-right font-semibold tabular-nums">{money(r.newGrossSalary)}</TableCell>
                                            <TableCell className="whitespace-nowrap text-right text-xs tabular-nums text-muted-foreground">
                                                {r.newBasicSalary ? (
                                                    <span className="inline-flex items-center gap-1">
                                                        {money(r.oldBasicSalary ?? 0)}
                                                        <IconArrowRight className="size-3" />
                                                        <span className="text-foreground">{money(r.newBasicSalary)}</span>
                                                    </span>
                                                ) : "—"}
                                            </TableCell>
                                            <TableCell className="max-w-56 text-sm">
                                                <span className="line-clamp-2" title={r.reason ?? undefined}>{r.reason || "—"}</span>
                                            </TableCell>
                                            <TableCell className="text-center">
                                                <span className="inline-flex items-center gap-1">
                                                    <StatusIcon status={r.status} />
                                                    <Pill tone={incrementStatusTone(r.status)}>{r.status}</Pill>
                                                </span>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                <div>{r.requestedAt ? fmtDate(r.requestedAt) : "—"}</div>
                                                {r.approvedAt && <div className="text-foreground/80">{fmtDate(r.approvedAt)}</div>}
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                            {approved.length > 0 && (
                                <TableFooter>
                                    <TableRow>
                                        <TableCell colSpan={2}>Total approved ({approved.length})</TableCell>
                                        <TableCell className="text-right tabular-nums">{money(startingGross)}</TableCell>
                                        <TableCell className="text-right tabular-nums text-emerald-600 dark:text-emerald-400">+{money(totalApproved)}</TableCell>
                                        <TableCell className="text-right tabular-nums">{money(currentGross)}</TableCell>
                                        <TableCell colSpan={4} className="text-xs font-normal text-muted-foreground">
                                            Growth {pct(growth)} since first increment
                                        </TableCell>
                                    </TableRow>
                                </TableFooter>
                            )}
                        </Table>
                    </Card>
                </>
            )}
        </KitPage>
    )
}

function JourneyRow({ label, value, strong, className }: { label: string; value: string; strong?: boolean; className?: string }) {
    return (
        <div className="flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">{label}</span>
            <span className={cn("tabular-nums", strong ? "text-lg font-bold" : "font-medium", className)}>{value}</span>
        </div>
    )
}

function StatusIcon({ status }: { status?: string }) {
    const s = status?.toLowerCase()
    if (s === "approved") return <IconCircleCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
    if (s === "rejected") return <IconX className="size-3.5 text-red-600 dark:text-red-400" />
    return <IconClock className="size-3.5 text-amber-600 dark:text-amber-400" />
}
