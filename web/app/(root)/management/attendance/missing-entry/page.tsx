"use client"

import * as React from "react"
import { addDays, format, parseISO } from "date-fns"
import {
  IconAlertTriangle,
  IconChevronLeft,
  IconChevronRight,
  IconClockEdit,
  IconLock,
  IconLogin2,
  IconLogout2,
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
import { FixPunchDialog, type FixPunchValues } from "@/components/attendance/missing-entry/fix-punch-dialog"
import { HrReportExportButtons } from "@/components/reports/hr-report-export-buttons"
import { useAuth } from "@/components/providers/auth-provider"
import {
  attendanceApi,
  toAttendanceExportParams,
  type AttendanceQuery,
  type MissingEntry,
} from "@/lib/services/attendance-api"
import { getHttpErrorMessage } from "@/lib/api-response"
import { cn } from "@/lib/utils"

type View = "all" | "in" | "out" | "locked"

const PAGE_SIZE = 50

const rowKey = (r: MissingEntry) => r.attendanceId ?? `${r.employeeId}|${r.date}`

function MissingPill() {
  return (
    <span className="inline-flex items-center rounded-md bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-600/20 dark:bg-red-500/10 dark:text-red-400">
      Missing
    </span>
  )
}

function statusLabel(status: string) {
  if (status === "LeaveWithoutPay") return "Leave w/o pay"
  return status.replace(/([a-z])([A-Z])/g, "$1 $2")
}

export default function MissingEntryPage() {
  const { user } = useAuth()
  const [query, setQuery] = React.useState<AttendanceQuery | null>(null)
  const [rows, setRows] = React.useState<MissingEntry[]>([])
  const [isLoading, setIsLoading] = React.useState(false)
  const [hasLoaded, setHasLoaded] = React.useState(false)
  const [isSaving, setIsSaving] = React.useState(false)

  const [view, setView] = React.useState<View>("all")
  const [search, setSearch] = React.useState("")
  const [page, setPage] = React.useState(0)
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())

  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [dialogTargets, setDialogTargets] = React.useState<MissingEntry[]>([])
  const [dialogKey, setDialogKey] = React.useState(0)

  const requestId = React.useRef(0)

  const loadRows = React.useCallback(async (q: AttendanceQuery, keepSelection = false) => {
    const id = ++requestId.current
    setIsLoading(true)
    try {
      const data = await attendanceApi.getMissingEntries(q)
      if (id !== requestId.current) return // a newer request replaced this one
      // Only one punch missing; days with neither punch are absences, handled in Manual Entry.
      const entries = (data?.entries ?? [])
        .filter((e) => e.missingType === "InTime" || e.missingType === "OutTime")
        .sort((a, b) => a.date.localeCompare(b.date) || a.employeeId.localeCompare(b.employeeId))
      setRows(entries)
      setHasLoaded(true)
      if (!keepSelection) setSelected(new Set())
      else setSelected((prev) => new Set(entries.map(rowKey).filter((k) => prev.has(k))))
    } catch (error) {
      if (id !== requestId.current) return
      toast.error(getHttpErrorMessage(error, "Could not load missing punches"))
    } finally {
      if (id === requestId.current) setIsLoading(false)
    }
  }, [])

  const handleFilterChange = React.useCallback(
    ({ query: q }: AttendanceFilterPayload) => {
      setQuery(q)
      setView("all")
      setPage(0)
      void loadRows(q)
    },
    [loadRows],
  )

  // ---- derived data -------------------------------------------------------

  const counts = React.useMemo(() => {
    let missingIn = 0
    let missingOut = 0
    let locked = 0
    for (const r of rows) {
      if (r.missingType === "InTime") missingIn++
      else missingOut++
      if (r.isLocked) locked++
    }
    return { all: rows.length, in: missingIn, out: missingOut, locked }
  }, [rows])

  const visibleRows = React.useMemo(() => {
    const term = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (view === "in" && r.missingType !== "InTime") return false
      if (view === "out" && r.missingType !== "OutTime") return false
      if (view === "locked" && !r.isLocked) return false
      if (!term) return true
      return (
        r.employeeId.toLowerCase().includes(term) ||
        r.employeeName.toLowerCase().includes(term) ||
        String(r.employeeCard).includes(term) ||
        r.department.toLowerCase().includes(term) ||
        (r.section ?? "").toLowerCase().includes(term) ||
        r.designation.toLowerCase().includes(term)
      )
    })
  }, [rows, view, search])

  const pageCount = Math.max(1, Math.ceil(visibleRows.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const pageRows = visibleRows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)

  const selectableVisible = React.useMemo(() => visibleRows.filter((r) => !r.isLocked), [visibleRows])
  const selectedRows = React.useMemo(() => rows.filter((r) => selected.has(rowKey(r))), [rows, selected])
  const allVisibleSelected = selectableVisible.length > 0 && selectableVisible.every((r) => selected.has(rowKey(r)))
  const someVisibleSelected = selectableVisible.some((r) => selected.has(rowKey(r)))

  // ---- selection -----------------------------------------------------------

  const toggleRow = (row: MissingEntry) => {
    if (row.isLocked) return
    const key = rowKey(row)
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) selectableVisible.forEach((r) => next.delete(rowKey(r)))
      else selectableVisible.forEach((r) => next.add(rowKey(r)))
      return next
    })
  }

  // ---- actions -------------------------------------------------------------

  const openDialog = (targets: MissingEntry[]) => {
    if (targets.length === 0) return
    setDialogTargets(targets)
    setDialogKey((k) => k + 1)
    setDialogOpen(true)
  }

  const handleSave = async (values: FixPunchValues) => {
    if (!query) return
    setIsSaving(true)
    try {
      // Wall-clock "yyyy-MM-ddTHH:mm:00" (no time zone), only for the missing punch; the recorded one is kept.
      const result = await attendanceApi.bulkAdjust({
        companyId: query.companyId,
        // The server uses the signed-in user; this only satisfies the request shape.
        adminId: user?.id ?? "00000000-0000-0000-0000-000000000001",
        entries: dialogTargets.map((r) => {
          const outDay = values.outNextDay ? format(addDays(parseISO(r.date), 1), "yyyy-MM-dd") : r.date
          return {
            dailyAttendanceId: r.attendanceId ?? undefined,
            employeeID: r.employeeId,
            date: r.date,
            inTime: r.missingType === "InTime" ? `${r.date}T${values.inTime}:00` : null,
            outTime: r.missingType === "OutTime" ? `${outDay}T${values.outTime}:00` : null,
            remarks: values.remarks.trim() || "Missing punch corrected",
          }
        }),
      })
      if (result?.failedCount) {
        toast.warning(`Fixed ${result.successCount} · ${result.failedCount} failed`, {
          description: result.errors.slice(0, 3).join("\n"),
        })
      } else {
        toast.success(`Fixed ${result?.successCount ?? dialogTargets.length} missing ${dialogTargets.length === 1 ? "punch" : "punches"}`)
      }
      setDialogOpen(false)
      setSelected(new Set())
      await loadRows(query, true)
    } catch (error) {
      toast.error(getHttpErrorMessage(error, "Could not fix the punches"))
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
    { value: "all", label: "All missing", count: counts.all, icon: IconAlertTriangle, tone: "text-red-600 dark:text-red-400" },
    { value: "in", label: "Missing In", count: counts.in, icon: IconLogin2, tone: "text-amber-600 dark:text-amber-400" },
    { value: "out", label: "Missing Out", count: counts.out, icon: IconLogout2, tone: "text-amber-600 dark:text-amber-400" },
    { value: "locked", label: "Locked", count: counts.locked, icon: IconLock, tone: "text-muted-foreground" },
  ]

  return (
    <div className="flex w-full flex-col gap-5 p-4 sm:p-6 pb-28">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <IconAlertTriangle className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Punch Missing Info</h1>
            <p className="text-sm text-muted-foreground">Days with only an In or only an Out punch. Fill in the missing one.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => query && loadRows(query, true)} disabled={!query || isLoading}>
            <IconRefresh className={cn("size-4", isLoading && "animate-spin")} />
            Refresh
          </Button>
          {query && (
            <HrReportExportButtons
              exportUrl="/api/v1/attendance/reports/missing-entries"
              params={toAttendanceExportParams(query)}
              filePrefix={`missing-entries-${query.fromDate}`}
              disabled={isLoading || rows.length === 0}
            />
          )}
        </div>
      </div>

      {/* Filters (company, date range, department, section, designation, group, missing punch, search) */}
      <AttendanceCompanyFilter
        showDate={false}
        showDateRange
        showGroup
        showMissingType
        initialStartDate={format(new Date(new Date().getFullYear(), new Date().getMonth(), 1), "yyyy-MM-dd")}
        initialEndDate={format(new Date(), "yyyy-MM-dd")}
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
            <IconAlertTriangle className="size-4 text-muted-foreground" />
            <span className="text-sm font-medium">Missing punches</span>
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
                <TableHead className="hidden sm:table-cell">Status</TableHead>
                <TableHead className="hidden xl:table-cell">Remarks</TableHead>
                <TableHead className="w-12 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && !hasLoaded ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={10} className="px-4">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : pageRows.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={10} className="py-16 text-center">
                    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 text-muted-foreground">
                      <IconAlertTriangle className="size-8 opacity-40" />
                      <p className="text-sm font-medium text-foreground">
                        {!query ? "Choose a company and date range" : rows.length === 0 ? "No missing punches" : "Nothing matches"}
                      </p>
                      <p className="text-xs">
                        {!query
                          ? "Missing punches load automatically once a company is selected."
                          : rows.length === 0
                            ? "No recorded day matching these filters is missing a punch."
                            : "Clear the search or pick another view."}
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((row) => {
                  const key = rowKey(row)
                  const isSelected = selected.has(key)
                  return (
                    <TableRow
                      key={key}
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
                      <TableCell className="text-sm tabular-nums">{row.inTime ?? <MissingPill />}</TableCell>
                      <TableCell className="text-sm tabular-nums">
                        {row.outTime ? (
                          <>
                            {row.outTime}
                            {row.outNextDay && <span className="ml-1 text-[10px] text-muted-foreground align-super">+1</span>}
                          </>
                        ) : (
                          <MissingPill />
                        )}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell text-xs text-muted-foreground">{statusLabel(row.status)}</TableCell>
                      <TableCell className="hidden xl:table-cell max-w-[220px] truncate text-xs text-muted-foreground" title={row.remarks ?? ""}>
                        {row.remarks || "—"}
                      </TableCell>
                      <TableCell className="pr-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          disabled={row.isLocked}
                          title={row.isLocked ? "Locked by payroll or approval" : "Fix missing punch"}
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
            Fix punches
          </Button>
        </div>
      </div>

      <FixPunchDialog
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
