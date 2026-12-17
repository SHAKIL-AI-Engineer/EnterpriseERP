"use client"

import * as React from "react"
import { format, parseISO, subDays } from "date-fns"
import {
    IconCalculator,
    IconEdit,
    IconHistory,
    IconLoader,
    IconPlayerPause,
    IconPlayerPlay,
    IconPlus,
} from "@tabler/icons-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { MonthYearSelect } from "@/components/month-year-select"
import { getHttpErrorMessage } from "@/lib/api-response"
import type { Company } from "@/lib/services/company"
import { payrollService } from "@/lib/services/payroll"
import type {
    AllowanceBreakupDto,
    AllowanceScaleDto,
    AllowanceScaleHistoryDto,
    UpsertAllowanceScaleRequest,
} from "@/lib/services/payroll-types"
import { cn } from "@/lib/utils"

const ALL = "all"
const tk = (n?: number | null) => (n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })
const monthLabel = (iso?: string | null) => (iso ? format(parseISO(iso), "MMMM yyyy") : "")
const toMonth = (iso: string) => iso.slice(0, 7)

/** Same formula as the backend SalaryStructureCalculator. */
function breakup(gross: number, medical: number, transport: number, food: number, divisor: number) {
    const allowance = medical + transport + food
    const basic = Math.round(((gross - allowance) / (divisor > 0 ? divisor : 1.5)) * 100) / 100
    const houseRent = Math.round((gross - basic - allowance) * 100) / 100
    return { allowance, basic, houseRent }
}

const inForce = (s: AllowanceScaleDto, isoDate: string) =>
    s.status === "Active" && s.effectiveFrom <= isoDate && (!s.effectiveTo || s.effectiveTo >= isoDate)

interface ScaleForm {
    code: string
    name: string
    month: string
    medical: string
    transport: string
    food: string
    divisor: string
    notes: string
}

const emptyForm = (): ScaleForm => ({
    code: "",
    name: "",
    month: format(new Date(), "yyyy-MM"),
    medical: "",
    transport: "",
    food: "",
    divisor: "1.5",
    notes: "",
})

