"use client"

import * as React from "react"
import { format } from "date-fns"
import {
  IconCalendarCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClockEdit,
  IconDownload,
  IconLock,
  IconPencil,
  IconRefresh,
  IconSearch,
  IconUsers,
  IconX,
} from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { AttendanceCompanyFilter, type AttendanceFilterPayload } from "@/components/attendance/attendance-company-filter"
import {
  RecordAttendanceDialog,
  type RecordAttendanceValues,
} from "@/components/attendance/manual-entry/record-attendance-dialog"
import {
  attendanceApi,
  type AttendanceQuery,
  type ManualEntryRosterRow,
} from "@/lib/services/attendance-api"
import { getHttpErrorMessage } from "@/lib/api-response"
import { cn } from "@/lib/utils"

type View = "all" | "pending" | "recorded" | "manual"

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

function StatusBadge({ status }: { status: string | null }) {
  if (!status) {
    return <span className="text-xs text-muted-foreground">Not recorded</span>
  }
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap",
        STATUS_STYLES[status] ?? "bg-muted text-muted-foreground ring-border"
      )}
    >
      {statusLabel(status)}
    </span>
  )
}

function csvCell(value: string | number | null | undefined) {
  const v = value == null ? "" : String(value)
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

export default function ManualAttendancePage() {
  const [query, setQuery] = React.useState<AttendanceQuery | null>(null)
  const [rows, setRows] = React.useState<ManualEntryRosterRow[]>([])
  const [isLoading, setIsLoading] = React.useState(false)
  const [hasLoaded, setHasLoaded] = React.useState(false)
  const [isSaving, setIsSaving] = React.useState(false)

  const [view, setView] = React.useState<View>("all")
  const [search, setSearch] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())

  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [dialogTargets, setDialogTargets] = React.useState<ManualEntryRosterRow[]>([])
  const [dialogKey, setDialogKey] = React.useState(0)

  const requestId = React.useRef(0)

  const loadRoster = React.useCallback(async (q: AttendanceQuery, keepSelection = false) => {
    const id = ++requestId.current
    setIsLoading(true)
    try {
      const data = await attendanceApi.getManualEntryRoster(q)
      if (id !== requestId.current) return // a newer request replaced this one
      setRows(data)
      setHasLoaded(true)
      if (!keepSelection) setSelected(new Set())
    } catch (error) {
      if (id !== requestId.current) return
      toast.error(getHttpErrorMessage(error, "Could not load employees"))
    } finally {
      if (id === requestId.current) setIsLoading(false)
    }
  }, [])

  const handleFilterChange = React.useCallback(
    ({ query: q }: AttendanceFilterPayload) => {
      setQuery(q)
      setPage(0)
      void loadRoster(q)
    },
    [loadRoster]
  )

  // ---- derived data -------------------------------------------------------

  const counts = React.useMemo(() => {
    let recorded = 0
    let manual = 0
    for (const r of rows) {
      if (r.attendanceId) recorded++
      if (r.isManual) manual++
    }
    return { all: rows.length, recorded, pending: rows.length - recorded, manual }
  }, [rows])

  const visibleRows = React.useMemo(() => {
    const term = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (view === "pending" && r.attendanceId) return false
      if (view === "recorded" && !r.attendanceId) return false
      if (view === "manual" && !r.isManual) return false
      if (!term) return true
      return (
        r.employeeId.toLowerCase().includes(term) ||
        r.employeeName.toLowerCase().includes(term) ||
        String(r.punchNumber).includes(term) ||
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
  const selectedRows = React.useMemo(
    () => rows.filter((r) => selected.has(r.employeeEntityId)),
    [rows, selected]
  )
  const allVisibleSelected =
    selectableVisible.length > 0 && selectableVisible.every((r) => selected.has(r.employeeEntityId))
  const someVisibleSelected = selectableVisible.some((r) => selected.has(r.employeeEntityId))

  // ---- selection -----------------------------------------------------------

  const toggleRow = (row: ManualEntryRosterRow) => {
    if (row.isLocked) return
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(row.employeeEntityId)) next.delete(row.employeeEntityId)
      else next.add(row.employeeEntityId)
      return next
    })
  }

  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) selectableVisible.forEach((r) => next.delete(r.employeeEntityId))
      else selectableVisible.forEach((r) => next.add(r.employeeEntityId))
      return next
    })
  }

  // ---- actions -------------------------------------------------------------

  const openDialog = (targets: ManualEntryRosterRow[]) => {
    if (targets.length === 0) return
    setDialogTargets(targets)
    setDialogKey((k) => k + 1)
    setDialogOpen(true)
  }

  const handleSave = async (values: RecordAttendanceValues) => {
    if (!query) {
      toast.error("Select a company and date first")
      return
    }
    const rosterDate = query.date ?? query.fromDate
    setIsSaving(true)
    try {
      const isPresent = values.status === "Present"
      const hasOut = isPresent && !!values.outTime
      const result = await attendanceApi.saveManualEntries({
        companyId: query.companyId,
        date: values.date,
        status: values.status,
        inTime: isPresent ? values.inTime : null,
        outTime: hasOut ? values.outTime : null,
        outNextDay: hasOut && values.outDate !== values.date,
        remarks: values.remarks.trim() || null,
        employeeIds: dialogTargets.map((r) => r.employeeEntityId),
      })

      const parts = [`Saved ${result.savedCount}`]
      if (values.date !== rosterDate) {
        parts[0] += ` for ${format(new Date(`${values.date}T00:00:00`), "dd MMM yyyy")}`
      }
      if (result.skippedLockedCount) parts.push(`${result.skippedLockedCount} locked skipped`)
      if (result.failedCount) parts.push(`${result.failedCount} failed`)
      if (result.failedCount) {
        toast.warning(parts.join(" · "), { description: result.errors.slice(0, 3).join("\n") })
      } else {
        toast.success(parts.join(" · "))
      }

      setDialogOpen(false)
      setSelected(new Set())
      await loadRoster(query, true)
    } catch (error) {
      toast.error(getHttpErrorMessage(error, "Could not save attendance"))
    } finally {
      setIsSaving(false)
    }
  }

  const exportCsv = () => {
    if (visibleRows.length === 0) return
    const header = ["Employee ID", "Card", "Name", "Department", "Section", "Designation", "Shift", "In", "Out", "Status", "Manual", "Remarks"]
    const lines = visibleRows.map((r) =>
      [
        r.employeeId,
        r.punchNumber,
        r.employeeName,
        r.department,
        r.section,
        r.designation,
        r.shiftName,
        r.inTime,
        r.outTime ? `${r.outTime}${r.outNextDay ? " (+1)" : ""}` : "",
        r.status ? statusLabel(r.status) : "Not recorded",
        r.isManual ? "Yes" : "",
        r.remarks,
      ]
        .map(csvCell)
        .join(",")
    )
    const blob = new Blob(["﻿" + [header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `manual-entry-${query?.date ?? format(new Date(), "yyyy-MM-dd")}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const dateLabel = query?.date ? format(new Date(`${query.date}T00:00:00`), "EEEE, dd MMM yyyy") : null

  const views: { value: View; label: string; count: number }[] = [
    { value: "all", label: "All", count: counts.all },
    { value: "pending", label: "Not recorded", count: counts.pending },
    { value: "recorded", label: "Recorded", count: counts.recorded },
    { value: "manual", label: "Manual", count: counts.manual },
  ]

  return (
    <div className="flex w-full flex-col gap-5 p-4 sm:p-6 pb-28">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <IconCalendarCheck className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Manual Entry</h1>
            <p className="text-sm text-muted-foreground">
              Record or correct attendance when a punch is missing.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => query && loadRoster(query, true)}
            disabled={!query || isLoading}
          >
            <IconRefresh className={cn("size-4", isLoading && "animate-spin")} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={visibleRows.length === 0}>
            <IconDownload className="size-4" />
            Export
          </Button>
        </div>
      </div>

      {/* Filters (company, date, department, section, designation, search) */}
      <AttendanceCompanyFilter onFilterChange={handleFilterChange} isLoading={isLoading} />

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
              view === v.value && "border-primary ring-1 ring-primary"
            )}
          >
            <div className="text-xs font-medium text-muted-foreground">{v.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {isLoading && !hasLoaded ? <Skeleton className="h-7 w-12" /> : v.count}
            </div>
          </button>
        ))}
      </div>

      {/* Employee list */}
      <div className="rounded-xl border bg-card">
        <div className="flex flex-col gap-3 border-b p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <IconUsers className="size-4 text-muted-foreground" />
            <span className="text-sm font-medium">Employees</span>
            {dateLabel && <span className="text-sm text-muted-foreground">· {dateLabel}</span>}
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
                <TableHead>Employee</TableHead>
                <TableHead className="hidden md:table-cell">Department / Section</TableHead>
                <TableHead className="hidden lg:table-cell">Shift</TableHead>
                <TableHead>In</TableHead>
                <TableHead>Out</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden xl:table-cell">Remarks</TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && !hasLoaded ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={9} className="px-4">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : pageRows.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={9} className="py-16 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-muted-foreground">
                      <IconUsers className="size-8 opacity-40" />
                      <p className="text-sm font-medium text-foreground">
                        {!query ? "Choose a company and date" : rows.length === 0 ? "No employees found" : "Nothing matches"}
                      </p>
                      <p className="text-xs">
                        {!query
                          ? "Employees load automatically once a company is selected."
                          : rows.length === 0
                            ? "Try another department, section or designation."
                            : "Clear the search or pick another view."}
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((row) => {
                  const isSelected = selected.has(row.employeeEntityId)
                  return (
                    <TableRow
                      key={row.employeeEntityId}
                      data-state={isSelected ? "selected" : undefined}
                      onClick={() => toggleRow(row)}
                      className={cn("cursor-pointer", row.isLocked && "cursor-default opacity-70")}
                    >
                      <TableCell className="pl-4" onClick={(e) => e.stopPropagation()}>
                        {row.isLocked ? (
                          <IconLock className="size-4 text-muted-foreground" aria-label="Locked" />
                        ) : (
                          <Checkbox
                            aria-label={`Select ${row.employeeName}`}
                            checked={isSelected}
                            onCheckedChange={() => toggleRow(row)}
                          />
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="text-sm font-medium">{row.employeeName}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {row.employeeId}
                            {row.punchNumber ? ` · Card ${row.punchNumber}` : ""}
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
                      <TableCell className="hidden lg:table-cell text-sm">{row.shiftName || "—"}</TableCell>
                      <TableCell className="text-sm tabular-nums">{row.inTime ?? "—"}</TableCell>
                      <TableCell className="text-sm tabular-nums">
                        {row.outTime ?? "—"}
                        {row.outTime && row.outNextDay && (
                          <span className="ml-1 text-[10px] text-muted-foreground align-super">+1</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge status={row.status} />
                          {row.isManual && (
                            <span
                              title="Entered manually"
                              className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary"
                            >
                              Manual
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="hidden xl:table-cell max-w-[220px] truncate text-xs text-muted-foreground" title={row.remarks ?? ""}>
                        {row.remarks || "—"}
                      </TableCell>
                      <TableCell className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          disabled={row.isLocked}
                          title={row.isLocked ? "Locked by payroll or approval" : "Edit attendance"}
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
              {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, visibleRows.length)} of{" "}
              {visibleRows.length}
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="size-8"
                disabled={safePage === 0}
                onClick={() => setPage(safePage - 1)}
                aria-label="Previous page"
              >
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
          selectedRows.length > 0 ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"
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
            Record attendance
          </Button>
        </div>
      </div>

      <RecordAttendanceDialog
        key={dialogKey}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        date={query?.date ?? query?.fromDate ?? ""}
        employees={dialogTargets}
        isSaving={isSaving}
        onSubmit={handleSave}
      />
    </div>
  )
}
