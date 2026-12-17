"use client"

import * as React from "react"
import {
    IconCopy,
    IconEdit,
    IconHistory,
    IconPlayerPause,
    IconPlayerPlay,
    IconPlus,
    IconRefresh,
    IconShieldCheck,
    IconTrash,
} from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { NativeSelect } from "@/components/ui/native-select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { payrollService } from "@/lib/services/payroll"
import type {
    BillPayMode,
    CompanyPayrollPolicyAssignmentDto,
    DesignationRateDto,
    PayrollPolicyHistoryDto,
    PayrollPolicyTemplateDto,
    PolicyPreviewResultDto,
    UpsertPayrollPolicyTemplateRequest,
} from "@/lib/services/payroll-types"
import { companyService, type Company } from "@/lib/services/company"
import { useAuth } from "@/components/providers/auth-provider"
import { getHttpErrorMessage } from "@/lib/api-response"
import { LoadingOverlay } from "@/components/loading-state"
import { cn } from "@/lib/utils"
import { AllowanceScalesPanel } from "@/components/payroll/allowance-scales-panel"
import { organogramService } from "@/lib/services/organogram"

type PolicyForm = UpsertPayrollPolicyTemplateRequest
type StatusFilter = "Active" | "Inactive" | "All"

const EMPTY_POLICY: PolicyForm = {
    policyCode: "",
    policyName: "",
    description: "",
    complianceMode: "FullCompliance",
    fixedMedical: 750,
    fixedFood: 1250,
    fixedConveyance: 450,
    basicDivisor: 1.5,
    monthDayCalculationType: "FixedDays",
    fixedMonthDays: 30,
    otBase: "Basic",
    otDivisor: 208,
    otMultiplier: 2,
    absentBase: "Basic",
    absentDayDivisor: "FixedDays",
    fixedAbsentDays: 30,
    requireAttendanceApproval: true,
    allowAbsentDeduction: true,
    allowLateDeduction: false,
    allowOvertime: true,
    allowTiffinBill: false,
    allowNightBill: false,
    allowAttendanceBonus: false,
    allowEarnLeaveEncashment: true,
    allowFestivalBonus: true,
    attendanceBonusAmount: 500,
    allowedLateDaysForBonus: 0,
    tiffinRatePerDay: 50,
    nightBillRatePerDay: 100,
    holidayBillRatePerDay: 150,
    nightBillPayMode: "Daily",
    holidayBillPayMode: "Daily",
    designationRates: [],
}

const FIELD_LABELS: Record<string, string> = {
    policyName: "Name",
    description: "Description",
    status: "Status",
    complianceMode: "Compliance mode",
    fixedMedical: "Medical allowance",
    fixedFood: "Food allowance",
    fixedConveyance: "Conveyance",
    basicDivisor: "Basic divisor",
    monthDayCalculationType: "Month days",
    fixedMonthDays: "Fixed month days",
    otBase: "OT base",
    otDivisor: "OT divisor",
    otMultiplier: "OT multiplier",
    absentBase: "Absent base",
    absentDayDivisor: "Absent divisor",
    fixedAbsentDays: "Fixed absent days",
    requireAttendanceApproval: "Require approved attendance",
    allowAbsentDeduction: "Absent deduction",
    allowLateDeduction: "Late deduction",
    allowOvertime: "Overtime",
    allowTiffinBill: "Tiffin bill",
    allowNightBill: "Night bill",
    allowAttendanceBonus: "Attendance bonus",
    allowEarnLeaveEncashment: "Earn leave encashment",
    allowFestivalBonus: "Festival bonus",
    attendanceBonusAmount: "Attendance bonus amount",
    allowedLateDaysForBonus: "Late days allowed for bonus",
    tiffinRatePerDay: "Tiffin rate / day",
    nightBillRatePerDay: "Night bill rate / day",
    holidayBillRatePerDay: "Holiday bill rate / day",
    nightBillPayMode: "Night bill paid",
    holidayBillPayMode: "Holiday bill paid",
    designationRates: "Designation rates",
}

