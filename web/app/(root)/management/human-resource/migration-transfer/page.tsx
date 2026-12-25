"use client"

import * as React from "react"
import Link from "next/link"
import type { ColumnDef } from "@tanstack/react-table"
import { format, startOfMonth, startOfYear, subMonths, endOfMonth } from "date-fns"
import { IconAdjustmentsHorizontal, IconArrowsExchange, IconChevronDown, IconPlus, IconSearch, IconX } from "@tabler/icons-react"
import { DataTable } from "@/components/data-table"
import { HrPageHeader } from "@/components/hr/hr-page-header"
import { HrPageShell } from "@/components/hr/hr-page-shell"
import { HrTableCard } from "@/components/hr/hr-table-card"
import { PlacementChanges } from "@/components/hr/placement-changes"
import { StatTile, usePayrollCompanies } from "@/components/payroll/payroll-entry-kit"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { useServerDataTable } from "@/hooks/use-server-data-table"
import { getHttpErrorMessage } from "@/lib/api-response"
import type { HrTransferItem } from "@/lib/services/hr-types"
import { organogramService, type Department, type Designation, type Section } from "@/lib/services/organogram"
import { transferChanges, transferService, type TransferFilters, type TransferSummary } from "@/lib/services/transfer"
import { cn } from "@/lib/utils"

const NEW_TRANSFER = "/management/human-resource/migration-transfer/new"

type Filters = Omit<TransferFilters, "companyId">
const EMPTY: Filters = { search: "", fromDate: "", toDate: "", direction: "", departmentId: "", sectionId: "", designationId: "", change: "" }

const iso = (d: Date) => format(d, "yyyy-MM-dd")
const parseDay = (s?: string) => (s ? new Date(`${s}T00:00:00`) : undefined)

function datePresets() {
  const now = new Date()
  const last = subMonths(now, 1)
  return [
    { label: "All time", fromDate: "", toDate: "" },
    { label: "This month", fromDate: iso(startOfMonth(now)), toDate: iso(endOfMonth(now)) },
    { label: "Last month", fromDate: iso(startOfMonth(last)), toDate: iso(endOfMonth(last)) },
    { label: "This year", fromDate: iso(startOfYear(now)), toDate: iso(now) },
  ]
}

