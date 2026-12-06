"use client"

import * as React from "react"
import { format, parseISO, differenceInCalendarDays } from "date-fns"
import {
    IconAlertTriangle,
    IconArrowBackUp,
    IconBriefcase,
    IconBuildingFactory2,
    IconCalendarEvent,
    IconCheck,
    IconClipboardCheck,
    IconClock,
    IconEye,
    IconHistory,
    IconLoader2,
    IconMapPin,
    IconPlane,
    IconPlus,
    IconRefresh,
    IconSchool,
    IconSearch,
    IconSitemap,
    IconUserPlus,
    IconUsers,
    IconX,
} from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { NativeSelect } from "@/components/ui/native-select"
import { DateRangePicker } from "@/components/ui/date-range-picker"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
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
import { cn } from "@/lib/utils"
import { getHttpErrorMessage } from "@/lib/api-response"
import { useCompanyFilterScope } from "@/hooks/use-company-filter-scope"
import {
    organogramService,
    type Department,
    type Designation,
    type Group,
    type Line,
    type Section,
} from "@/lib/services/organogram"
import { employeeService } from "@/lib/services/employee"
import {
    customAttendanceApi,
    type CustomAttendanceAction,
    type CustomAttendanceBatch,
    type CustomAttendanceBatchDetail,
    type CustomAttendanceCategory,
    type CustomAttendanceMode,
    type CustomAttendancePreview,
    type CustomAttendanceRequest,
    type CustomAttendanceStatus,
} from "@/lib/services/custom-attendance"

const LABEL = "text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80"
const MAX_DAYS = 62
const PAGE_SIZE = 25

const CATEGORIES: { value: CustomAttendanceCategory; label: string; icon: React.ElementType; hint: string }[] = [
    { value: "OutsideDuty", label: "Outside Duty", icon: IconMapPin, hint: "Buyer visit, bank, market" },
    { value: "Training", label: "Training", icon: IconSchool, hint: "In-house or external" },
    { value: "Tour", label: "Tour", icon: IconPlane, hint: "Official travel" },
    { value: "FactoryEvent", label: "Factory Event", icon: IconBuildingFactory2, hint: "Audit, drill, program" },
    { value: "Other", label: "Other", icon: IconBriefcase, hint: "Any other reason" },
]

const STATUSES: { value: CustomAttendanceStatus; label: string }[] = [
    { value: "ManualPresent", label: "Manual Present" },
    { value: "Present", label: "Present" },
    { value: "Leave", label: "Leave" },
    { value: "LeaveWithoutPay", label: "Leave Without Pay" },
    { value: "Absent", label: "Absent" },
]

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.value, c.label]))
const STATUS_LABEL: Record<string, string> = {
    ...Object.fromEntries(STATUSES.map((s) => [s.value, s.label])),
    WeeklyOff: "Weekly Off",
    WeeklyOffPresent: "Weekly Off Present",
    HolidayPresent: "Holiday Present",
    EarlyOut: "Early Out",
    HalfDay: "Half Day",
    MissingPunch: "Missing Punch",
}

interface PickedEmployee {
    employeeId: string
    name: string
    department?: string
    designation?: string
}

function statusLabel(value?: string | null) {
    if (!value) return "—"
    return STATUS_LABEL[value] ?? value
}

function timeOf(value?: string | null) {
    if (!value) return "—"
    try {
        return format(parseISO(value), "HH:mm")
    } catch {
        return "—"
    }
}

function dateOf(value: string, pattern = "dd MMM yyyy") {
    try {
        return format(parseISO(value), pattern)
    } catch {
        return value
    }
}

const ACTION_STYLE: Record<CustomAttendanceAction, string> = {
    Create: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20 dark:text-emerald-400",
    Update: "bg-sky-500/10 text-sky-600 border-sky-500/20 dark:text-sky-400",
    Skip: "bg-muted text-muted-foreground border-border",
}