const money = (n: number | null | undefined) =>
    (n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function toForm(t: PayrollPolicyTemplateDto): PolicyForm {
    return {
        policyCode: t.policyCode,
        policyName: t.policyName,
        description: t.description ?? "",
        complianceMode: t.complianceMode,
        fixedMedical: t.fixedMedical,
        fixedFood: t.fixedFood,
        fixedConveyance: t.fixedConveyance,
        basicDivisor: t.basicDivisor,
        monthDayCalculationType: t.monthDayCalculationType,
        fixedMonthDays: t.fixedMonthDays ?? 30,
        otBase: t.otBase,
        otDivisor: t.otDivisor,
        otMultiplier: t.otMultiplier,
        absentBase: t.absentBase,
        absentDayDivisor: t.absentDayDivisor,
        fixedAbsentDays: t.fixedAbsentDays ?? 30,
        requireAttendanceApproval: t.requireAttendanceApproval,
        allowAbsentDeduction: t.allowAbsentDeduction,
        allowLateDeduction: t.allowLateDeduction,
        allowOvertime: t.allowOvertime,
        allowTiffinBill: t.allowTiffinBill,
        allowNightBill: t.allowNightBill,
        allowAttendanceBonus: t.allowAttendanceBonus,
        allowEarnLeaveEncashment: t.allowEarnLeaveEncashment,
        allowFestivalBonus: t.allowFestivalBonus,
        attendanceBonusAmount: t.attendanceBonusAmount,
        allowedLateDaysForBonus: t.allowedLateDaysForBonus,
        tiffinRatePerDay: t.tiffinRatePerDay,
        nightBillRatePerDay: t.nightBillRatePerDay,
        holidayBillRatePerDay: t.holidayBillRatePerDay ?? 150,
        nightBillPayMode: t.nightBillPayMode ?? (t.allowNightBill ? "Salary" : "Daily"),
        holidayBillPayMode: t.holidayBillPayMode ?? "Daily",
        designationRates: t.designationRates ?? [],
        expectedVersion: t.version,
    }
}

/** Designation names match ignoring case and extra spaces, the same as the server. */
const designationKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase()

const hasAnyRate = (r: DesignationRateDto) => r.attendanceBonus != null || r.nightBillRate != null || r.holidayBillRate != null

/**
 * What is sent on save: code normalised, night-bill flag following its pay mode, and only designation rows
 * that have a name and at least one amount (an empty row means "use the defaults", which needs no row).
 */
function toPayload(form: PolicyForm): PolicyForm {
    return {
        ...form,
        policyCode: form.policyCode.trim().toUpperCase().replace(/\s+/g, "_"),
        allowNightBill: form.nightBillPayMode === "Salary",
        designationRates: form.designationRates
            .map((r) => ({ ...r, designation: r.designation.trim().replace(/\s+/g, " ") }))
            .filter((r) => r.designation && hasAnyRate(r))
            // Same order as the server stores them, so editing a row and back is not a change.
            .sort((a, b) => a.designation.localeCompare(b.designation, undefined, { sensitivity: "base" })),
    }
}

function facilities(t: PayrollPolicyTemplateDto) {
    return [
        t.allowOvertime && "OT",
        t.allowAbsentDeduction && "Absent",
        t.allowLateDeduction && "Late",
        t.allowAttendanceBonus && "Att. bonus",
        t.allowTiffinBill && "Tiffin",
        t.nightBillPayMode === "Salary" && "Night in salary",
        t.holidayBillPayMode === "Salary" && "Holiday in salary",
        (t.designationRates?.length ?? 0) > 0 && `${t.designationRates!.length} designation rates`,
        t.allowEarnLeaveEncashment && "EL encash",
        t.allowFestivalBonus && "Festival",
    ].filter(Boolean) as string[]
}

export default function PayrollPoliciesPage() {
    const { user } = useAuth()
    const [templates, setTemplates] = React.useState<PayrollPolicyTemplateDto[]>([])
    const [companies, setCompanies] = React.useState<Company[]>([])
    const [assignments, setAssignments] = React.useState<Record<string, CompanyPayrollPolicyAssignmentDto | null>>({})
    const [loading, setLoading] = React.useState(true)
    const [refreshing, setRefreshing] = React.useState(false)
    const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("Active")

    const [editorOpen, setEditorOpen] = React.useState(false)
    const [editing, setEditing] = React.useState<PayrollPolicyTemplateDto | null>(null)
    const [historyFor, setHistoryFor] = React.useState<PayrollPolicyTemplateDto | null>(null)
    const [statusTarget, setStatusTarget] = React.useState<PayrollPolicyTemplateDto | null>(null)
    const [statusSaving, setStatusSaving] = React.useState(false)
    const [seed, setSeed] = React.useState<PolicyForm>(EMPTY_POLICY)

    const loadData = React.useCallback(async () => {
        const [templateList, companyList] = await Promise.all([
            payrollService.getPayrollPolicyTemplates(true),
            companyService.getAll(),
        ])
        setTemplates(templateList)
        setCompanies(companyList)
        const entries = await Promise.all(
            companyList.map(async (c) => {
                try {
                    return [c.entityId, await payrollService.getAdminCompanyPayrollPolicy(c.entityId)] as const
                } catch {
                    return [c.entityId, null] as const
                }
            }),
        )
        setAssignments(Object.fromEntries(entries))
    }, [])

    React.useEffect(() => {
        setLoading(true)
        loadData()
            .catch((err) => toast.error(getHttpErrorMessage(err, "Failed to load payroll policies")))
            .finally(() => setLoading(false))
    }, [loadData])

    const handleRefresh = async () => {
        setRefreshing(true)
        try {
            await loadData()
        } catch (err) {
            toast.error(getHttpErrorMessage(err, "Failed to refresh"))
        } finally {
            setRefreshing(false)
        }
    }

    const openCreate = (from?: PayrollPolicyTemplateDto) => {
        setEditing(null)
        setSeed(
            from
                ? { ...toForm(from), policyCode: `${from.policyCode}_COPY`, policyName: `${from.policyName} (copy)`, expectedVersion: null }
                : EMPTY_POLICY,
        )
        setEditorOpen(true)
    }

    const openEdit = (t: PayrollPolicyTemplateDto) => {
        setEditing(t)
        setSeed(toForm(t))
        setEditorOpen(true)
    }

    const onSaved = (saved: PayrollPolicyTemplateDto) => {
        setTemplates((prev) => {
            const rest = prev.filter((x) => x.id !== saved.id)
            return [...rest, saved].sort((a, b) => a.policyCode.localeCompare(b.policyCode))
        })
        setEditorOpen(false)
    }

    const confirmStatusChange = async () => {
        if (!statusTarget) return
        const next = statusTarget.status === "Active" ? "Inactive" : "Active"
        setStatusSaving(true)
        try {
            const saved = await payrollService.setPayrollPolicyTemplateStatus(statusTarget.id, next)
            setTemplates((prev) => prev.map((x) => (x.id === saved.id ? saved : x)))
            toast.success(next === "Active" ? "Policy activated" : "Policy deactivated")
            setStatusTarget(null)
        } catch (err) {
            toast.error(getHttpErrorMessage(err, "Failed to change policy status"))
        } finally {
            setStatusSaving(false)
        }
    }

    const visible = templates.filter((t) => statusFilter === "All" || t.status === statusFilter)
    const counts = {
        Active: templates.filter((t) => t.status === "Active").length,
        Inactive: templates.filter((t) => t.status !== "Active").length,
        All: templates.length,
    }

    if (loading) {
        return <LoadingOverlay message="Loading payroll policies..." />
    }

    return (
        <div className="container py-8 space-y-6 animate-in fade-in duration-500">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                        <IconShieldCheck className="size-7 text-primary" />
                        Payroll Policies
                    </h1>
                    <p className="text-muted-foreground text-sm">
                        Create and edit the salary rules each company is processed with. Every save is versioned.
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing}>
                        <IconRefresh className={cn("size-4 mr-2", refreshing && "animate-spin")} />
                        Refresh
                    </Button>
                    <Button size="sm" onClick={() => openCreate()}>
                        <IconPlus className="size-4 mr-2" />
                        New policy
                    </Button>
                </div>
            </div>

            <Tabs defaultValue="policies" className="space-y-4">
                <TabsList>
                    <TabsTrigger value="policies">Policies</TabsTrigger>
                    <TabsTrigger value="assignment">Company assignment</TabsTrigger>
                    <TabsTrigger value="allowances">Allowance scales</TabsTrigger>
                    <TabsTrigger value="attendance-bonus">Attendance Bonus</TabsTrigger>
                </TabsList>

                <TabsContent value="policies">
                    <Card className="shadow-none">
                        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <CardTitle className="text-lg">Policy templates</CardTitle>
                                <CardDescription>Salary structure, overtime, deduction and allowance rules</CardDescription>
                            </div>
                            <div className="inline-flex rounded-md border p-0.5">
                                {(["Active", "Inactive", "All"] as StatusFilter[]).map((s) => (
                                    <Button
                                        key={s}
                                        size="sm"
                                        variant={statusFilter === s ? "secondary" : "ghost"}
                                        className="h-7"
                                        onClick={() => setStatusFilter(s)}
                                    >
                                        {s} <span className="ml-1 text-muted-foreground">{counts[s]}</span>
                                    </Button>
                                ))}
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="border-b text-left text-muted-foreground">
                                            <th className="py-2 pr-4 font-medium">Policy</th>
                                            <th className="py-2 pr-4 font-medium">Mode</th>
                                            <th className="py-2 pr-4 font-medium">Rules</th>
                                            <th className="py-2 pr-4 font-medium">Facilities</th>
                                            <th className="py-2 pr-4 font-medium text-center">Ver.</th>
                                            <th className="py-2 pr-4 font-medium text-center">Companies</th>
                                            <th className="py-2 pr-4 font-medium">Status</th>
                                            <th className="py-2 font-medium text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {visible.length === 0 && (
                                            <tr>
                                                <td colSpan={8} className="py-10 text-center text-muted-foreground">
                                                    No {statusFilter === "All" ? "" : statusFilter.toLowerCase()} policies.
                                                </td>
                                            </tr>
                                        )}
                                        {visible.map((t) => (
                                            <tr key={t.id} className="border-b last:border-0 align-top">
                                                <td className="py-3 pr-4 min-w-56">
                                                    <div className="font-medium">{t.policyName}</div>
                                                    <div className="font-mono text-xs text-muted-foreground">{t.policyCode}</div>
                                                    {t.description && (
                                                        <div className="mt-1 text-xs text-muted-foreground line-clamp-2">{t.description}</div>
                                                    )}
                                                </td>
                                                <td className="py-3 pr-4">
                                                    <Badge variant={t.complianceMode === "FullCompliance" ? "default" : "secondary"}>
                                                        {t.complianceMode === "FullCompliance" ? "Compliance" : "Non-compliance"}
                                                    </Badge>
                                                </td>
                                                <td className="py-3 pr-4 text-xs text-muted-foreground max-w-80">{t.summary}</td>
                                                <td className="py-3 pr-4">
                                                    <div className="flex flex-wrap gap-1 max-w-56">
                                                        {facilities(t).map((f) => (
                                                            <Badge key={f} variant="outline" className="font-normal">
                                                                {f}
                                                            </Badge>
                                                        ))}
                                                    </div>
                                                </td>
                                                <td className="py-3 pr-4 text-center tabular-nums">v{t.version}</td>
                                                <td className="py-3 pr-4 text-center tabular-nums">{t.assignedCompanyCount}</td>
                                                <td className="py-3 pr-4">
                                                    <Badge
                                                        variant="outline"
                                                        className={cn(
                                                            t.status === "Active"
                                                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                : "text-muted-foreground",
                                                        )}
                                                    >
                                                        {t.status}
                                                    </Badge>
                                                </td>
                                                <td className="py-3">
                                                    <div className="flex justify-end gap-1">
                                                        <Button size="icon-sm" variant="ghost" title="Edit" onClick={() => openEdit(t)}>
                                                            <IconEdit className="size-4" />
                                                        </Button>
                                                        <Button size="icon-sm" variant="ghost" title="Duplicate as new policy" onClick={() => openCreate(t)}>
                                                            <IconCopy className="size-4" />
                                                        </Button>
                                                        <Button size="icon-sm" variant="ghost" title="Version history" onClick={() => setHistoryFor(t)}>
                                                            <IconHistory className="size-4" />
                                                        </Button>
                                                        <Button
                                                            size="icon-sm"
                                                            variant="ghost"
                                                            title={t.status === "Active" ? "Deactivate" : "Activate"}
                                                            onClick={() => setStatusTarget(t)}
                                                        >
                                                            {t.status === "Active" ? (
                                                                <IconPlayerPause className="size-4" />
                                                            ) : (
                                                                <IconPlayerPlay className="size-4" />
                                                            )}
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="assignment">
                    <CompanyAssignment
                        templates={templates.filter((t) => t.status === "Active")}
                        companies={companies}
                        assignments={assignments}
                        userId={user?.id ?? null}
                        onAssigned={(companyId, a) => {
                            setAssignments((prev) => ({ ...prev, [companyId]: a }))
                            loadData().catch(() => undefined)
                        }}
                    />
                </TabsContent>

                <TabsContent value="allowances">
                    <AllowanceScalesPanel companies={companies} />
                </TabsContent>

                <TabsContent value="attendance-bonus">
                    <AttendanceBonusTab
                        templates={templates}
                        onSaved={(saved) =>
                            setTemplates((prev) =>
                                [...prev.filter((x) => x.id !== saved.id), saved].sort((a, b) => a.policyCode.localeCompare(b.policyCode)),
                            )
                        }
                    />
                </TabsContent>
            </Tabs>

            <PolicyEditor
                open={editorOpen}
                onOpenChange={setEditorOpen}
                editing={editing}
                initial={seed}
                onSaved={onSaved}
            />

            <PolicyHistoryDialog policy={historyFor} onOpenChange={(o) => !o && setHistoryFor(null)} />

            <AlertDialog open={!!statusTarget} onOpenChange={(o) => !o && setStatusTarget(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {statusTarget?.status === "Active" ? "Deactivate" : "Activate"} {statusTarget?.policyName}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {statusTarget?.status === "Active"
                                ? statusTarget.assignedCompanyCount > 0
                                    ? `It is assigned to ${statusTarget.assignedCompanyCount} company(ies). Assign them another policy first.`
                                    : "It can no longer be assigned to companies. Past payroll keeps its record of this policy."
                                : "It becomes available for company assignment again."}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={statusSaving}>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={confirmStatusChange} disabled={statusSaving}>
                            {statusSaving ? "Saving..." : statusTarget?.status === "Active" ? "Deactivate" : "Activate"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    )
}

/* ---------------------------------------------------------------- editor */

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
    return (
        <section className="rounded-lg border p-4 space-y-4">
            <div>
                <h3 className="text-sm font-semibold">{title}</h3>
                {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
            </div>
            {children}
        </section>
    )
}

function NumberField({
    label,
    value,
    onChange,
    step = "0.01",
    min = 0,
    disabled,
    hint,
}: {
    label: string
    value: number | null | undefined
    onChange: (v: number) => void
    step?: string
    min?: number
    disabled?: boolean
    hint?: string
}) {
    const [text, setText] = React.useState(value == null ? "" : String(value))
    React.useEffect(() => {
        setText((prev) => (Number(prev) === value ? prev : value == null ? "" : String(value)))
    }, [value])
    return (
        <div className="space-y-1.5">
            <Label className="text-xs">{label}</Label>
            <Input
                type="number"
                inputMode="decimal"
                step={step}
                min={min}
                value={text}
                disabled={disabled}
                onChange={(e) => {
                    setText(e.target.value)
                    const n = Number(e.target.value)
                    onChange(Number.isFinite(n) ? n : 0)
                }}
            />
            {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
        </div>
    )
}

function SelectField({
    label,
    value,
    onChange,
    options,
}: {
    label: string
    value: string
    onChange: (v: string) => void
    options: { value: string; label: string }[]
}) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs">{label}</Label>
            <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
                {options.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </NativeSelect>
        </div>
    )
}

function ToggleRow({
    label,
    description,
    checked,
    onChange,
    children,
}: {
    label: string
    description?: string
    checked: boolean
    onChange: (v: boolean) => void
    children?: React.ReactNode
}) {
    return (
        <div className="rounded-md border bg-muted/20 p-3 space-y-3">
            <label className="flex items-start justify-between gap-3 cursor-pointer">
                <span>
                    <span className="text-sm font-medium">{label}</span>
                    {description && <span className="block text-xs text-muted-foreground">{description}</span>}
                </span>
                <Switch checked={checked} onCheckedChange={(v) => onChange(!!v)} />
            </label>
            {checked && children}
        </div>
    )
}

function PolicyEditor({
    open,
    onOpenChange,
    editing,
    initial,
    onSaved,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    editing: PayrollPolicyTemplateDto | null
    initial: PolicyForm
    onSaved: (saved: PayrollPolicyTemplateDto) => void
}) {
    const [form, setForm] = React.useState<PolicyForm>(initial)
    const [saving, setSaving] = React.useState(false)
    const [errors, setErrors] = React.useState<string[]>([])

    React.useEffect(() => {
        if (open) {
            setForm(initial)
            setErrors([])
        }
    }, [open, initial])

    const set = <K extends keyof PolicyForm>(key: K, value: PolicyForm[K]) =>
        setForm((prev) => ({ ...prev, [key]: value }))

    const fixedTotal = (form.fixedMedical || 0) + (form.fixedFood || 0) + (form.fixedConveyance || 0)

    const save = async () => {
        setSaving(true)
        setErrors([])
        try {
            const payload = toPayload(form)
            const saved = editing
                ? await payrollService.updatePayrollPolicyTemplate(editing.id, payload)
                : await payrollService.createPayrollPolicyTemplate(payload)
            toast.success(editing ? `Saved as version ${saved.version}` : "Policy created")
            onSaved(saved)
        } catch (err) {
            const message = getHttpErrorMessage(err, "Failed to save policy")
            setErrors([message])
            toast.error(message)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="w-full data-[side=right]:sm:max-w-6xl overflow-hidden">
                <SheetHeader>
                    <SheetTitle>{editing ? `Edit ${editing.policyName}` : "New payroll policy"}</SheetTitle>
                    <SheetDescription>
                        {editing
                            ? `Saving creates version ${editing.version + 1}. ${
                                  editing.assignedCompanyCount > 0
                                      ? `${editing.assignedCompanyCount} company(ies) will use it from their next payroll processing; approved or paid months are not recalculated.`
                                      : "No company uses it yet."
                              }`
                            : "Set the rules, check the preview, then save. Assign it to a company from the Company assignment tab."}
                    </SheetDescription>
                </SheetHeader>

                <div className="grid flex-1 min-h-0 gap-4 lg:grid-cols-[1fr_340px]">
                    <div className="min-h-0 overflow-y-auto space-y-4 pb-4 pr-1">
                        <Section title="General">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <Label className="text-xs">Policy code</Label>
                                    <Input
                                        value={form.policyCode}
                                        disabled={!!editing}
                                        placeholder="e.g. UNITY_COMPLIANCE_V2"
                                        className="font-mono uppercase"
                                        onChange={(e) => set("policyCode", e.target.value)}
                                    />
                                    <p className="text-[11px] text-muted-foreground">
                                        {editing ? "The code is fixed: payroll runs record it." : "Letters, digits and underscores."}
                                    </p>
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-xs">Policy name</Label>
                                    <Input value={form.policyName} onChange={(e) => set("policyName", e.target.value)} />
                                </div>
                                <SelectField
                                    label="Compliance mode"
                                    value={form.complianceMode}
                                    onChange={(v) => set("complianceMode", v)}
                                    options={[
                                        { value: "FullCompliance", label: "Full compliance" },
                                        { value: "NonCompliance", label: "Non-compliance" },
                                    ]}
                                />
                                <div className="sm:col-span-2 space-y-1.5">
                                    <Label className="text-xs">Description</Label>
                                    <Textarea
                                        rows={2}
                                        value={form.description ?? ""}
                                        onChange={(e) => set("description", e.target.value)}
                                        placeholder="Optional note on when to use this policy"
                                    />
                                </div>
                            </div>
                        </Section>

                        <Section
                            title="Salary structure"
                            description={`Basic = (Gross − ${money(fixedTotal)}) ÷ ${form.basicDivisor || 0}; house rent is the remainder.`}
                        >
                            <div className="grid gap-4 sm:grid-cols-4">
                                <NumberField label="Medical" value={form.fixedMedical} onChange={(v) => set("fixedMedical", v)} />
                                <NumberField label="Food" value={form.fixedFood} onChange={(v) => set("fixedFood", v)} />
                                <NumberField label="Conveyance" value={form.fixedConveyance} onChange={(v) => set("fixedConveyance", v)} />
                                <NumberField label="Basic divisor" step="0.0001" value={form.basicDivisor} onChange={(v) => set("basicDivisor", v)} />
                            </div>
                        </Section>

                        <Section title="Month days" description="Used for per-day salary and for prorating joiners and leavers.">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <SelectField
                                    label="Calculate month as"
                                    value={form.monthDayCalculationType}
                                    onChange={(v) => set("monthDayCalculationType", v)}
                                    options={[
                                        { value: "FixedDays", label: "Fixed number of days" },
                                        { value: "CalendarDays", label: "Calendar days of the month" },
                                        { value: "WorkingDays", label: "Working days" },
                                    ]}
                                />
                                {form.monthDayCalculationType === "FixedDays" && (
                                    <NumberField label="Days in month" step="1" min={1} value={form.fixedMonthDays} onChange={(v) => set("fixedMonthDays", v)} />
                                )}
                            </div>
                            <ToggleRow
                                label="Require approved attendance"
                                description="Payroll can only be processed after the month's attendance is approved."
                                checked={form.requireAttendanceApproval}
                                onChange={(v) => set("requireAttendanceApproval", v)}
                            />
                        </Section>

                        <Section title="Overtime">
                            <ToggleRow label="Pay overtime" checked={form.allowOvertime} onChange={(v) => set("allowOvertime", v)}>
                                <div className="grid gap-4 sm:grid-cols-3">
                                    <SelectField
                                        label="OT rate based on"
                                        value={form.otBase}
                                        onChange={(v) => set("otBase", v)}
                                        options={[
                                            { value: "Basic", label: "Basic salary" },
                                            { value: "Gross", label: "Gross salary" },
                                            { value: "Fixed", label: "Fixed rate per company" },
                                        ]}
                                    />
                                    {form.otBase !== "Fixed" && (
                                        <>
                                            <NumberField label="Divisor (hours)" value={form.otDivisor} onChange={(v) => set("otDivisor", v)} />
                                            <NumberField label="Multiplier" value={form.otMultiplier} onChange={(v) => set("otMultiplier", v)} />
                                        </>
                                    )}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    {form.otBase === "Fixed"
                                        ? "Each company sets its hourly OT rate when the policy is assigned."
                                        : `OT rate / hour = ${form.otBase} ÷ ${form.otDivisor || 0} × ${form.otMultiplier || 0}`}
                                </p>
                            </ToggleRow>
                        </Section>

                        <Section title="Deductions">
                            <ToggleRow
                                label="Absent deduction"
                                checked={form.allowAbsentDeduction}
                                onChange={(v) => set("allowAbsentDeduction", v)}
                            >
                                <div className="grid gap-4 sm:grid-cols-3">
                                    <SelectField
                                        label="Per-day amount from"
                                        value={form.absentBase}
                                        onChange={(v) => set("absentBase", v)}
                                        options={[
                                            { value: "Basic", label: "Basic salary" },
                                            { value: "Gross", label: "Gross salary" },
                                        ]}
                                    />
                                    <SelectField
                                        label="Divided by"
                                        value={form.absentDayDivisor}
                                        onChange={(v) => set("absentDayDivisor", v)}
                                        options={[
                                            { value: "FixedDays", label: "Fixed days" },
                                            { value: "CalendarDays", label: "Days of the month" },
                                        ]}
                                    />
                                    {form.absentDayDivisor === "FixedDays" && (
                                        <NumberField label="Days" step="1" min={1} value={form.fixedAbsentDays} onChange={(v) => set("fixedAbsentDays", v)} />
                                    )}
                                </div>
                            </ToggleRow>
                            <ToggleRow
                                label="Late deduction"
                                description="Each late day is deducted at the per-day absent rate."
                                checked={form.allowLateDeduction}
                                onChange={(v) => set("allowLateDeduction", v)}
                            />
                        </Section>

                        <Section title="Allowances and bonuses">
                            <div className="grid gap-3 md:grid-cols-2">
                                <ToggleRow label="Tiffin bill" checked={form.allowTiffinBill} onChange={(v) => set("allowTiffinBill", v)}>
                                    <NumberField label="Rate per approved day" value={form.tiffinRatePerDay} onChange={(v) => set("tiffinRatePerDay", v)} />
                                </ToggleRow>
                                <ToggleRow
                                    label="Earn leave encashment"
                                    description="Adds approved leave encashment to the month's pay."
                                    checked={form.allowEarnLeaveEncashment}
                                    onChange={(v) => set("allowEarnLeaveEncashment", v)}
                                />
                                <ToggleRow
                                    label="Festival bonus"
                                    description="Recorded on the policy for reference; festival bonus sheets are run from the Bonus pages."
                                    checked={form.allowFestivalBonus}
                                    onChange={(v) => set("allowFestivalBonus", v)}
                                />
                            </div>
                        </Section>

                        <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                            Attendance bonus, night bill and holiday bill (with rates by designation) are set in the{" "}
                            <span className="font-medium text-foreground">Attendance Bonus</span> tab. Saving here keeps them as they are.
                        </p>

                        {errors.length > 0 && (
                            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                                {errors.map((e) => (
                                    <div key={e}>{e}</div>
                                ))}
                            </div>
                        )}
                    </div>

                    <PolicyPreview form={form} />
                </div>

                <SheetFooter className="flex-row justify-end border-t">
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                        Cancel
                    </Button>
                    <Button onClick={save} disabled={saving}>
                        {saving ? "Saving..." : editing ? "Save new version" : "Create policy"}
                    </Button>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    )
}

/* ------------------------------------------------- attendance bonus and bills */

type SetField = <K extends keyof PolicyForm>(key: K, value: PolicyForm[K]) => void

/** Sorted, unique designation names from the organogram, for suggestions. Loaded once per page. */
let designationNamesCache: Promise<string[]> | null = null
function useDesignationNames() {
    const [names, setNames] = React.useState<string[]>([])
    React.useEffect(() => {
        let alive = true
        designationNamesCache ??= organogramService
            .getDesignations()
            .then((list) => {
                // One entry per name: the same designation exists in many sections and companies.
                const byKey = new Map<string, string>()
                for (const d of list) {
                    const name = (d.nameEn ?? "").trim().replace(/\s+/g, " ")
                    if (name && !byKey.has(designationKey(name))) byKey.set(designationKey(name), name)
                }
                return [...byKey.values()].sort((a, b) => a.localeCompare(b))
            })
            .catch(() => {
                designationNamesCache = null
                return []
            })
        designationNamesCache.then((n) => alive && setNames(n))
        return () => {
            alive = false
        }
    }, [])
    return names
}

/** A rate cell where blank means "use the policy default". */
function OptionalRate({
    value,
    placeholder,
    onChange,
    label,
}: {
    value: number | null | undefined
    placeholder: number
    onChange: (v: number | null) => void
    label: string
}) {
    return (
        <Input
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            aria-label={label}
            className="h-8 text-right tabular-nums"
            value={value ?? ""}
            placeholder={money(placeholder)}
            onChange={(e) => onChange(e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0))}
        />
    )
}

function PayModeSwitch({ value, onChange, label }: { value: BillPayMode; onChange: (v: BillPayMode) => void; label: string }) {
    return (
        <div className="space-y-1.5">
            <Label className="text-xs">{label}</Label>
            <div role="radiogroup" aria-label={label} className="grid grid-cols-2 rounded-md border p-0.5 text-xs">
                {(["Daily", "Salary"] as const).map((mode) => (
                    <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={value === mode}
                        onClick={() => onChange(mode)}
                        className={cn(
                            "rounded px-2 py-1.5 font-medium transition-colors",
                            value === mode ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted",
                        )}
                    >
                        {mode === "Daily" ? "Daily (bill sheet)" : "In salary"}
                    </button>
                ))}
            </div>
        </div>
    )
}

function AttendanceBonusAndBills({ form, set, saved }: { form: PolicyForm; set: SetField; saved?: DesignationRateDto[] }) {
    return (
        <Section
            title="Amounts and payment"
            description="Set a default amount, then a different amount for any designation. Blank designation cells use the default."
        >
            <div className="grid gap-3 md:grid-cols-3">
                <ToggleRow
                    label="Attendance bonus"
                    description="Paid in salary for a full month's work only, with no absence, LWP or missing punch. New joiners and leavers in the month do not get it."
                    checked={form.allowAttendanceBonus}
                    onChange={(v) => set("allowAttendanceBonus", v)}
                >
                    <div className="grid gap-3 grid-cols-2">
                        <NumberField label="Default amount" value={form.attendanceBonusAmount} onChange={(v) => set("attendanceBonusAmount", v)} />
                        <NumberField label="Late days allowed" step="1" value={form.allowedLateDaysForBonus} onChange={(v) => set("allowedLateDaysForBonus", v)} />
                    </div>
                </ToggleRow>
                <div className="rounded-md border bg-muted/20 p-3 space-y-3">
                    <div>
                        <span className="text-sm font-medium">Night bill</span>
                        <span className="block text-xs text-muted-foreground">Per night duty, from the night bill sheet.</span>
                    </div>
                    <NumberField label="Default rate per night" value={form.nightBillRatePerDay} onChange={(v) => set("nightBillRatePerDay", v)} />
                    <PayModeSwitch label="Paid" value={form.nightBillPayMode} onChange={(v) => set("nightBillPayMode", v)} />
                </div>
                <div className="rounded-md border bg-muted/20 p-3 space-y-3">
                    <div>
                        <span className="text-sm font-medium">Holiday bill</span>
                        <span className="block text-xs text-muted-foreground">Per holiday worked, from the holiday bill sheet.</span>
                    </div>
                    <NumberField label="Default rate per holiday" value={form.holidayBillRatePerDay} onChange={(v) => set("holidayBillRatePerDay", v)} />
                    <PayModeSwitch label="Paid" value={form.holidayBillPayMode} onChange={(v) => set("holidayBillPayMode", v)} />
                </div>
            </div>

            <p className="rounded-md border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">How bills are paid. </span>
                Daily (the default): night and holiday bills are paid from the bill sheets and are not part of salary.
                In salary: salary processing adds the month&rsquo;s processed bill sheet amounts to pay, so a bill is never paid twice.
                Process the bill sheet before salary. Only Super Admin can change this.
            </p>

            <DesignationRatesTable form={form} set={set} saved={saved} />
        </Section>
    )
}

type RateField = "attendanceBonus" | "nightBillRate" | "holidayBillRate"
const RATE_FIELDS: RateField[] = ["attendanceBonus", "nightBillRate", "holidayBillRate"]

/**
 * Every designation (from HR, plus any saved one HR no longer has), always listed with its saved amounts.
 * A blank amount uses the default. Only designations with an amount of their own are saved.
 */
function DesignationRatesTable({ form, set, saved }: { form: PolicyForm; set: SetField; saved?: DesignationRateDto[] }) {
    const designations = useDesignationNames()
    const rows = form.designationRates
    const [search, setSearch] = React.useState("")
    const [onlyOwn, setOnlyOwn] = React.useState(false)
    const [extra, setExtra] = React.useState("")

    const rowByKey = new Map(rows.filter((r) => r.designation.trim()).map((r) => [designationKey(r.designation), r]))
    const savedByKey = new Map((saved ?? []).map((r) => [designationKey(r.designation), r]))

    // All names: HR designations, then saved or added ones HR doesn't list.
    const names = new Map<string, string>()
    for (const d of designations) names.set(designationKey(d), d)
    for (const r of [...(saved ?? []), ...rows]) {
        const key = designationKey(r.designation)
        if (key && !names.has(key)) names.set(key, r.designation.trim())
    }
    const all = [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]))

    const term = search.trim().toLowerCase()
    const visible = all.filter(([key, name]) => {
        if (term && !name.toLowerCase().includes(term)) return false
        if (onlyOwn) {
            const r = rowByKey.get(key)
            return !!r && hasAnyRate(r)
        }
        return true
    })
    const withRates = rows.filter((r) => r.designation.trim() && hasAnyRate(r)).length

    const setRate = (key: string, name: string, field: RateField, value: number | null) => {
        const current = rowByKey.get(key)
        const next = { ...(current ?? { designation: name, attendanceBonus: null, nightBillRate: null, holidayBillRate: null }), [field]: value }
        const others = rows.filter((r) => designationKey(r.designation) !== key)
        // A row with every amount blank uses the defaults: drop it so it isn't a change.
        set("designationRates", hasAnyRate(next) ? [...others, next] : others)
    }
    const clear = (key: string) => set("designationRates", rows.filter((r) => designationKey(r.designation) !== key))

    const sameAsSaved = (a?: DesignationRateDto, b?: DesignationRateDto) =>
        RATE_FIELDS.every((f) => (a?.[f] ?? null) === (b?.[f] ?? null))

    const addExtra = () => {
        const name = extra.trim().replace(/\s+/g, " ")
        if (!name) return
        const key = designationKey(name)
        if (!names.has(key)) set("designationRates", [...rows, { designation: name, attendanceBonus: form.attendanceBonusAmount, nightBillRate: null, holidayBillRate: null }])
        setSearch(name)
        setExtra("")
    }

    return (
        <div className="rounded-md border">
            <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
                <div className="mr-auto text-sm font-medium">
                    Rates by designation{" "}
                    <span className="font-normal text-muted-foreground">
                        ({all.length} designations · {withRates} with own amounts · {all.length - withRates} using defaults)
                    </span>
                </div>
                <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search designation"
                    aria-label="Search designation"
                    className="h-8 w-48"
                />
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Switch checked={onlyOwn} onCheckedChange={setOnlyOwn} aria-label="Show only designations with own amounts" />
                    Own amounts only
                </label>
            </div>
            <div className="max-h-[28rem] overflow-auto">
                <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10 bg-background text-xs text-muted-foreground">
                        <tr className="border-b">
                            <th className="px-3 py-2 text-left font-medium">Designation</th>
                            <th className="px-2 py-2 text-right font-medium">Attendance bonus</th>
                            <th className="px-2 py-2 text-right font-medium">Night bill / night</th>
                            <th className="px-2 py-2 text-right font-medium">Holiday bill / day</th>
                            <th className="px-2 py-2 text-left font-medium">Status</th>
                            <th className="w-10" />
                        </tr>
                    </thead>
                    <tbody>
                        {visible.length === 0 && (
                            <tr>
                                <td colSpan={6} className="px-3 py-6 text-center text-xs text-muted-foreground">
                                    {all.length === 0 ? "Loading designations..." : "No designation matches."}
                                </td>
                            </tr>
                        )}
                        {visible.map(([key, name]) => {
                            const r = rowByKey.get(key)
                            const s = savedByKey.get(key)
                            const own = !!r && hasAnyRate(r)
                            const status = !sameAsSaved(r, s) ? "changed" : s && hasAnyRate(s) ? "saved" : "default"
                            return (
                                <tr key={key} className={cn("border-b last:border-0", status === "changed" && "bg-amber-500/5")}>
                                    <td className="px-3 py-1.5 font-medium">{name}</td>
                                    <td className="px-2 py-1.5">
                                        <OptionalRate label={`${name} attendance bonus`} value={r?.attendanceBonus ?? null} placeholder={form.attendanceBonusAmount} onChange={(v) => setRate(key, name, "attendanceBonus", v)} />
                                    </td>
                                    <td className="px-2 py-1.5">
                                        <OptionalRate label={`${name} night bill rate`} value={r?.nightBillRate ?? null} placeholder={form.nightBillRatePerDay} onChange={(v) => setRate(key, name, "nightBillRate", v)} />
                                    </td>
                                    <td className="px-2 py-1.5">
                                        <OptionalRate label={`${name} holiday bill rate`} value={r?.holidayBillRate ?? null} placeholder={form.holidayBillRatePerDay} onChange={(v) => setRate(key, name, "holidayBillRate", v)} />
                                    </td>
                                    <td className="px-2 py-1.5">
                                        {status === "saved" && (
                                            <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">Saved</Badge>
                                        )}
                                        {status === "changed" && (
                                            <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">Changed</Badge>
                                        )}
                                        {status === "default" && <span className="text-xs text-muted-foreground">Default</span>}
                                    </td>
                                    <td className="px-1 py-1.5">
                                        {own && (
                                            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={`Use defaults for ${name}`} title="Use defaults" onClick={() => clear(key)}>
                                                <IconTrash className="size-4" />
                                            </Button>
                                        )}
                                    </td>
                                </tr>
                            )
                        })}
                    </tbody>
                </table>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
                <p className="mr-auto text-xs text-muted-foreground">
                    Blank amounts use the default (shown in grey). Only designations with their own amounts are saved.
                </p>
                <Input
                    value={extra}
                    onChange={(e) => setExtra(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addExtra())}
                    placeholder="Other designation"
                    aria-label="Add a designation not in HR"
                    className="h-8 w-44"
                />
                <Button type="button" size="sm" variant="outline" onClick={addExtra} disabled={!extra.trim()}>
                    <IconPlus className="size-4" /> Add
                </Button>
            </div>
        </div>
    )
}

/* ------------------------------------------------------- attendance bonus tab */

function AttendanceBonusTab({
    templates,
    onSaved,
}: {
    templates: PayrollPolicyTemplateDto[]
    onSaved: (saved: PayrollPolicyTemplateDto) => void
}) {
    const ordered = React.useMemo(
        () => [...templates].sort((a, b) => (a.status === b.status ? a.policyName.localeCompare(b.policyName) : a.status === "Active" ? -1 : 1)),
        [templates],
    )
    const [policyId, setPolicyId] = React.useState<string>(() => ordered.find((t) => t.assignedCompanyCount > 0)?.id ?? ordered[0]?.id ?? "")
    const policy = templates.find((t) => t.id === policyId) ?? null
    const baseline = React.useMemo(() => (policy ? toForm(policy) : null), [policy])
    const [form, setForm] = React.useState<PolicyForm | null>(baseline)
    const [saving, setSaving] = React.useState(false)
    const [error, setError] = React.useState<string | null>(null)

    // A different policy, or the same one saved elsewhere, starts the form again.
    React.useEffect(() => {
        setForm(baseline)
        setError(null)
    }, [baseline])

    const set: SetField = (key, value) => setForm((prev) => (prev ? { ...prev, [key]: value } : prev))
    const dirty = !!form && !!baseline && JSON.stringify(toPayload(form)) !== JSON.stringify(toPayload(baseline))

    const save = async () => {
        if (!policy || !form) return
        setSaving(true)
        setError(null)
        try {
            // Updated in place: the policy keeps its version.
            const saved = await payrollService.updatePayrollPolicyBonus(policy.id, toPayload(form))
            toast.success("Attendance bonus, night bill and holiday bill updated")
            onSaved(saved)
        } catch (err) {
            const message = getHttpErrorMessage(err, "Failed to save attendance bonus")
            setError(message)
            toast.error(message)
        } finally {
            setSaving(false)
        }
    }

    if (ordered.length === 0) {
        return (
            <Card className="shadow-none">
                <CardContent className="py-10 text-center text-sm text-muted-foreground">Create a payroll policy first.</CardContent>
            </Card>
        )
    }

    return (
        <Card className="shadow-none">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <CardTitle className="text-lg">Attendance bonus</CardTitle>
                    <CardDescription>
                        Attendance bonus, night bill and holiday bill for a policy, with a different amount per designation if needed.
                    </CardDescription>
                </div>
                <div className="w-full sm:w-80 space-y-1.5">
                    <Label className="text-xs">Policy</Label>
                    <NativeSelect
                        value={policyId}
                        disabled={saving}
                        onChange={(e) => {
                            if (dirty && !window.confirm("Discard unsaved changes to this policy?")) return
                            setPolicyId(e.target.value)
                        }}
                    >
                        {ordered.map((t) => (
                            <option key={t.id} value={t.id}>
                                {t.policyName} (v{t.version}){t.status !== "Active" ? " · inactive" : ""}
                                {t.assignedCompanyCount > 0 ? ` · ${t.assignedCompanyCount} company` : ""}
                            </option>
                        ))}
                    </NativeSelect>
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                {policy && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="outline" className="font-mono">{policy.policyCode}</Badge>
                        <Badge variant={policy.status === "Active" ? "default" : "secondary"}>{policy.status}</Badge>
                        <span>
                            {policy.assignedCompanyCount > 0
                                ? `Used by ${policy.assignedCompanyCount} company(ies). Saving updates this version (v${policy.version}) in place; changes apply from their next salary processing, and approved or paid months are not recalculated.`
                                : `No company uses this policy yet. Saving updates this version (v${policy.version}) in place.`}
                        </span>
                    </div>
                )}

                {form && <AttendanceBonusAndBills form={form} set={set} saved={policy?.designationRates ?? undefined} />}

                {error && <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}

                <div className="flex items-center justify-end gap-2 border-t pt-4">
                    {dirty && <span className="mr-auto text-xs text-amber-600 dark:text-amber-400">Unsaved changes</span>}
                    <Button variant="outline" disabled={!dirty || saving} onClick={() => setForm(baseline)}>
                        Discard
                    </Button>
                    <Button disabled={!dirty || saving} onClick={save}>
                        {saving ? "Saving..." : "Save changes"}
                    </Button>
                </div>
            </CardContent>
        </Card>
    )
}

/* ---------------------------------------------------------------- preview */

function PolicyPreview({ form }: { form: PolicyForm }) {
    const now = new Date()
    const [gross, setGross] = React.useState(20000)
    const [otHours, setOtHours] = React.useState(20)
    const [absent, setAbsent] = React.useState(1)
    const [late, setLate] = React.useState(0)
    const [fixedOt, setFixedOt] = React.useState(60)
    const [result, setResult] = React.useState<PolicyPreviewResultDto | null>(null)
    const [error, setError] = React.useState<string | null>(null)
    const [busy, setBusy] = React.useState(false)
    const year = now.getFullYear()
    const month = now.getMonth() + 1

    React.useEffect(() => {
        let cancelled = false
        const timer = setTimeout(async () => {
            setBusy(true)
            try {
                const r = await payrollService.previewPayrollPolicy({
                    policy: { ...form, policyCode: form.policyCode || "PREVIEW" },
                    grossSalary: gross,
                    overtimeHours: otHours,
                    absentDays: absent,
                    lateDays: late,
                    yearNo: year,
                    monthNo: month,
                    fixedOvertimeRate: form.otBase === "Fixed" ? fixedOt : null,
                })
                if (!cancelled) {
                    setResult(r)
                    setError(null)
                }
            } catch (err) {
                if (!cancelled) setError(getHttpErrorMessage(err, "Preview failed"))
            } finally {
                if (!cancelled) setBusy(false)
            }
        }, 400)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [form, gross, otHours, absent, late, fixedOt, year, month])

    const rows: [string, number | undefined, string?][] = result
        ? [
              ["Basic", result.basicSalary],
              ["House rent", result.houseRent],
              ["Medical + food + conv.", result.medicalAllowance + result.foodAllowance + result.conveyanceAllowance],
              ["Per-day rate", result.perDaySalary],
              ["OT rate / hour", result.overtimeRate],
              ["OT amount", result.overtimeAmount, "text-emerald-600 dark:text-emerald-400"],
              ["Attendance bonus", result.attendanceBonus, "text-emerald-600 dark:text-emerald-400"],
              ["Absent deduction", result.absentDeduction, "text-rose-600 dark:text-rose-400"],
              ["Late deduction", result.lateDeduction, "text-rose-600 dark:text-rose-400"],
              ["Total earnings", result.totalEarnings],
              ["Total deduction", result.totalDeduction, "text-rose-600 dark:text-rose-400"],
          ]
        : []

    return (
        <aside className="min-h-0 overflow-y-auto rounded-lg border bg-muted/30 p-4 space-y-4 mb-4">
            <div>
                <h3 className="text-sm font-semibold">Live preview</h3>
                <p className="text-xs text-muted-foreground">
                    One sample employee, {now.toLocaleString("en-US", { month: "long" })} {year}, using the rules on the left (not saved).
                </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
                <NumberField label="Gross salary" value={gross} onChange={setGross} />
                <NumberField label="OT hours" step="1" value={otHours} onChange={setOtHours} />
                <NumberField label="Absent days" step="1" value={absent} onChange={setAbsent} />
                <NumberField label="Late days" step="1" value={late} onChange={setLate} />
                {form.otBase === "Fixed" && <NumberField label="Fixed OT rate" value={fixedOt} onChange={setFixedOt} />}
            </div>
            {error ? (
                <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">{error}</p>
            ) : (
                <div className={cn("space-y-1.5 text-sm transition-opacity", busy && "opacity-60")}>
                    {rows.map(([label, value, tone]) => (
                        <div key={label} className="flex justify-between gap-2">
                            <span className="text-muted-foreground">{label}</span>
                            <span className={cn("tabular-nums", tone)}>{money(value)}</span>
                        </div>
                    ))}
                    {result && (
                        <div className="mt-2 flex justify-between border-t pt-2 font-semibold">
                            <span>Net salary</span>
                            <span className="tabular-nums text-primary">{money(result.netSalary)}</span>
                        </div>
                    )}
                </div>
            )}
        </aside>
    )
}

/* ---------------------------------------------------------------- history */

function PolicyHistoryDialog({
    policy,
    onOpenChange,
}: {
    policy: PayrollPolicyTemplateDto | null
    onOpenChange: (open: boolean) => void
}) {
    const [rows, setRows] = React.useState<PayrollPolicyHistoryDto[] | null>(null)

    React.useEffect(() => {
        if (!policy) return
        let cancelled = false
        setRows(null)
        payrollService
            .getPayrollPolicyTemplateHistory(policy.id)
            .then((r) => !cancelled && setRows(r))
            .catch((err) => {
                if (!cancelled) {
                    setRows([])
                    toast.error(getHttpErrorMessage(err, "Failed to load history"))
                }
            })
        return () => {
            cancelled = true
        }
    }, [policy])

    const changesFor = (index: number): string[] => {
        if (!rows) return []
        const parse = (s: string) => {
            try {
                return JSON.parse(s) as Record<string, unknown>
            } catch {
                return {}
            }
        }
        const current = parse(rows[index].snapshotJson)
        const previous = rows[index + 1] ? parse(rows[index + 1].snapshotJson) : null
        if (!previous) return []
        return Object.keys(FIELD_LABELS)
            .filter((k) => JSON.stringify(current[k] ?? null) !== JSON.stringify(previous[k] ?? null))
            .map((k) => `${FIELD_LABELS[k]}: ${show(previous[k])} → ${show(current[k])}`)
    }
    // Designation rates are a list: show who is listed rather than "[object Object]".
    const show = (v: unknown): string =>
        Array.isArray(v)
            ? v.length === 0
                ? "none"
                : v
                      .map((r: DesignationRateDto) =>
                          `${r.designation} (${[r.attendanceBonus, r.nightBillRate, r.holidayBillRate].map((x) => (x == null ? "default" : money(x))).join(" / ")})`,
                      )
                      .join(", ")
            : String(v ?? "—")

    return (
        <Dialog open={!!policy} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Version history: {policy?.policyName}</DialogTitle>
                    <DialogDescription>
                        Each saved version. Payroll runs record the version they were processed with.
                    </DialogDescription>
                </DialogHeader>
                <div className="max-h-[60vh] overflow-y-auto space-y-3">
                    {rows === null && <p className="text-sm text-muted-foreground">Loading...</p>}
                    {rows?.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                            No edits recorded yet. Version {policy?.version} is the original built-in policy.
                        </p>
                    )}
                    {rows?.map((h, i) => {
                        const changes = changesFor(i)
                        return (
                            <div key={h.id} className="rounded-md border p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <Badge variant="secondary">v{h.version}</Badge>
                                        <span className="text-sm font-medium">{h.action}</span>
                                    </div>
                                    <span className="text-xs text-muted-foreground">{new Date(h.changedAt).toLocaleString()}</span>
                                </div>
                                {changes.length > 0 && (
                                    <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                                        {changes.map((c) => (
                                            <li key={c}>{c}</li>
                                        ))}
                                    </ul>
                                )}
                                {changes.length === 0 && i === rows.length - 1 && h.action === "Updated" && (
                                    <p className="mt-2 text-xs text-muted-foreground">First recorded edit (earlier values were not tracked).</p>
                                )}
                            </div>
                        )
                    })}
                </div>
            </DialogContent>
        </Dialog>
    )
}

/* ---------------------------------------------------------------- assignment */

function CompanyAssignment({
    templates,
    companies,
    assignments,
    userId,
    onAssigned,
}: {
    templates: PayrollPolicyTemplateDto[]
    companies: Company[]
    assignments: Record<string, CompanyPayrollPolicyAssignmentDto | null>
    userId: string | null
    onAssigned: (companyId: string, a: CompanyPayrollPolicyAssignmentDto) => void
}) {
    const [companyId, setCompanyId] = React.useState(companies[0]?.entityId ?? "")
    const [policyCode, setPolicyCode] = React.useState(templates[0]?.policyCode ?? "")
    const [effectiveFrom, setEffectiveFrom] = React.useState(() => new Date().toISOString().slice(0, 10))
    const [fixedRate, setFixedRate] = React.useState("")
    const [assigning, setAssigning] = React.useState(false)

    const template = templates.find((t) => t.policyCode === policyCode)
    const needsFixedRate = template?.otBase === "Fixed" && template.allowOvertime
    const current = companyId ? assignments[companyId] : null

    const assign = async () => {
        if (!companyId || !policyCode) {
            toast.error("Select a company and a policy")
            return
        }
        if (needsFixedRate && !(Number(fixedRate) > 0)) {
            toast.error("Enter the fixed OT rate for this policy")
            return
        }
        setAssigning(true)
        try {
            const result = await payrollService.assignCompanyPayrollPolicy({
                companyId,
                policyCode,
                effectiveFrom,
                assignedBy: userId,
                fixedOvertimeRate: needsFixedRate ? Number(fixedRate) : null,
            })
            onAssigned(companyId, result)
            toast.success("Payroll policy assigned")
        } catch (err) {
            toast.error(getHttpErrorMessage(err, "Failed to assign policy"))
        } finally {
            setAssigning(false)
        }
    }

    return (
        <div className="space-y-4">
            <Card className="shadow-none">
                <CardHeader>
                    <CardTitle className="text-lg">Assign a policy</CardTitle>
                    <CardDescription>A company is processed with one active policy at a time.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-1.5">
                            <Label>Company</Label>
                            <NativeSelect value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                                <option value="">Select company</option>
                                {companies.map((c) => (
                                    <option key={c.entityId} value={c.entityId}>
                                        {c.companyNameEn}
                                    </option>
                                ))}
                            </NativeSelect>
                            {current && (
                                <p className="text-xs text-muted-foreground">
                                    Current: {current.policyName} (v{current.policyVersion}) from {current.effectiveFrom.slice(0, 10)}
                                </p>
                            )}
                        </div>
                        <div className="space-y-1.5">
                            <Label>Policy</Label>
                            <NativeSelect value={policyCode} onChange={(e) => setPolicyCode(e.target.value)}>
                                <option value="">Select policy</option>
                                {templates.map((t) => (
                                    <option key={t.policyCode} value={t.policyCode}>
                                        {t.policyName} ({t.policyCode})
                                    </option>
                                ))}
                            </NativeSelect>
                        </div>
                        <div className="space-y-1.5">
                            <Label>Effective from</Label>
                            <Input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
                        </div>
                        {needsFixedRate && (
                            <div className="space-y-1.5">
                                <Label>Fixed OT rate (per hour)</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={fixedRate}
                                    onChange={(e) => setFixedRate(e.target.value)}
                                    placeholder="Required for this policy"
                                />
                            </div>
                        )}
                    </div>
                    {template && <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">{template.summary}</div>}
                    <Button onClick={assign} disabled={assigning} className="w-full md:w-auto">
                        {assigning ? "Assigning..." : "Assign policy to company"}
                    </Button>
                </CardContent>
            </Card>

            <Card className="shadow-none">
                <CardHeader>
                    <CardTitle className="text-lg">Current assignments</CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b text-left text-muted-foreground">
                                    <th className="py-2 pr-4 font-medium">Company</th>
                                    <th className="py-2 pr-4 font-medium">Policy</th>
                                    <th className="py-2 pr-4 font-medium">Effective</th>
                                    <th className="py-2 font-medium">Fixed OT</th>
                                </tr>
                            </thead>
                            <tbody>
                                {companies.map((c) => {
                                    const a = assignments[c.entityId]
                                    return (
                                        <tr key={c.entityId} className="border-b last:border-0">
                                            <td className="py-3 pr-4">{c.companyNameEn}</td>
                                            <td className="py-3 pr-4">
                                                {a ? (
                                                    <span>
                                                        {a.policyName}{" "}
                                                        <span className="text-muted-foreground font-mono text-xs">
                                                            ({a.policyCode} v{a.policyVersion})
                                                        </span>
                                                    </span>
                                                ) : (
                                                    <Badge variant="outline">Not assigned</Badge>
                                                )}
                                            </td>
                                            <td className="py-3 pr-4 text-xs">{a ? a.effectiveFrom.slice(0, 10) : "—"}</td>
                                            <td className="py-3 text-xs">{a?.fixedOvertimeRate != null ? money(a.fixedOvertimeRate) : "—"}</td>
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
