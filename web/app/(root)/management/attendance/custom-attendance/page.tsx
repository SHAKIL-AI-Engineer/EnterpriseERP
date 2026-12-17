"use client"

import * as React from "react"
import { addDays, format, parseISO } from "date-fns"
import {
  IconAdjustmentsHorizontal,
  IconChevronLeft,
  IconChevronRight,
  IconClockEdit,
  IconClockExclamation,
  IconHandFinger,
  IconListDetails,
  IconLock,
  IconPencil,
  IconRefresh,
  IconSearch,
  IconX,
} from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AttendanceCompanyFilter, type AttendanceFilterPayload } from "@/components/attendance/attendance-company-filter"
import { EditTimesDialog, type EditTimesValues } from "@/components/attendance/custom-attendance/edit-times-dialog"
import { useAuth } from "@/components/providers/auth-provider"
import { attendanceApi, type AttendanceQuery, type CustomAttendanceRow } from "@/lib/services/attendance-api"
import { getHttpErrorMessage } from "@/lib/api-response"
import { cn } from "@/lib/utils"

type View = "all" | "manual" | "late" | "locked"

const PAGE_SIZE = 50

const STATUS_STYLES: Record<string, string> = {
  Present: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400",
  ManualPresent: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400",
  Late: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400",
  MissingPunch: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400",
  EarlyOut: "bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-400",
  HalfDay: "bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-400",
  Absent: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400",
  Leave: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400",
  LeaveWithoutPay: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-400",
  HolidayPresent: "bg-teal-50 text-teal-700 ring-teal-600/20 dark:bg-teal-500/10 dark:text-teal-400",
  WeeklyOffPresent: "bg-teal-50 text-teal-700 ring-teal-600/20 dark:bg-teal-500/10 dark:text-teal-400",
}

function statusLabel(status: string) {
  if (status === "LeaveWithoutPay") return "Leave w/o pay"
  return status.replace(/([a-z])([A-Z])/g, "$1 $2")
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap",
        STATUS_STYLES[status] ?? "bg-muted text-muted-foreground ring-border",
      )}
    >
      {statusLabel(status)}
    </span>
  )
}