export function AllowanceScalesPanel({ companies }: { companies: Company[] }) {
    const [scope, setScope] = React.useState(ALL)
    const [scales, setScales] = React.useState<AllowanceScaleDto[]>([])
    const [loading, setLoading] = React.useState(true)
    const [exampleGross, setExampleGross] = React.useState("12500")
    const [editorOpen, setEditorOpen] = React.useState(false)
    const [editing, setEditing] = React.useState<AllowanceScaleDto | null>(null)
    const [historyFor, setHistoryFor] = React.useState<AllowanceScaleDto | null>(null)
    const [busyId, setBusyId] = React.useState<string | null>(null)

    const companyId = scope === ALL ? null : scope
    const scopeName = scope === ALL ? "all companies" : companies.find((c) => c.entityId === scope)?.companyNameEn ?? "this company"

    const load = React.useCallback(async () => {
        setLoading(true)
        try {
            setScales(await payrollService.getAllowanceScales(companyId))
        } catch (error) {
            toast.error(getHttpErrorMessage(error, "Failed to load allowance scales"))
            setScales([])
        } finally {
            setLoading(false)
        }
    }, [companyId])

    React.useEffect(() => {
        load()
    }, [load])

    const today = format(new Date(), "yyyy-MM-dd")
    const gross = Number(exampleGross) || 0

    const toggleStatus = async (s: AllowanceScaleDto) => {
        setBusyId(s.id)
        try {
            await payrollService.setAllowanceScaleStatus(s.id, s.status === "Active" ? "Inactive" : "Active")
            toast.success(s.status === "Active" ? `${s.code} deactivated; the timeline was re-linked` : `${s.code} activated; the timeline was re-linked`)
            await load()
        } catch (error) {
            toast.error(getHttpErrorMessage(error, "Could not change status"))
        } finally {
            setBusyId(null)
        }
    }

    return (
        <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
                <Card className="shadow-none">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base">How gross salary is split</CardTitle>
                        <CardDescription>
                            Each payroll month uses the scale in force in that month. A new scale automatically closes the previous one the month
                            before it starts (its &quot;salary in last&quot; month), and every change is recorded.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-2 font-mono text-xs sm:grid-cols-3">
                        <Formula label="Allowance" value="Medical + Transport + Food" />
                        <Formula label="Basic" value="(Gross − Allowance) ÷ 1.5" />
                        <Formula label="House rent" value="Gross − Basic − Allowance" />
                    </CardContent>
                </Card>
                <TryScale companyId={companyId} />
            </div>

            <Card className="gap-0 py-0 shadow-none">
                <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
                    <div className="mr-auto">
                        <p className="text-sm font-semibold">Allowance scales for {scopeName}</p>
                        <p className="text-xs text-muted-foreground">
                            {scope === ALL
                                ? "Used by every company that has no scale of its own for the month."
                                : "Overrides the all-company scale for the months it covers."}
                        </p>
                    </div>
                    <NativeSelect value={scope} onChange={(e) => setScope(e.target.value)} className="h-9 w-56">
                        <option value={ALL}>All companies</option>
                        {companies.map((c) => (
                            <option key={c.entityId} value={c.entityId}>
                                {c.companyNameEn}
                            </option>
                        ))}
                    </NativeSelect>
                    <div className="flex items-center gap-2">
                        <Label htmlFor="example-gross" className="whitespace-nowrap text-xs text-muted-foreground">
                            Example gross
                        </Label>
                        <Input
                            id="example-gross"
                            type="number"
                            min={0}
                            value={exampleGross}
                            onChange={(e) => setExampleGross(e.target.value)}
                            className="h-9 w-28"
                        />
                    </div>
                    <Button
                        size="sm"
                        className="h-9 gap-1.5"
                        onClick={() => {
                            setEditing(null)
                            setEditorOpen(true)
                        }}
                    >
                        <IconPlus className="size-4" />
                        New scale
                    </Button>
                </div>

                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-16 text-center">Year</TableHead>
                            <TableHead>Scale</TableHead>
                            <TableHead>From</TableHead>
                            <TableHead>Salary in last</TableHead>
                            <TableHead className="text-right">Medical</TableHead>
                            <TableHead className="text-right">Transport</TableHead>
                            <TableHead className="text-right">Food</TableHead>
                            <TableHead className="text-right">Allowance</TableHead>
                            <TableHead className="text-right">Basic ({tk(gross)})</TableHead>
                            <TableHead className="text-right">House rent</TableHead>
                            <TableHead className="text-center">Status</TableHead>
                            <TableHead className="text-right" />
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {loading ? (
                            <TableRow>
                                <TableCell colSpan={12} className="h-24 text-center">
                                    <IconLoader className="mx-auto size-5 animate-spin text-primary" />
                                </TableCell>
                            </TableRow>
                        ) : scales.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={12} className="h-24 text-center text-sm text-muted-foreground">
                                    No allowance scales for {scopeName}.{" "}
                                    {scope === ALL ? "Payroll uses each policy's fixed allowances." : "This company uses the all-company scales."}
                                </TableCell>
                            </TableRow>
                        ) : (
                            scales.map((s) => {
                                const b = breakup(gross, s.medicalAllowance, s.conveyanceAllowance, s.foodAllowance, s.basicDivisor)
                                const current = inForce(s, today)
                                const inactive = s.status !== "Active"
                                return (
                                    <TableRow key={s.id} className={cn(current && "bg-primary/5", inactive && "opacity-60")}>
                                        <TableCell className="text-center font-semibold tabular-nums">{s.effectiveFrom.slice(0, 4)}</TableCell>
                                        <TableCell>
                                            <div className="font-medium">{s.name}</div>
                                            <div className="font-mono text-[11px] text-muted-foreground">
                                                {s.code} · v{s.version}
                                            </div>
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap">{monthLabel(s.effectiveFrom)}</TableCell>
                                        <TableCell className="whitespace-nowrap">
                                            {inactive ? (
                                                <span className="text-muted-foreground">—</span>
                                            ) : s.effectiveTo ? (
                                                monthLabel(s.effectiveTo)
                                            ) : (
                                                <span className="font-medium text-emerald-600 dark:text-emerald-400">Running</span>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums">{tk(s.medicalAllowance)}</TableCell>
                                        <TableCell className="text-right tabular-nums">{tk(s.conveyanceAllowance)}</TableCell>
                                        <TableCell className="text-right tabular-nums">{tk(s.foodAllowance)}</TableCell>
                                        <TableCell className="text-right font-semibold tabular-nums">{tk(s.totalAllowance)}</TableCell>
                                        <TableCell className="text-right tabular-nums">{tk(b.basic)}</TableCell>
                                        <TableCell className="text-right tabular-nums">{tk(b.houseRent)}</TableCell>
                                        <TableCell className="text-center">
                                            <span
                                                className={cn(
                                                    "inline-flex rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
                                                    current
                                                        ? "bg-primary/10 text-primary ring-primary/20"
                                                        : inactive
                                                          ? "bg-muted text-muted-foreground ring-border"
                                                          : "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400",
                                                )}
                                            >
                                                {current ? "In force" : s.status}
                                            </span>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <div className="flex justify-end gap-1">
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-8"
                                                    title="Edit"
                                                    onClick={() => {
                                                        setEditing(s)
                                                        setEditorOpen(true)
                                                    }}
                                                >
                                                    <IconEdit className="size-4" />
                                                </Button>
                                                <Button variant="ghost" size="icon" className="size-8" title="History" onClick={() => setHistoryFor(s)}>
                                                    <IconHistory className="size-4" />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-8"
                                                    title={inactive ? "Activate" : "Deactivate"}
                                                    disabled={busyId === s.id}
                                                    onClick={() => toggleStatus(s)}
                                                >
                                                    {busyId === s.id ? (
                                                        <IconLoader className="size-4 animate-spin" />
                                                    ) : inactive ? (
                                                        <IconPlayerPlay className="size-4" />
                                                    ) : (
                                                        <IconPlayerPause className="size-4" />
                                                    )}
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                )
                            })
                        )}
                    </TableBody>
                </Table>
                <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
                    Changing a scale only affects months processed or reprocessed afterwards. Approved and paid months cannot be reprocessed, so
                    their salary never changes.
                </p>
            </Card>

            <ScaleEditor
                open={editorOpen}
                onOpenChange={setEditorOpen}
                editing={editing}
                companyId={companyId}
                scales={scales}
                exampleGross={gross}
                onSaved={load}
            />
            <ScaleHistoryDialog scale={historyFor} onOpenChange={(open) => !open && setHistoryFor(null)} />
        </div>
    )
}

function Formula({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-lg border bg-muted/30 px-3 py-2">
            <div className="font-sans text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
            <div className="mt-0.5">{value}</div>
        </div>
    )
}

/** Asks the server which scale applies to a month and how it splits a gross: the same lookup payroll uses. */
function TryScale({ companyId }: { companyId: string | null }) {
    const [gross, setGross] = React.useState("17000")
    const [month, setMonth] = React.useState(format(new Date(), "yyyy-MM"))
    const [result, setResult] = React.useState<AllowanceBreakupDto | null>(null)
    const [loading, setLoading] = React.useState(false)

    React.useEffect(() => {
        const value = Number(gross)
        if (!Number.isFinite(value) || value <= 0) {
            setResult(null)
            return
        }
        let cancelled = false
        setLoading(true)
        const timer = setTimeout(() => {
            payrollService
                .resolveAllowanceScale({ companyId, date: `${month}-01`, gross: value })
                .then((r) => !cancelled && setResult(r))
                .catch(() => !cancelled && setResult(null))
                .finally(() => !cancelled && setLoading(false))
        }, 300)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [gross, month, companyId])

    return (
        <Card className="shadow-none">
            <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                    <IconCalculator className="size-4 text-primary" />
                    Try a salary
                </CardTitle>
                <CardDescription>The split salary process will use for this month.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                <div className="grid grid-cols-[110px_1fr] gap-2">
                    <Input type="number" min={0} value={gross} onChange={(e) => setGross(e.target.value)} className="h-9" aria-label="Gross salary" />
                    <MonthYearSelect value={month} onChange={setMonth} selectClassName="h-9" />
                </div>
                {loading && !result ? (
                    <IconLoader className="size-4 animate-spin text-muted-foreground" />
                ) : result ? (
                    <div className="space-y-1.5 text-sm">
                        <p className="text-xs text-muted-foreground">
                            {result.source === "AllowanceScale"
                                ? `${result.scaleName} (${monthLabel(result.effectiveFrom)} – ${result.effectiveTo ? monthLabel(result.effectiveTo) : "running"})`
                                : "No scale covers this month: the payroll policy's fixed allowances are used."}
                        </p>
                        <SplitRow label="Basic" value={result.basicSalary} strong />
                        <SplitRow label="House rent" value={result.houseRent} />
                        <SplitRow label="Medical" value={result.medicalAllowance} />
                        <SplitRow label="Transport" value={result.conveyanceAllowance} />
                        <SplitRow label="Food" value={result.foodAllowance} />
                        <div className="border-t pt-1.5">
                            <SplitRow label="Gross" value={result.grossSalary} strong />
                        </div>
                    </div>
                ) : (
                    <p className="text-xs text-muted-foreground">Enter a gross salary.</p>
                )}
            </CardContent>
        </Card>
    )
}

function SplitRow({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
    return (
        <div className="flex justify-between">
            <span className="text-muted-foreground">{label}</span>
            <span className={cn("tabular-nums", strong && "font-semibold")}>৳ {tk(value)}</span>
        </div>
    )
}

function ScaleEditor({
    open,
    onOpenChange,
    editing,
    companyId,
    scales,
    exampleGross,
    onSaved,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: AllowanceScaleDto | null
    companyId: string | null
    scales: AllowanceScaleDto[]
    exampleGross: number
    onSaved: () => Promise<void> | void
}) {
    const [form, setForm] = React.useState<ScaleForm>(emptyForm)
    const [saving, setSaving] = React.useState(false)

    React.useEffect(() => {
        if (!open) return
        setForm(
            editing
                ? {
                      code: editing.code,
                      name: editing.name,
                      month: toMonth(editing.effectiveFrom),
                      medical: String(editing.medicalAllowance),
                      transport: String(editing.conveyanceAllowance),
                      food: String(editing.foodAllowance),
                      divisor: String(editing.basicDivisor),
                      notes: editing.notes ?? "",
                  }
                : emptyForm(),
        )
    }, [open, editing])

    const set = (key: keyof ScaleForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value }))

    const medical = Number(form.medical) || 0
    const transport = Number(form.transport) || 0
    const food = Number(form.food) || 0
    const divisor = Number(form.divisor) || 0
    const b = breakup(exampleGross, medical, transport, food, divisor)

    // What the timeline will look like after saving: shown so the automatic close is never a surprise.
    const start = `${form.month}-01`
    const others = scales.filter((s) => s.status === "Active" && s.id !== editing?.id)
    const previous = others.filter((s) => s.effectiveFrom < start).sort((a, b2) => b2.effectiveFrom.localeCompare(a.effectiveFrom))[0]
    const next = others.filter((s) => s.effectiveFrom > start).sort((a, b2) => a.effectiveFrom.localeCompare(b2.effectiveFrom))[0]
    const clash = others.find((s) => s.effectiveFrom === start)
    const dayBefore = (iso: string) => format(subDays(parseISO(iso), 1), "MMMM yyyy")

    const save = async () => {
        if (clash) {
            toast.error(`${clash.code} already starts in ${monthLabel(start)}.`)
            return
        }
        const body: UpsertAllowanceScaleRequest = {
            companyId: editing ? editing.companyId : companyId,
            code: form.code,
            name: form.name,
            effectiveFrom: start,
            medicalAllowance: medical,
            conveyanceAllowance: transport,
            foodAllowance: food,
            basicDivisor: divisor,
            notes: form.notes || null,
            expectedVersion: editing?.version,
        }
        setSaving(true)
        try {
            if (editing) await payrollService.updateAllowanceScale(editing.id, body)
            else await payrollService.createAllowanceScale(body)
            toast.success(editing ? "Allowance scale saved" : "Allowance scale created")
            onOpenChange(false)
            await onSaved()
        } catch (error) {
            toast.error(getHttpErrorMessage(error, "Could not save the allowance scale"))
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="w-full gap-0 sm:max-w-lg">
                <SheetHeader className="border-b">
                    <SheetTitle>{editing ? `Edit ${editing.code}` : "New allowance scale"}</SheetTitle>
                    <SheetDescription>
                        Fixed allowances from the chosen month. The previous scale&apos;s &quot;salary in last&quot; month updates automatically.
                    </SheetDescription>
                </SheetHeader>
                <div className="flex-1 space-y-4 overflow-y-auto p-4">
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Code">
                            <Input value={form.code} onChange={set("code")} placeholder="WAGE_2028" className="font-mono uppercase" />
                        </Field>
                        <Field label="Name">
                            <Input value={form.name} onChange={set("name")} placeholder="Wage scale 2028" />
                        </Field>
                    </div>
                    <Field label="Effective from (first payroll month)">
                        <MonthYearSelect value={form.month} onChange={(month) => setForm((f) => ({ ...f, month }))} />
                    </Field>
                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Medical">
                            <Input type="number" min={0} value={form.medical} onChange={set("medical")} />
                        </Field>
                        <Field label="Transport">
                            <Input type="number" min={0} value={form.transport} onChange={set("transport")} />
                        </Field>
                        <Field label="Food">
                            <Input type="number" min={0} value={form.food} onChange={set("food")} />
                        </Field>
                    </div>
                    <Field label="Basic divisor">
                        <Input type="number" min={0.1} step="0.01" value={form.divisor} onChange={set("divisor")} className="w-32" />
                    </Field>
                    <Field label="Notes">
                        <Textarea value={form.notes} onChange={set("notes")} rows={2} placeholder="Gazette reference, approval note…" />
                    </Field>

                    <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                        <p className="mb-2 text-xs font-semibold text-muted-foreground">For a gross of ৳ {tk(exampleGross)}</p>
                        <div className="grid grid-cols-3 gap-2 text-center">
                            <Mini label="Allowance" value={b.allowance} />
                            <Mini label="Basic" value={b.basic} />
                            <Mini label="House rent" value={b.houseRent} />
                        </div>
                        {b.basic < 0 && <p className="mt-2 text-xs text-destructive">Allowances are more than this gross salary.</p>}
                    </div>

                    <div
                        className={cn(
                            "space-y-1 rounded-lg border p-3 text-xs",
                            clash ? "border-destructive/40 bg-destructive/5 text-destructive" : "bg-primary/5",
                        )}
                    >
                        <p className="font-semibold">After saving</p>
                        {clash ? (
                            <p>{clash.code} already starts in {monthLabel(start)}. Pick another month or edit that scale.</p>
                        ) : (
                            <>
                                <p>
                                    This scale applies from {monthLabel(start)} to {next ? dayBefore(next.effectiveFrom) : "running"}.
                                </p>
                                {previous && (
                                    <p>
                                        {previous.code}&apos;s salary in last becomes {dayBefore(start)}
                                        {previous.effectiveTo && toMonth(previous.effectiveTo) !== format(subDays(parseISO(start), 1), "yyyy-MM")
                                            ? ` (was ${monthLabel(previous.effectiveTo)})`
                                            : !previous.effectiveTo
                                              ? " (was running)"
                                              : ""}
                                        .
                                    </p>
                                )}
                            </>
                        )}
                    </div>
                </div>
                <SheetFooter className="flex-row justify-end gap-2 border-t">
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                        Cancel
                    </Button>
                    <Button onClick={save} disabled={saving || !form.code.trim() || !form.name.trim() || divisor <= 0 || Boolean(clash)}>
                        {saving && <IconLoader className="mr-2 size-4 animate-spin" />}
                        {editing ? "Save changes" : "Create scale"}
                    </Button>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{label}</Label>
            {children}
        </div>
    )
}

function Mini({ label, value }: { label: string; value: number }) {
    return (
        <div className="rounded-md bg-background px-2 py-1.5">
            <div className="text-[11px] text-muted-foreground">{label}</div>
            <div className="font-semibold tabular-nums">{tk(value)}</div>
        </div>
    )
}

const ACTION_TONE: Record<string, string> = {
    Created: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    Updated: "bg-sky-500/10 text-sky-700 dark:text-sky-400",
    AutoClosed: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
    Reopened: "bg-violet-500/10 text-violet-700 dark:text-violet-400",
    Activated: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    Deactivated: "bg-muted text-muted-foreground",
}

function ScaleHistoryDialog({ scale, onOpenChange }: { scale: AllowanceScaleDto | null; onOpenChange: (open: boolean) => void }) {
    const [rows, setRows] = React.useState<AllowanceScaleHistoryDto[]>([])
    const [loading, setLoading] = React.useState(false)

    React.useEffect(() => {
        if (!scale) return
        setLoading(true)
        payrollService
            .getAllowanceScaleHistory(scale.id)
            .then(setRows)
            .catch((error) => toast.error(getHttpErrorMessage(error, "Failed to load history")))
            .finally(() => setLoading(false))
    }, [scale])

    return (
        <Dialog open={Boolean(scale)} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>History of {scale?.code}</DialogTitle>
                    <DialogDescription>Every change, including automatic closes when a newer scale starts.</DialogDescription>
                </DialogHeader>
                {loading ? (
                    <IconLoader className="mx-auto size-5 animate-spin text-primary" />
                ) : rows.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                        No changes recorded yet. Seeded scales have history from their first change.
                    </p>
                ) : (
                    <ol className="max-h-[60vh] space-y-3 overflow-y-auto">
                        {rows.map((h) => (
                            <li key={h.id} className="rounded-lg border p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", ACTION_TONE[h.action] ?? "bg-muted")}>{h.action}</span>
                                    <span className="text-xs text-muted-foreground">
                                        v{h.version} · {format(new Date(h.changedAt), "dd MMM yyyy, hh:mm a")}
                                    </span>
                                </div>
                                {h.summary && <p className="mt-1.5 text-sm">{h.summary}</p>}
                            </li>
                        ))}
                    </ol>
                )}
            </DialogContent>
        </Dialog>
    )
}