export default function MigrationTransferPage() {
  const { companies, companyId, setCompanyId, companyGuid } = usePayrollCompanies()
  const [filters, setFilters] = React.useState<Filters>(EMPTY)
  const [search, setSearch] = React.useState("")
  const [rows, setRows] = React.useState<HrTransferItem[]>([])
  const [summary, setSummary] = React.useState<TransferSummary | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [retry, setRetry] = React.useState(0)
  const table = useServerDataTable()
  const { buildQueryParams, applyPaginationMeta, resetToFirstPage, getAll } = table
  const presets = React.useMemo(() => datePresets(), [])

  const update = React.useCallback(
    (patch: Partial<Filters>) => {
      setFilters((f) => ({ ...f, ...patch }))
      resetToFirstPage()
    },
    [resetToFirstPage],
  )

  // Search as you type, without a request per keystroke.
  React.useEffect(() => {
    if (search === filters.search) return
    const timer = setTimeout(() => update({ search }), 350)
    return () => clearTimeout(timer)
  }, [search, filters.search, update])

  React.useEffect(() => {
    if (!companyGuid) return
    let stale = false
    setLoading(true)
    transferService
      .list({ ...filters, companyId: companyGuid }, buildQueryParams())
      .then((page) => {
        if (stale) return
        setRows(page.items)
        setError(null)
        applyPaginationMeta({
          page: page.page,
          pageSize: page.pageSize,
          totalCount: page.totalCount,
          totalPages: page.totalPages,
          hasNextPage: page.hasNextPage ?? page.page < page.totalPages,
          hasPreviousPage: page.hasPreviousPage ?? page.page > 1,
          getAll: page.getAll ?? getAll,
        })
      })
      .catch((err) => {
        if (stale) return
        setRows([])
        setError(getHttpErrorMessage(err, "Couldn't load transfers"))
      })
      .finally(() => !stale && setLoading(false))
    return () => {
      stale = true
    }
  }, [companyGuid, filters, buildQueryParams, applyPaginationMeta, getAll, retry])

  React.useEffect(() => {
    if (!companyGuid) return
    let stale = false
    setSummary(null)
    transferService
      .summary({ ...filters, companyId: companyGuid })
      .then((s) => !stale && setSummary(s))
      .catch(() => !stale && setSummary(null))
    return () => {
      stale = true
    }
  }, [companyGuid, filters, retry])

  const columns = React.useMemo<ColumnDef<HrTransferItem>[]>(
    () => [
      {
        id: "employeeName",
        accessorKey: "fullName",
        header: "Employee",
        cell: ({ row: { original: t } }) => (
          <Link href={`/management/human-resource/employee-info/${encodeURIComponent(t.employeeCode)}?companyId=${companyId}`} className="group block">
            <span className="block font-medium group-hover:underline">{t.fullName}</span>
            <span className="block text-xs tabular-nums text-muted-foreground">{t.employeeCode}</span>
          </Link>
        ),
      },
      {
        id: "changes",
        header: "What changed",
        enableSorting: false,
        cell: ({ row }) => <PlacementChanges changes={transferChanges(row.original)} empty="Details were not recorded" />,
      },
      {
        id: "transferDate",
        accessorKey: "effectiveDate",
        header: "Effective",
        cell: ({ row }) => <span className="whitespace-nowrap text-sm tabular-nums">{format(new Date(row.original.effectiveDate), "dd MMM yyyy")}</span>,
      },
      {
        id: "reason",
        header: "Reason",
        enableSorting: false,
        cell: ({ row }) => <span className="block max-w-xs text-sm whitespace-normal text-muted-foreground">{row.original.reason || "—"}</span>,
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        header: "Recorded",
        cell: ({ row }) => <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{format(new Date(row.original.createdAt), "dd MMM yyyy, HH:mm")}</span>,
      },
    ],
    [companyId],
  )

  const filtered = Object.values(filters).some(Boolean)
  const clearAll = () => {
    setSearch("")
    update(EMPTY)
  }

  return (
    <HrPageShell>
      <HrPageHeader
        icon={<IconArrowsExchange className="size-6" />}
        title="Migration & Transfers"
        description="Every move between departments, sections, designations, grades, lines and supervisors."
        actions={
          <Button asChild>
            <Link href={NEW_TRANSFER}><IconPlus className="size-4" /> New Transfer</Link>
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile tone="sky" label="Transfers" value={summary?.transfers.toLocaleString() ?? "—"} hint={filtered ? "Matching the filters" : "All time"} />
        <StatTile tone="violet" label="Employees moved" value={summary?.employees.toLocaleString() ?? "—"} />
        <StatTile tone="emerald" label="This month" value={summary?.thisMonth.toLocaleString() ?? "—"} />
        <StatTile tone="amber" label="Department changes" value={summary?.departmentChanges.toLocaleString() ?? "—"} />
        <StatTile tone="rose" label="Designation changes" value={summary?.designationChanges.toLocaleString() ?? "—"} />
      </div>

      <section aria-label="Filters" className="space-y-3 rounded-xl border bg-card p-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <div className="space-y-1">
            <Label htmlFor="transfer-company" className="text-xs text-muted-foreground">Company</Label>
            <NativeSelect
              id="transfer-company"
              value={companyId}
              onChange={(e) => {
                setCompanyId(e.target.value)
                update({ departmentId: "", sectionId: "", designationId: "" })
              }}
            >
              {companies.map((c) => <option key={c.id} value={c.id}>{c.companyNameEn}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="transfer-search" className="text-xs text-muted-foreground">Search</Label>
            <div className="relative">
              <IconSearch className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
              <Input id="transfer-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Employee ID, name or reason" className="pl-8" />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((p) => {
            const active = p.fromDate === filters.fromDate && p.toDate === filters.toDate
            return (
              <Button key={p.label} size="sm" variant={active ? "secondary" : "ghost"} aria-pressed={active} onClick={() => update({ fromDate: p.fromDate, toDate: p.toDate })}>
                {p.label}
              </Button>
            )
          })}
          {filtered && (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={clearAll}><IconX className="size-4" /> Clear all</Button>
          )}
        </div>
        <TransferAdvancedFilters key={companyId} companyNumericId={companyId ? Number(companyId) : undefined} value={filters} onChange={update} />
      </section>

      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/5 p-4 text-sm">
          {error}
          <Button size="sm" variant="outline" onClick={() => setRetry((n) => n + 1)}>Try again</Button>
        </div>
      ) : !loading && rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card py-16 text-center">
          <IconArrowsExchange className="size-8 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">{filtered ? "No transfers match these filters." : "No transfers have been recorded for this company."}</p>
          {filtered ? (
            <Button variant="outline" size="sm" onClick={clearAll}>Clear filters</Button>
          ) : (
            <Button asChild size="sm"><Link href={NEW_TRANSFER}>Record the first transfer</Link></Button>
          )}
        </div>
      ) : (
        <HrTableCard>
          <DataTable
            data={rows}
            columns={columns}
            showActions={false}
            showTabs={false}
            isLoading={loading}
            paginationMode="server"
            pageIndex={table.pageIndex}
            pageSize={table.pageSize}
            getAll={table.getAll}
            pageCount={table.pageCount}
            rowCount={table.rowCount}
            onPaginationChange={table.handlePaginationChange}
            onSortingChange={table.onSortParamsChange}
          />
        </HrTableCard>
      )}
    </HrPageShell>
  )
}