/** 545 → "9h 05m"; 0 → "—" */
function hours(minutes: number) {
  if (!minutes) return "—"
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

export default function CustomAttendancePage() {
  const { user } = useAuth()
  const [query, setQuery] = React.useState<AttendanceQuery | null>(null)
  const [rows, setRows] = React.useState<CustomAttendanceRow[]>([])
  const [isLoading, setIsLoading] = React.useState(false)
  const [hasLoaded, setHasLoaded] = React.useState(false)
  const [isSaving, setIsSaving] = React.useState(false)

  const [view, setView] = React.useState<View>("all")
  const [search, setSearch] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())

  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [dialogTargets, setDialogTargets] = React.useState<CustomAttendanceRow[]>([])
  const [dialogKey, setDialogKey] = React.useState(0)

  const requestId = React.useRef(0)

  const loadRows = React.useCallback(async (q: AttendanceQuery, keepSelection = false) => {
    const id = ++requestId.current
    setIsLoading(true)
    try {
      const data = await attendanceApi.getCustomAttendance(q)
      if (id !== requestId.current) return // a newer request replaced this one
      setRows(data)
      setHasLoaded(true)
      if (!keepSelection) setSelected(new Set())
      else setSelected((prev) => new Set(data.map((r) => r.attendanceId).filter((k) => prev.has(k))))
    } catch (error) {
      if (id !== requestId.current) return
      toast.error(getHttpErrorMessage(error, "Could not load attendance"))
    } finally {
      if (id === requestId.current) setIsLoading(false)
    }
  }, [])

  const handleFilterChange = React.useCallback(
    ({ query: q }: AttendanceFilterPayload) => {
      setQuery(q)
      setPage(0)
      void loadRows(q)
    },
    [loadRows],
  )

  // ---- derived data -------------------------------------------------------

  const counts = React.useMemo(() => {
    let manual = 0
    let late = 0
    let locked = 0
    for (const r of rows) {
      if (r.isManual) manual++
      if (r.lateMinutes > 0) late++
      if (r.isLocked) locked++
    }
    return { all: rows.length, manual, late, locked }
  }, [rows])

  const visibleRows = React.useMemo(() => {
    const term = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (view === "manual" && !r.isManual) return false
      if (view === "late" && r.lateMinutes <= 0) return false
      if (view === "locked" && !r.isLocked) return false
      if (!term) return true
      return (
        r.employeeId.toLowerCase().includes(term) ||
        r.employeeName.toLowerCase().includes(term) ||
        String(r.employeeCard).includes(term) ||
        r.department.toLowerCase().includes(term) ||
        r.section.toLowerCase().includes(term) ||
        r.designation.toLowerCase().includes(term)
      )
    })
  }, [rows, view, search])

  const pageCount = Math.max(1, Math.ceil(visibleRows.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const pageRows = visibleRows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)

  const selectableVisible = React.useMemo(() => visibleRows.filter((r) => !r.isLocked), [visibleRows])
  const selectedRows = React.useMemo(() => rows.filter((r) => selected.has(r.attendanceId)), [rows, selected])
  const allVisibleSelected = selectableVisible.length > 0 && selectableVisible.every((r) => selected.has(r.attendanceId))
  const someVisibleSelected = selectableVisible.some((r) => selected.has(r.attendanceId))

  // ---- selection -----------------------------------------------------------

  const toggleRow = (row: CustomAttendanceRow) => {
    if (row.isLocked) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(row.attendanceId)) next.delete(row.attendanceId)
      else next.add(row.attendanceId)
      return next
    })
  }

  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) selectableVisible.forEach((r) => next.delete(r.attendanceId))
      else selectableVisible.forEach((r) => next.add(r.attendanceId))
      return next
    })
  }

  // ---- actions -------------------------------------------------------------

  const openDialog = (targets: CustomAttendanceRow[]) => {
    if (targets.length === 0) return
    setDialogTargets(targets)
    setDialogKey((k) => k + 1)
    setDialogOpen(true)
  }

  const handleSave = async (values: EditTimesValues) => {
    if (!query) return
    setIsSaving(true)
    try {
      // Wall-clock "yyyy-MM-ddTHH:mm:00" (no time zone). A punch left out (null) is kept as recorded.
      const result = await attendanceApi.bulkAdjust({
        companyId: query.companyId,
        // The server uses the signed-in user; this only satisfies the request shape.
        adminId: user?.id ?? "00000000-0000-0000-0000-000000000001",
        entries: dialogTargets.map((r) => {
          const outDay = values.outNextDay ? format(addDays(parseISO(r.date), 1), "yyyy-MM-dd") : r.date
          return {
            dailyAttendanceId: r.attendanceId,
            inTime: values.mode !== "out" ? `${r.date}T${values.inTime}:00` : null,
            outTime: values.mode !== "in" ? `${outDay}T${values.outTime}:00` : null,
            remarks: values.remarks.trim() || "Custom attendance update",
          }
        }),
      })
      if (result?.failedCount) {
        toast.warning(`Updated ${result.successCount} · ${result.failedCount} failed`, {
          description: result.errors.slice(0, 3).join("\n"),
        })
      } else {
        toast.success(`Updated ${result?.successCount ?? dialogTargets.length} ${dialogTargets.length === 1 ? "record" : "records"}`)
      }
      setDialogOpen(false)
      setSelected(new Set())
      await loadRows(query, true)
    } catch (error) {
      toast.error(getHttpErrorMessage(error, "Could not update attendance"))
    } finally {
      setIsSaving(false)
    }
  }

  const periodLabel = query
    ? query.fromDate === query.toDate
      ? format(parseISO(query.fromDate), "EEEE, dd MMM yyyy")
      : `${format(parseISO(query.fromDate), "dd MMM")} – ${format(parseISO(query.toDate), "dd MMM yyyy")}`
    : null

  const views: { value: View; label: string; count: number; icon: React.ElementType; tone: string }[] = [
    { value: "all", label: "All records", count: counts.all, icon: IconListDetails, tone: "text-primary" },
    { value: "manual", label: "Manual", count: counts.manual, icon: IconHandFinger, tone: "text-sky-600 dark:text-sky-400" },
    { value: "late", label: "Late", count: counts.late, icon: IconClockExclamation, tone: "text-amber-600 dark:text-amber-400" },
    { value: "locked", label: "Locked", count: counts.locked, icon: IconLock, tone: "text-muted-foreground" },
  ]

  const today = format(new Date(), "yyyy-MM-dd")

  return (
    <div className="flex w-full flex-col gap-5 p-4 sm:p-6 pb-28">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <IconAdjustmentsHorizontal className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Custom Attendance</h1>
            <p className="text-sm text-muted-foreground">Change the In and Out times of attendance already recorded.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => query && loadRows(query, true)} disabled={!query || isLoading}>
          <IconRefresh className={cn("size-4", isLoading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {/* Filters (company, date range, department, section, designation, search) */}
      <AttendanceCompanyFilter
        showDate={false}
        showDateRange
        initialStartDate={today}
        initialEndDate={today}
        onFilterChange={handleFilterChange}
        isLoading={isLoading}
      />

      {/* Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {views.map((v) => (
          <button
            key={v.value}
            type="button"
            onClick={() => {
              setView(v.value)
              setPage(0)
            }}
            className={cn(
              "rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40",
              view === v.value && "border-primary ring-1 ring-primary",
            )}
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <v.icon className={cn("size-3.5", v.tone)} />
              {v.label}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {isLoading && !hasLoaded ? <Skeleton className="h-7 w-12" /> : v.count}
            </div>
          </button>
        ))}
      </div>

      {/* Records */}
      <div className="rounded-xl border bg-card">
        <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <IconListDetails className="size-4 text-muted-foreground" />
            <span className="text-sm font-medium">Attendance records</span>
            {periodLabel && <span className="text-sm text-muted-foreground">· {periodLabel}</span>}
          </div>
          <div className="relative w-full sm:w-72">
            <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(0)
              }}
              placeholder="Search ID, name, card, section…"
              className="h-9 pl-8 pr-8"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <IconX className="size-4" />
              </button>
            )}
          </div>
        </div>

        <div className="relative overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/30 hover:bg-muted/30">
                <TableHead className="w-10 pl-4">
                  <Checkbox
                    aria-label="Select all"
                    checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                    onCheckedChange={toggleAllVisible}
                    disabled={selectableVisible.length === 0}
                  />
                </TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead className="hidden md:table-cell">Department / Section</TableHead>
                <TableHead className="hidden lg:table-cell">Shift</TableHead>
                <TableHead>In</TableHead>
                <TableHead>Out</TableHead>
                <TableHead className="hidden lg:table-cell">Working</TableHead>
                <TableHead className="hidden lg:table-cell">Late</TableHead>
                <TableHead className="hidden lg:table-cell">OT</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden xl:table-cell">Remarks</TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && !hasLoaded ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={13} className="px-4">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : pageRows.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={13} className="py-16 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-muted-foreground">
                      <IconListDetails className="size-8 opacity-40" />
                      <p className="text-sm font-medium text-foreground">
                        {!query ? "Choose a company and date range" : rows.length === 0 ? "No attendance recorded" : "Nothing matches"}
                      </p>
                      <p className="text-xs">
                        {!query
                          ? "Records load automatically once a company is selected."
                          : rows.length === 0
                            ? "No punches were recorded in this period. Use Manual Entry to add attendance."
                            : "Clear the search or pick another view."}
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((row) => {
                  const isSelected = selected.has(row.attendanceId)
                  return (
                    <TableRow
                      key={row.attendanceId}
                      data-state={isSelected ? "selected" : undefined}
                      onClick={() => toggleRow(row)}
                      className={cn("cursor-pointer", row.isLocked && "cursor-default opacity-70")}
                    >
                      <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                        {row.isLocked ? (
                          <IconLock className="size-4 text-muted-foreground" aria-label="Locked" />
                        ) : (
                          <Checkbox aria-label={`Select ${row.employeeName}`} checked={isSelected} onCheckedChange={() => toggleRow(row)} />
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="text-sm font-medium tabular-nums">{format(parseISO(row.date), "dd MMM yyyy")}</span>
                          <span className="text-xs text-muted-foreground">{format(parseISO(row.date), "EEEE")}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="text-sm font-medium">{row.employeeName}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {row.employeeId}
                            {row.employeeCard ? ` · Card ${row.employeeCard}` : ""}
                            {row.designation ? ` · ${row.designation}` : ""}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <div className="flex flex-col text-sm">
                          <span>{row.department || "—"}</span>
                          <span className="text-xs text-muted-foreground">{row.section || "—"}</span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-sm">{row.shift || "—"}</TableCell>
                      <TableCell className="text-sm tabular-nums">{row.inTime ?? "—"}</TableCell>
                      <TableCell className="text-sm tabular-nums">
                        {row.outTime ?? "—"}
                        {row.outTime && row.outNextDay && <span className="ml-1 text-[10px] text-muted-foreground align-super">+1</span>}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-sm tabular-nums">{hours(row.workingMinutes)}</TableCell>
                      <TableCell className={cn("hidden lg:table-cell text-sm tabular-nums", row.lateMinutes > 0 && "text-amber-700 dark:text-amber-400")}>
                        {row.lateMinutes > 0 ? `${row.lateMinutes}m` : "—"}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-sm tabular-nums">{hours(row.otMinutes)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={row.status} />
                          {row.isManual && (
                            <span
                              title="Changed manually"
                              className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary"
                            >
                              Manual
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="hidden xl:table-cell max-w-[200px] truncate text-xs text-muted-foreground" title={row.remarks ?? ""}>
                        {row.remarks || "—"}
                      </TableCell>
                      <TableCell className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          disabled={row.isLocked}
                          title={row.isLocked ? "Locked by payroll or approval" : "Edit times"}
                          onClick={() => openDialog([row])}
                        >
                          <IconPencil className="size-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
          {isLoading && hasLoaded && (
            <div className="absolute inset-0 flex items-start justify-center bg-background/40 pt-16">
              <IconRefresh className="size-5 animate-spin text-muted-foreground" />
            </div>
          )}
        </div>

        {/* Pagination */}
        {visibleRows.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground">
            <span className="tabular-nums">
              {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, visibleRows.length)} of {visibleRows.length}
            </span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="size-8" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} aria-label="Previous page">
                <IconChevronLeft className="size-4" />
              </Button>
              <span className="px-2 tabular-nums">
                {safePage + 1} / {pageCount}
              </span>
              <Button
                variant="outline"
                size="icon"
                className="size-8"
                disabled={safePage >= pageCount - 1}
                onClick={() => setPage(safePage + 1)}
                aria-label="Next page"
              >
                <IconChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Selection action bar */}
      <div
        className={cn(
          "fixed inset-x-0 bottom-6 z-40 flex justify-center px-4 transition-all duration-200",
          selectedRows.length > 0 ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0",
        )}
      >
        <div className="flex items-center gap-3 rounded-full border bg-background/95 py-2 pl-5 pr-2 shadow-lg backdrop-blur">
          <span className="text-sm">
            <span className="font-semibold tabular-nums">{selectedRows.length}</span> selected
          </span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
          <Button size="sm" className="rounded-full" onClick={() => openDialog(selectedRows)}>
            <IconClockEdit className="size-4" />
            Edit times
          </Button>
        </div>
      </div>

      <EditTimesDialog
        key={dialogKey}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        rows={dialogTargets}
        isSaving={isSaving}
        onSubmit={handleSave}
      />
    </div>
  )
}