export default function CustomAttendancePage() {
    const { companies, isCompanyLocked, defaultCompany, loading: companiesLoading } = useCompanyFilterScope()

    // ── Selection ────────────────────────────────────────────────────────────
    const [companyEntityId, setCompanyEntityId] = React.useState("")
    const [selectionMode, setSelectionMode] = React.useState<"organogram" | "individual">("organogram")
    const [departments, setDepartments] = React.useState<Department[]>([])
    const [sections, setSections] = React.useState<Section[]>([])
    const [designations, setDesignations] = React.useState<Designation[]>([])
    const [lines, setLines] = React.useState<Line[]>([])
    const [groups, setGroups] = React.useState<Group[]>([])
    const [departmentId, setDepartmentId] = React.useState("")
    const [sectionId, setSectionId] = React.useState("")
    const [designationId, setDesignationId] = React.useState("")
    const [lineName, setLineName] = React.useState("")
    const [groupId, setGroupId] = React.useState("")

    const [searchTerm, setSearchTerm] = React.useState("")
    const [searchResults, setSearchResults] = React.useState<PickedEmployee[]>([])
    const [searching, setSearching] = React.useState(false)
    const [picked, setPicked] = React.useState<PickedEmployee[]>([])

    // ── Rule ─────────────────────────────────────────────────────────────────
    const today = format(new Date(), "yyyy-MM-dd")
    const [fromDate, setFromDate] = React.useState(today)
    const [toDate, setToDate] = React.useState(today)
    const [category, setCategory] = React.useState<CustomAttendanceCategory>("OutsideDuty")
    const [mode, setMode] = React.useState<CustomAttendanceMode>("Time")
    const [inTime, setInTime] = React.useState("09:00")
    const [outTime, setOutTime] = React.useState("18:00")
    const [status, setStatus] = React.useState<CustomAttendanceStatus>("ManualPresent")
    const [reason, setReason] = React.useState("")
    const [skipWeeklyOff, setSkipWeeklyOff] = React.useState(true)
    const [skipHolidays, setSkipHolidays] = React.useState(true)
    const [overwriteExisting, setOverwriteExisting] = React.useState(false)

    // ── Preview / apply ──────────────────────────────────────────────────────
    const [preview, setPreview] = React.useState<CustomAttendancePreview | null>(null)
    const [previewKey, setPreviewKey] = React.useState<string | null>(null)
    const [previewing, setPreviewing] = React.useState(false)
    const [applying, setApplying] = React.useState(false)
    const [confirmApply, setConfirmApply] = React.useState(false)
    const [actionFilter, setActionFilter] = React.useState<"All" | CustomAttendanceAction>("All")
    const [previewSearch, setPreviewSearch] = React.useState("")
    const [previewPage, setPreviewPage] = React.useState(1)

    // ── History ──────────────────────────────────────────────────────────────
    const [batches, setBatches] = React.useState<CustomAttendanceBatch[]>([])
    const [batchTotal, setBatchTotal] = React.useState(0)
    const [batchPage, setBatchPage] = React.useState(1)
    const [batchesLoading, setBatchesLoading] = React.useState(false)
    const [detail, setDetail] = React.useState<CustomAttendanceBatchDetail | null>(null)
    const [detailLoading, setDetailLoading] = React.useState(false)
    const [revertTarget, setRevertTarget] = React.useState<CustomAttendanceBatch | null>(null)
    const [reverting, setReverting] = React.useState(false)

    const legacyCompanyId = React.useMemo(
        () => companies.find((c) => c.entityId === companyEntityId)?.id,
        [companies, companyEntityId],
    )
    const selectedDepartment = departments.find((d) => d.entityId === departmentId)
    const selectedSection = sections.find((s) => s.entityId === sectionId)

    // Default company
    React.useEffect(() => {
        if (companiesLoading || !defaultCompany) return
        setCompanyEntityId((current) => current || defaultCompany.entityId)
    }, [companiesLoading, defaultCompany])

    // Organogram cascades
    React.useEffect(() => {
        setDepartmentId("")
        setGroupId("")
        setPicked([])
        if (!companyEntityId) {
            setDepartments([])
            setGroups([])
            return
        }
        organogramService.getDepartments({ companyId: companyEntityId }).then(setDepartments).catch(() => setDepartments([]))
        organogramService.getGroups({ companyId: companyEntityId }).then(setGroups).catch(() => setGroups([]))
    }, [companyEntityId])

    React.useEffect(() => {
        setSectionId("")
        if (!selectedDepartment) {
            setSections([])
            return
        }
        organogramService.getSections({ departmentId: selectedDepartment.id }).then(setSections).catch(() => setSections([]))
    }, [selectedDepartment?.id]) // eslint-disable-line react-hooks/exhaustive-deps

    React.useEffect(() => {
        setDesignationId("")
        setLineName("")
        if (!selectedSection) {
            setDesignations([])
            setLines([])
            return
        }
        organogramService
            .getDesignations({ departmentId: selectedDepartment?.id, sectionId: selectedSection.id })
            .then(setDesignations)
            .catch(() => setDesignations([]))
        organogramService
            .getLines({ sectionId: selectedSection.entityId })
            .then(setLines)
            .catch(() => setLines([]))
    }, [selectedSection?.id]) // eslint-disable-line react-hooks/exhaustive-deps

    // Employee search (individual mode)
    React.useEffect(() => {
        if (selectionMode !== "individual" || !legacyCompanyId) return
        const term = searchTerm.trim()
        if (term.length < 2) {
            setSearchResults([])
            return
        }
        let cancelled = false
        setSearching(true)
        const handle = window.setTimeout(async () => {
            try {
                const page = await employeeService.getEmployeesPage({
                    companyId: legacyCompanyId,
                    searchTerm: term,
                    pageSize: 15,
                })
                if (cancelled) return
                setSearchResults(
                    page.items.map((e) => ({
                        employeeId: e.employeeId,
                        name: e.fullNameEn,
                        department: e.departmentName,
                        designation: e.designationName,
                    })),
                )
            } catch {
                if (!cancelled) setSearchResults([])
            } finally {
                if (!cancelled) setSearching(false)
            }
        }, 300)
        return () => {
            cancelled = true
            window.clearTimeout(handle)
        }
    }, [searchTerm, selectionMode, legacyCompanyId])

    // ── Request building ─────────────────────────────────────────────────────
    const buildRequest = React.useCallback((): CustomAttendanceRequest => {
        const organogram = selectionMode === "organogram"
        return {
            companyId: companyEntityId,
            fromDate,
            toDate,
            category,
            mode,
            inTime: mode === "Time" || ["ManualPresent", "Present"].includes(status) ? inTime || null : null,
            outTime: mode === "Time" || ["ManualPresent", "Present"].includes(status) ? outTime || null : null,
            status: mode === "Status" ? status : null,
            reason: reason.trim(),
            skipWeeklyOff,
            skipHolidays,
            overwriteExisting,
            departmentId: organogram ? departmentId || undefined : undefined,
            sectionId: organogram ? sectionId || undefined : undefined,
            designationId: organogram ? designationId || undefined : undefined,
            lineName: organogram ? lineName || undefined : undefined,
            groupId: organogram ? groupId || undefined : undefined,
            employeeIDs: organogram ? undefined : picked.map((p) => p.employeeId),
        }
    }, [
        selectionMode, companyEntityId, fromDate, toDate, category, mode, inTime, outTime, status, reason,
        skipWeeklyOff, skipHolidays, overwriteExisting, departmentId, sectionId, designationId, lineName, groupId, picked,
    ])

    const requestKey = React.useMemo(() => JSON.stringify(buildRequest()), [buildRequest])
    const previewIsCurrent = preview !== null && previewKey === requestKey
    const dayCount = differenceInCalendarDays(parseISO(toDate), parseISO(fromDate)) + 1

    const validationError = React.useMemo(() => {
        if (!companyEntityId) return "Select a company."
        if (dayCount < 1) return "To date must be on or after from date."
        if (dayCount > MAX_DAYS) return `Date range is limited to ${MAX_DAYS} days.`
        if (selectionMode === "individual" && picked.length === 0) return "Add at least one employee."
        if (mode === "Time" && !inTime) return "In time is required."
        if (!reason.trim()) return "Enter a reason."
        return null
    }, [companyEntityId, dayCount, selectionMode, picked.length, mode, inTime, reason])

    const scopeLabel = React.useMemo(() => {
        if (selectionMode === "individual") return `${picked.length} selected employee${picked.length === 1 ? "" : "s"}`
        const parts = [
            selectedDepartment?.nameEn,
            selectedSection?.nameEn,
            designations.find((d) => d.entityId === designationId)?.nameEn,
            lineName || undefined,
            groups.find((g) => g.entityId === groupId)?.nameEn,
        ].filter(Boolean)
        return parts.length ? parts.join(" › ") : "All employees of the company"
    }, [selectionMode, picked.length, selectedDepartment, selectedSection, designations, designationId, lineName, groups, groupId])

    // ── Actions ──────────────────────────────────────────────────────────────
    const runPreview = async () => {
        if (validationError) {
            toast.error(validationError)
            return
        }
        setPreviewing(true)
        try {
            const request = buildRequest()
            const data = await customAttendanceApi.preview(request)
            setPreview(data)
            setPreviewKey(JSON.stringify(request))
            setActionFilter("All")
            setPreviewPage(1)
            if (data.createCount + data.updateCount === 0) {
                toast.warning("Every employee-day in this selection would be skipped.")
            }
        } catch (error) {
            toast.error(getHttpErrorMessage(error, "Preview failed"))
        } finally {
            setPreviewing(false)
        }
    }

    const runApply = async () => {
        setConfirmApply(false)
        setApplying(true)
        try {
            const result = await customAttendanceApi.apply(buildRequest())
            toast.success(
                `Custom attendance applied: ${result.createdCount} created, ${result.updatedCount} updated, ${result.skippedCount} skipped.`,
            )
            setPreview(null)
            setPreviewKey(null)
            setBatchPage(1)
            await loadBatches(1)
        } catch (error) {
            toast.error(getHttpErrorMessage(error, "Apply failed"))
        } finally {
            setApplying(false)
        }
    }

    const loadBatches = React.useCallback(
        async (page: number) => {
            if (!companyEntityId) return
            setBatchesLoading(true)
            try {
                const data = await customAttendanceApi.getBatches(companyEntityId, page, 8)
                setBatches(data.items)
                setBatchTotal(data.totalCount)
            } catch (error) {
                toast.error(getHttpErrorMessage(error, "Failed to load history"))
            } finally {
                setBatchesLoading(false)
            }
        },
        [companyEntityId],
    )

    React.useEffect(() => {
        loadBatches(batchPage)
    }, [loadBatches, batchPage])

    const openDetail = async (batch: CustomAttendanceBatch) => {
        setDetailLoading(true)
        setDetail({ batch, items: [] })
        try {
            setDetail(await customAttendanceApi.getBatch(companyEntityId, batch.id))
        } catch (error) {
            toast.error(getHttpErrorMessage(error, "Failed to load batch"))
            setDetail(null)
        } finally {
            setDetailLoading(false)
        }
    }

    const runRevert = async () => {
        if (!revertTarget) return
        setReverting(true)
        try {
            const result = await customAttendanceApi.revertBatch(companyEntityId, revertTarget.id)
            toast.success(`Reverted ${result.revertedCount} day(s)` + (result.skippedCount ? `, ${result.skippedCount} left as is.` : "."))
            result.messages.slice(0, 3).forEach((m) => toast.info(m))
            setRevertTarget(null)
            await loadBatches(batchPage)
        } catch (error) {
            toast.error(getHttpErrorMessage(error, "Revert failed"))
        } finally {
            setReverting(false)
        }
    }

    const addEmployee = (employee: PickedEmployee) => {
        setPicked((current) =>
            current.some((p) => p.employeeId === employee.employeeId) ? current : [...current, employee],
        )
    }

    const resetForm = () => {
        setDepartmentId("")
        setGroupId("")
        setPicked([])
        setSearchTerm("")
        setFromDate(today)
        setToDate(today)
        setCategory("OutsideDuty")
        setMode("Time")
        setInTime("09:00")
        setOutTime("18:00")
        setStatus("ManualPresent")
        setReason("")
        setSkipWeeklyOff(true)
        setSkipHolidays(true)
        setOverwriteExisting(false)
        setPreview(null)
        setPreviewKey(null)
    }

    // ── Preview table data ───────────────────────────────────────────────────
    const filteredRows = React.useMemo(() => {
        if (!preview) return []
        const term = previewSearch.trim().toLowerCase()
        return preview.rows.filter(
            (r) =>
                (actionFilter === "All" || r.action === actionFilter) &&
                (!term || r.employeeID.toLowerCase().includes(term) || r.employeeName.toLowerCase().includes(term)),
        )
    }, [preview, actionFilter, previewSearch])
    const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE))
    const pageRows = filteredRows.slice((previewPage - 1) * PAGE_SIZE, previewPage * PAGE_SIZE)
    const applicable = preview ? preview.createCount + preview.updateCount : 0
    const batchPageCount = Math.max(1, Math.ceil(batchTotal / 8))

    return (
        <div className="flex flex-col gap-6 p-4 md:p-6">
            {/* Header */}
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div className="flex items-start gap-3">
                    <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <IconCalendarEvent className="size-6" />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">Custom Attendance</h1>
                        <p className="text-sm text-muted-foreground">
                            Apply attendance to many employees over a date range: outside duty, training, tour or a factory event.
                        </p>
                    </div>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={resetForm}>
                        <IconRefresh className="mr-1.5 size-4" /> Reset
                    </Button>
                </div>
            </div>

            <div className="grid gap-6 xl:grid-cols-12">
                {/* ── Left: form ─────────────────────────────────────────── */}
                <div className="flex flex-col gap-6 xl:col-span-5">
                    {/* Step 1: employees */}
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <StepBadge n={1} /> Employees
                            </CardTitle>
                            <CardDescription>Pick employees by organogram, or one by one.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="space-y-1.5">
                                <Label className={LABEL}>Company</Label>
                                <NativeSelect
                                    className="w-full"
                                    value={companyEntityId}
                                    disabled={isCompanyLocked || companiesLoading}
                                    onChange={(e) => setCompanyEntityId(e.target.value)}
                                >
                                    <option value="">Select company</option>
                                    {companies.map((c) => (
                                        <option key={c.entityId} value={c.entityId}>
                                            {c.companyNameEn}
                                        </option>
                                    ))}
                                </NativeSelect>
                            </div>

                            <Tabs value={selectionMode} onValueChange={(v) => setSelectionMode(v as typeof selectionMode)}>
                                <TabsList className="grid w-full grid-cols-2">
                                    <TabsTrigger value="organogram">
                                        <IconSitemap className="mr-1.5 size-4" /> By Organogram
                                    </TabsTrigger>
                                    <TabsTrigger value="individual">
                                        <IconUserPlus className="mr-1.5 size-4" /> Individual
                                    </TabsTrigger>
                                </TabsList>

                                <TabsContent value="organogram" className="mt-4">
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                        <SelectField label="Department" value={departmentId} onChange={setDepartmentId}
                                            options={departments.map((d) => ({ value: d.entityId, label: d.nameEn }))} />
                                        <SelectField label="Section" value={sectionId} onChange={setSectionId}
                                            disabled={!departmentId}
                                            options={sections.map((s) => ({ value: s.entityId, label: s.nameEn }))} />
                                        <SelectField label="Designation" value={designationId} onChange={setDesignationId}
                                            disabled={!sectionId}
                                            options={designations.map((d) => ({ value: d.entityId, label: d.nameEn }))} />
                                        <SelectField label="Line" value={lineName} onChange={setLineName}
                                            disabled={!sectionId}
                                            options={lines.map((l) => ({ value: l.nameEn, label: l.nameEn }))} />
                                        <SelectField label="Group" value={groupId} onChange={setGroupId}
                                            className="sm:col-span-2"
                                            options={groups.map((g) => ({ value: g.entityId, label: g.nameEn }))} />
                                    </div>
                                </TabsContent>

                                <TabsContent value="individual" className="mt-4 space-y-3">
                                    <div className="relative">
                                        <IconSearch className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                                        <Input
                                            className="pl-8"
                                            placeholder="Search by employee ID or name (min. 2 characters)"
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                        />
                                        {searching && (
                                            <IconLoader2 className="absolute right-2.5 top-2.5 size-4 animate-spin text-muted-foreground" />
                                        )}
                                    </div>
                                    {searchResults.length > 0 && (
                                        <div className="max-h-48 overflow-y-auto rounded-md border divide-y">
                                            {searchResults.map((e) => {
                                                const added = picked.some((p) => p.employeeId === e.employeeId)
                                                return (
                                                    <button
                                                        key={e.employeeId}
                                                        type="button"
                                                        disabled={added}
                                                        onClick={() => addEmployee(e)}
                                                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60 disabled:opacity-50"
                                                    >
                                                        <span className="min-w-0">
                                                            <span className="font-medium">{e.employeeId}</span>
                                                            <span className="text-muted-foreground"> · {e.name}</span>
                                                            {e.department && (
                                                                <span className="block truncate text-xs text-muted-foreground">
                                                                    {e.department}{e.designation ? ` · ${e.designation}` : ""}
                                                                </span>
                                                            )}
                                                        </span>
                                                        {added ? <IconCheck className="size-4 text-emerald-500" /> : <IconPlus className="size-4" />}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    )}
                                    <div className="flex items-center justify-between">
                                        <Label className={LABEL}>Selected ({picked.length})</Label>
                                        {picked.length > 0 && (
                                            <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setPicked([])}>
                                                Clear all
                                            </Button>
                                        )}
                                    </div>
                                    {picked.length === 0 ? (
                                        <p className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                                            No employees added yet.
                                        </p>
                                    ) : (
                                        <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                                            {picked.map((p) => (
                                                <Badge key={p.employeeId} variant="secondary" className="gap-1 pr-1">
                                                    {p.employeeId}
                                                    <button
                                                        type="button"
                                                        aria-label={`Remove ${p.employeeId}`}
                                                        onClick={() => setPicked((c) => c.filter((x) => x.employeeId !== p.employeeId))}
                                                        className="rounded-sm hover:bg-muted-foreground/20"
                                                    >
                                                        <IconX className="size-3" />
                                                    </button>
                                                </Badge>
                                            ))}
                                        </div>
                                    )}
                                </TabsContent>
                            </Tabs>
                        </CardContent>
                    </Card>

                    {/* Step 2: rule */}
                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <StepBadge n={2} /> Attendance Rule
                            </CardTitle>
                            <CardDescription>Date range, what to record and why.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-5">
                            <div className="space-y-1.5">
                                <Label className={LABEL}>Date Range</Label>
                                <DateRangePicker
                                    className="w-full"
                                    date={{
                                        from: fromDate ? new Date(`${fromDate}T00:00:00`) : undefined,
                                        to: toDate ? new Date(`${toDate}T00:00:00`) : undefined,
                                    }}
                                    setDate={(range) => {
                                        if (range?.from) setFromDate(format(range.from, "yyyy-MM-dd"))
                                        setToDate(format(range?.to ?? range?.from ?? new Date(), "yyyy-MM-dd"))
                                    }}
                                />
                                <p className={cn("text-xs", dayCount > MAX_DAYS ? "text-destructive" : "text-muted-foreground")}>
                                    {dayCount > 0 ? `${dayCount} day${dayCount === 1 ? "" : "s"}` : "Invalid range"} · up to {MAX_DAYS} days
                                </p>
                            </div>

                            <div className="space-y-1.5">
                                <Label className={LABEL}>Category</Label>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                    {CATEGORIES.map((c) => (
                                        <button
                                            key={c.value}
                                            type="button"
                                            onClick={() => setCategory(c.value)}
                                            className={cn(
                                                "flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors",
                                                category === c.value
                                                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                                                    : "hover:bg-muted/50",
                                            )}
                                        >
                                            <c.icon className={cn("size-4", category === c.value ? "text-primary" : "text-muted-foreground")} />
                                            <span className="text-sm font-medium leading-none">{c.label}</span>
                                            <span className="text-[11px] leading-tight text-muted-foreground">{c.hint}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label className={LABEL}>Record As</Label>
                                <Tabs value={mode} onValueChange={(v) => setMode(v as CustomAttendanceMode)}>
                                    <TabsList className="grid w-full grid-cols-2">
                                        <TabsTrigger value="Time">
                                            <IconClock className="mr-1.5 size-4" /> Fixed In / Out Time
                                        </TabsTrigger>
                                        <TabsTrigger value="Status">
                                            <IconClipboardCheck className="mr-1.5 size-4" /> Fixed Status
                                        </TabsTrigger>
                                    </TabsList>
                                </Tabs>
                                <p className="text-xs text-muted-foreground">
                                    {mode === "Time"
                                        ? "Status, late and overtime are calculated from the employee's shift."
                                        : "The chosen status is kept even when attendance is reprocessed."}
                                </p>
                            </div>

                            {mode === "Status" && (
                                <div className="space-y-1.5">
                                    <Label className={LABEL}>Attendance Status</Label>
                                    <NativeSelect className="w-full" value={status} onChange={(e) => setStatus(e.target.value as CustomAttendanceStatus)}>
                                        {STATUSES.map((s) => (
                                            <option key={s.value} value={s.value}>{s.label}</option>
                                        ))}
                                    </NativeSelect>
                                </div>
                            )}

                            {(mode === "Time" || status === "ManualPresent" || status === "Present") && (
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                        <Label className={LABEL}>In Time{mode === "Status" && " (optional)"}</Label>
                                        <Input type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className={LABEL}>Out Time (optional)</Label>
                                        <Input type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} />
                                    </div>
                                    {inTime && outTime && outTime <= inTime && (
                                        <p className="col-span-2 text-xs text-amber-600 dark:text-amber-400">
                                            Out time is before in time, so it is recorded on the next day (night duty).
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="space-y-1.5">
                                <Label className={LABEL}>Reason</Label>
                                <Textarea
                                    rows={3}
                                    maxLength={500}
                                    placeholder="e.g. Buyer compliance audit at Gazipur unit"
                                    value={reason}
                                    onChange={(e) => setReason(e.target.value)}
                                />
                                <p className="text-right text-[11px] text-muted-foreground">{reason.length}/500</p>
                            </div>

                            <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                                <ToggleRow label="Skip weekly off days" description="Leave weekly off days untouched."
                                    checked={skipWeeklyOff} onChange={setSkipWeeklyOff} />
                                <ToggleRow label="Skip holidays" description="Leave holidays untouched."
                                    checked={skipHolidays} onChange={setSkipHolidays} />
                                <ToggleRow label="Overwrite existing attendance"
                                    description="Replace days that already have punches or a manual entry. Approved and payroll-locked days are never changed."
                                    checked={overwriteExisting} onChange={setOverwriteExisting} />
                            </div>

                            {validationError && (
                                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    <IconAlertTriangle className="size-3.5" /> {validationError}
                                </p>
                            )}

                            <div className="flex gap-2">
                                <Button className="flex-1" variant="outline" onClick={runPreview} disabled={previewing || !!validationError}>
                                    {previewing ? <IconLoader2 className="mr-1.5 size-4 animate-spin" /> : <IconEye className="mr-1.5 size-4" />}
                                    Preview
                                </Button>
                                <Button
                                    className="flex-1"
                                    onClick={() => setConfirmApply(true)}
                                    disabled={!previewIsCurrent || applicable === 0 || applying}
                                    title={!previewIsCurrent ? "Preview the current selection first" : undefined}
                                >
                                    {applying ? <IconLoader2 className="mr-1.5 size-4 animate-spin" /> : <IconCheck className="mr-1.5 size-4" />}
                                    Apply{previewIsCurrent && applicable > 0 ? ` (${applicable})` : ""}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* ── Right: preview ─────────────────────────────────────── */}
                <div className="xl:col-span-7">
                    <Card className="h-full">
                        <CardHeader className="pb-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                    <CardTitle className="flex items-center gap-2 text-base">
                                        <StepBadge n={3} /> Preview
                                    </CardTitle>
                                    <CardDescription className="mt-1">{scopeLabel}</CardDescription>
                                </div>
                                {preview && !previewIsCurrent && (
                                    <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">
                                        Selection changed — preview again
                                    </Badge>
                                )}
                            </div>
                        </CardHeader>
                        <CardContent>
                            {!preview ? (
                                <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed text-center">
                                    <div className="flex size-12 items-center justify-center rounded-full bg-muted">
                                        <IconEye className="size-6 text-muted-foreground" />
                                    </div>
                                    <div>
                                        <p className="font-medium">No preview yet</p>
                                        <p className="max-w-sm text-sm text-muted-foreground">
                                            Choose employees and a rule, then press <b>Preview</b> to see every day that will be
                                            created, updated or skipped before anything is saved.
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                <div className={cn("space-y-4", !previewIsCurrent && "opacity-60")}>
                                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                                        <Stat label="Employees" value={preview.employeeCount} icon={IconUsers} />
                                        <Stat label="Days" value={preview.dayCount} icon={IconCalendarEvent} />
                                        <Stat label="Create" value={preview.createCount} tone="emerald" />
                                        <Stat label="Update" value={preview.updateCount} tone="sky" />
                                        <Stat label="Skip" value={preview.skipCount} tone="muted" />
                                    </div>

                                    {preview.skipBreakdown.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className={LABEL}>Skipped:</span>
                                            {preview.skipBreakdown.map((s) => (
                                                <Badge key={s.reason} variant="outline" className="font-normal">
                                                    {s.reason} <span className="ml-1 font-semibold">{s.count}</span>
                                                </Badge>
                                            ))}
                                        </div>
                                    )}

                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <Tabs value={actionFilter} onValueChange={(v) => { setActionFilter(v as typeof actionFilter); setPreviewPage(1) }}>
                                            <TabsList>
                                                <TabsTrigger value="All">All</TabsTrigger>
                                                <TabsTrigger value="Create">Create</TabsTrigger>
                                                <TabsTrigger value="Update">Update</TabsTrigger>
                                                <TabsTrigger value="Skip">Skip</TabsTrigger>
                                            </TabsList>
                                        </Tabs>
                                        <div className="relative w-full sm:w-56">
                                            <IconSearch className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                                            <Input className="h-9 pl-8" placeholder="Filter employee" value={previewSearch}
                                                onChange={(e) => { setPreviewSearch(e.target.value); setPreviewPage(1) }} />
                                        </div>
                                    </div>

                                    <div className="overflow-x-auto rounded-md border">
                                        <Table>
                                            <TableHeader>
                                                <TableRow className="bg-muted/40">
                                                    <TableHead>Employee</TableHead>
                                                    <TableHead>Date</TableHead>
                                                    <TableHead>Day</TableHead>
                                                    <TableHead>Current</TableHead>
                                                    <TableHead>New</TableHead>
                                                    <TableHead className="text-right">Action</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {pageRows.length === 0 ? (
                                                    <TableRow>
                                                        <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                                                            No rows match.
                                                        </TableCell>
                                                    </TableRow>
                                                ) : (
                                                    pageRows.map((r) => (
                                                        <TableRow key={`${r.employeeGuid}-${r.attendanceDate}`}>
                                                            <TableCell>
                                                                <div className="font-medium">{r.employeeID}</div>
                                                                <div className="max-w-[140px] truncate text-xs text-muted-foreground" title={r.employeeName}>
                                                                    {r.employeeName}
                                                                </div>
                                                            </TableCell>
                                                            <TableCell className="whitespace-nowrap">
                                                                <div>{dateOf(r.attendanceDate, "dd MMM")}</div>
                                                                <div className="text-[11px] text-muted-foreground">{dateOf(r.attendanceDate, "EEE")}</div>
                                                            </TableCell>
                                                            <TableCell>
                                                                <span className={cn("text-xs", r.dayType !== "WorkingDay" && "font-medium text-amber-600 dark:text-amber-400")}>
                                                                    {r.dayType === "WorkingDay" ? "Working" : statusLabel(r.dayType)}
                                                                </span>
                                                                {r.shiftName && <div className="text-[11px] text-muted-foreground">{r.shiftName}</div>}
                                                            </TableCell>
                                                            <TableCell className="whitespace-nowrap text-xs">
                                                                {r.currentStatus ? (
                                                                    <>
                                                                        <div>{statusLabel(r.currentStatus)}</div>
                                                                        <div className="text-muted-foreground">{timeOf(r.currentInTime)} – {timeOf(r.currentOutTime)}</div>
                                                                    </>
                                                                ) : (
                                                                    <span className="text-muted-foreground">No record</span>
                                                                )}
                                                            </TableCell>
                                                            <TableCell className="whitespace-nowrap text-xs">
                                                                {r.action === "Skip" ? (
                                                                    <span className="text-muted-foreground">{r.skipReason}</span>
                                                                ) : (
                                                                    <>
                                                                        <div>{r.newStatus === "Computed" ? "Auto (from shift)" : statusLabel(r.newStatus)}</div>
                                                                        <div className="text-muted-foreground">{timeOf(r.newInTime)} – {timeOf(r.newOutTime)}</div>
                                                                    </>
                                                                )}
                                                            </TableCell>
                                                            <TableCell className="text-right">
                                                                <Badge variant="outline" className={ACTION_STYLE[r.action]}>{r.action}</Badge>
                                                            </TableCell>
                                                        </TableRow>
                                                    ))
                                                )}
                                            </TableBody>
                                        </Table>
                                    </div>

                                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                                        <span>
                                            {filteredRows.length} row{filteredRows.length === 1 ? "" : "s"}
                                            {preview.rowsTruncated && " (preview list truncated; totals above are complete)"}
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <Button variant="outline" size="sm" className="h-7" disabled={previewPage <= 1}
                                                onClick={() => setPreviewPage((p) => p - 1)}>Prev</Button>
                                            <span>{previewPage} / {pageCount}</span>
                                            <Button variant="outline" size="sm" className="h-7" disabled={previewPage >= pageCount}
                                                onClick={() => setPreviewPage((p) => p + 1)}>Next</Button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* ── History ─────────────────────────────────────────────────── */}
            <Card>
                <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                        <div>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <IconHistory className="size-5 text-muted-foreground" /> History
                            </CardTitle>
                            <CardDescription>Every custom attendance entry, who applied it and when. A batch can be reverted.</CardDescription>
                        </div>
                        <Button variant="ghost" size="icon" onClick={() => loadBatches(batchPage)} disabled={batchesLoading} aria-label="Refresh history">
                            <IconRefresh className={cn("size-4", batchesLoading && "animate-spin")} />
                        </Button>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="overflow-x-auto rounded-md border">
                        <Table>
                            <TableHeader>
                                <TableRow className="bg-muted/40">
                                    <TableHead>Applied</TableHead>
                                    <TableHead>Category</TableHead>
                                    <TableHead>Period</TableHead>
                                    <TableHead>Recorded As</TableHead>
                                    <TableHead>Reason</TableHead>
                                    <TableHead className="text-center">Employees</TableHead>
                                    <TableHead className="text-center">Created / Updated / Skipped</TableHead>
                                    <TableHead className="text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {batches.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={8} className="h-20 text-center text-muted-foreground">
                                            {batchesLoading ? "Loading…" : "No custom attendance has been applied yet."}
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    batches.map((b) => (
                                        <TableRow key={b.id} className={cn(b.isReverted && "opacity-60")}>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {dateOf(b.createdAt, "dd MMM yyyy, HH:mm")}
                                            </TableCell>
                                            <TableCell>
                                                <Badge variant="secondary" className="font-normal">{CATEGORY_LABEL[b.category] ?? b.category}</Badge>
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {dateOf(b.fromDate, "dd MMM")} – {dateOf(b.toDate, "dd MMM yyyy")}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap text-xs">
                                                {b.mode === "Time"
                                                    ? `${b.inTime ?? "—"} – ${b.outTime ?? "—"}`
                                                    : statusLabel(b.status)}
                                            </TableCell>
                                            <TableCell className="max-w-[220px] truncate text-xs" title={b.reason}>{b.reason}</TableCell>
                                            <TableCell className="text-center">{b.employeeCount}</TableCell>
                                            <TableCell className="text-center text-xs">
                                                <span className="text-emerald-600 dark:text-emerald-400">{b.createdCount}</span>
                                                {" / "}
                                                <span className="text-sky-600 dark:text-sky-400">{b.updatedCount}</span>
                                                {" / "}
                                                <span className="text-muted-foreground">{b.skippedCount}</span>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex justify-end gap-1">
                                                    {b.isReverted && <Badge variant="outline" className="mr-1">Reverted</Badge>}
                                                    <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => openDetail(b)}>
                                                        <IconEye className="mr-1 size-3.5" /> View
                                                    </Button>
                                                    {!b.isReverted && (
                                                        <Button variant="ghost" size="sm" className="h-7 px-2 text-destructive hover:text-destructive"
                                                            onClick={() => setRevertTarget(b)}>
                                                            <IconArrowBackUp className="mr-1 size-3.5" /> Revert
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>
                    {batchTotal > 8 && (
                        <div className="mt-3 flex items-center justify-end gap-2 text-xs text-muted-foreground">
                            <Button variant="outline" size="sm" className="h-7" disabled={batchPage <= 1} onClick={() => setBatchPage((p) => p - 1)}>Prev</Button>
                            <span>{batchPage} / {batchPageCount}</span>
                            <Button variant="outline" size="sm" className="h-7" disabled={batchPage >= batchPageCount} onClick={() => setBatchPage((p) => p + 1)}>Next</Button>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Apply confirmation */}
            <AlertDialog open={confirmApply} onOpenChange={setConfirmApply}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Apply custom attendance?</AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-2 text-sm">
                                <p>
                                    <b>{CATEGORY_LABEL[category]}</b> for <b>{preview?.employeeCount ?? 0}</b> employee(s),{" "}
                                    {dateOf(fromDate)} – {dateOf(toDate)}.
                                </p>
                                <p>
                                    {preview?.createCount ?? 0} day(s) will be created, {preview?.updateCount ?? 0} updated and{" "}
                                    {preview?.skipCount ?? 0} skipped. The batch is logged and can be reverted from History.
                                </p>
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={runApply}>Apply</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Revert confirmation */}
            <AlertDialog open={!!revertTarget} onOpenChange={(open) => !open && setRevertTarget(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Revert this batch?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Days created by this batch are deleted and updated days get their previous values back.
                            Days approved or payroll-locked since then, or changed by a later entry, are left as they are.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={reverting}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => { e.preventDefault(); runRevert() }}
                            disabled={reverting}
                            className="bg-destructive text-white hover:bg-destructive/90"
                        >
                            {reverting && <IconLoader2 className="mr-1.5 size-4 animate-spin" />} Revert
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Batch detail */}
            <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
                <DialogContent className="max-w-3xl">
                    <DialogHeader>
                        <DialogTitle>
                            {detail && (CATEGORY_LABEL[detail.batch.category] ?? detail.batch.category)} ·{" "}
                            {detail && `${dateOf(detail.batch.fromDate, "dd MMM")} – ${dateOf(detail.batch.toDate, "dd MMM yyyy")}`}
                        </DialogTitle>
                        <DialogDescription>{detail?.batch.reason}</DialogDescription>
                    </DialogHeader>
                    <div className="max-h-[60vh] overflow-y-auto rounded-md border">
                        <Table>
                            <TableHeader>
                                <TableRow className="bg-muted/40">
                                    <TableHead>Employee</TableHead>
                                    <TableHead>Date</TableHead>
                                    <TableHead>Change</TableHead>
                                    <TableHead>Before</TableHead>
                                    <TableHead>After</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {detailLoading ? (
                                    <TableRow><TableCell colSpan={5} className="h-20 text-center text-muted-foreground">Loading…</TableCell></TableRow>
                                ) : (
                                    detail?.items.map((i) => (
                                        <TableRow key={i.id}>
                                            <TableCell className="font-medium">{i.employeeID}</TableCell>
                                            <TableCell className="whitespace-nowrap">{dateOf(i.attendanceDate, "dd MMM, EEE")}</TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className={ACTION_STYLE[i.wasCreated ? "Create" : "Update"]}>
                                                    {i.wasCreated ? "Created" : "Updated"}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-xs">{i.wasCreated ? "No record" : statusLabel(i.previousStatus)}</TableCell>
                                            <TableCell className="text-xs">{statusLabel(i.resultStatus)}</TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDetail(null)}>Close</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    )
}

function StepBadge({ n }: { n: number }) {
    return (
        <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
            {n}
        </span>
    )
}

function SelectField({
    label,
    value,
    onChange,
    options,
    disabled,
    className,
}: {
    label: string
    value: string
    onChange: (value: string) => void
    options: { value: string; label: string }[]
    disabled?: boolean
    className?: string
}) {
    return (
        <div className={cn("space-y-1.5", className)}>
            <Label className={LABEL}>{label}</Label>
            <NativeSelect className="w-full" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
                <option value="">All</option>
                {options.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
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
}: {
    label: string
    description: string
    checked: boolean
    onChange: (value: boolean) => void
}) {
    return (
        <div className="flex items-start justify-between gap-3">
            <div>
                <p className="text-sm font-medium leading-none">{label}</p>
                <p className="mt-1 text-xs text-muted-foreground">{description}</p>
            </div>
            <Switch checked={checked} onCheckedChange={onChange} />
        </div>
    )
}

function Stat({
    label,
    value,
    icon: Icon,
    tone,
}: {
    label: string
    value: number
    icon?: React.ElementType
    tone?: "emerald" | "sky" | "muted"
}) {
    return (
        <div className="rounded-lg border p-3">
            <div className="flex items-center justify-between">
                <span className={LABEL}>{label}</span>
                {Icon && <Icon className="size-3.5 text-muted-foreground" />}
            </div>
            <div
                className={cn(
                    "mt-1 text-2xl font-bold tabular-nums",
                    tone === "emerald" && "text-emerald-600 dark:text-emerald-400",
                    tone === "sky" && "text-sky-600 dark:text-sky-400",
                    tone === "muted" && "text-muted-foreground",
                )}
            >
                {value.toLocaleString()}
            </div>
        </div>
    )
}