function TransferAdvancedFilters({
  companyNumericId,
  value,
  onChange,
}: {
  companyNumericId?: number
  value: Filters
  onChange: (patch: Partial<Filters>) => void
}) {
  const [open, setOpen] = React.useState(false)
  const [departments, setDepartments] = React.useState<Department[]>([])
  const [sections, setSections] = React.useState<Section[]>([])
  const [designations, setDesignations] = React.useState<Designation[]>([])
  const { departmentId, sectionId } = value
  const count = [value.direction, value.departmentId, value.sectionId, value.designationId, value.change].filter(Boolean).length

  React.useEffect(() => {
    if (!companyNumericId) return
    let stale = false
    organogramService.getDepartments({ companyId: companyNumericId }).then((d) => !stale && setDepartments(d)).catch(() => {})
    return () => { stale = true }
  }, [companyNumericId])

  React.useEffect(() => {
    let stale = false
    setSections([])
    if (departmentId) organogramService.getSections({ departmentId }).then((s) => !stale && setSections(s)).catch(() => {})
    return () => { stale = true }
  }, [departmentId])

  React.useEffect(() => {
    let stale = false
    setDesignations([])
    if (sectionId) organogramService.getDesignations({ sectionId }).then((d) => !stale && setDesignations(d)).catch(() => {})
    return () => { stale = true }
  }, [sectionId])

  const field = (id: string, label: string, control: React.ReactNode) => (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
      {control}
    </div>
  )

  return (
    <div className="rounded-lg border bg-muted/10">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="transfer-advanced" className="flex w-full items-center gap-2 px-3 py-2 text-sm font-medium">
        <IconAdjustmentsHorizontal className="size-4 text-muted-foreground" />
        Advanced filters
        {count > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] text-primary-foreground">{count}</span>}
        <IconChevronDown className={cn("ml-auto size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div id="transfer-advanced" className="grid gap-3 border-t p-3 sm:grid-cols-2 lg:grid-cols-4">
          {field("tf-change", "What changed", (
            <NativeSelect id="tf-change" value={value.change} onChange={(e) => onChange({ change: e.target.value as Filters["change"] })}>
              <option value="">Any change</option>
              <option value="department">Department</option>
              <option value="section">Section</option>
              <option value="designation">Designation</option>
              <option value="grade">Grade</option>
              <option value="line">Line</option>
              <option value="supervisor">Supervisor</option>
            </NativeSelect>
          ))}
          {field("tf-direction", "Match department, section, designation", (
            <NativeSelect id="tf-direction" value={value.direction} onChange={(e) => onChange({ direction: e.target.value as Filters["direction"] })}>
              <option value="">Moved from or to</option>
              <option value="from">Moved from</option>
              <option value="to">Moved to</option>
            </NativeSelect>
          ))}
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Effective from</Label>
            <DatePicker date={parseDay(value.fromDate)} setDate={(d) => onChange({ fromDate: d ? iso(d) : "" })} className="w-full" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Effective to</Label>
            <DatePicker date={parseDay(value.toDate)} setDate={(d) => onChange({ toDate: d ? iso(d) : "" })} className="w-full" />
          </div>
          {field("tf-department", "Department", (
            <NativeSelect id="tf-department" value={value.departmentId} onChange={(e) => onChange({ departmentId: e.target.value, sectionId: "", designationId: "" })}>
              <option value="">All departments</option>
              {departments.map((d) => <option key={d.entityId} value={d.entityId}>{d.nameEn}</option>)}
            </NativeSelect>
          ))}
          {field("tf-section", "Section", (
            <NativeSelect id="tf-section" value={value.sectionId} disabled={!departmentId} onChange={(e) => onChange({ sectionId: e.target.value, designationId: "" })}>
              <option value="">{departmentId ? "All sections" : "Choose a department first"}</option>
              {sections.map((s) => <option key={s.entityId} value={s.entityId}>{s.nameEn}</option>)}
            </NativeSelect>
          ))}
          {field("tf-designation", "Designation", (
            <NativeSelect id="tf-designation" value={value.designationId} disabled={!sectionId} onChange={(e) => onChange({ designationId: e.target.value })}>
              <option value="">{sectionId ? "All designations" : "Choose a section first"}</option>
              {designations.map((d) => <option key={d.entityId} value={d.entityId}>{d.nameEn}</option>)}
            </NativeSelect>
          ))}
        </div>
      )}
    </div>
  )
}
