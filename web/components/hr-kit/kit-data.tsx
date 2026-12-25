"use client"

import * as React from "react"
import { endOfMonth, format, startOfMonth } from "date-fns"
import { IconBuilding, IconSearch, IconUser } from "@tabler/icons-react"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Skeleton } from "@/components/ui/skeleton"
import { AttendanceCompanyFilter, type AttendanceFilterPayload } from "@/components/attendance/attendance-company-filter"
import { useCompanyContext } from "@/components/providers/company-context"
import { useCompanyFilterScope } from "@/hooks/use-company-filter-scope"
import { hrKitApi, type HrKitQuery, type KitEmployee } from "@/lib/services/hr-kit"
import { cn } from "@/lib/utils"
import type { LetterheadCompany } from "./print"

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

/**
 * Load data for a key. `loading` is true until the result for the current
 * key arrives; `setData` edits the loaded result locally (entry screens).
 */
export function useKitData<T>(load: () => Promise<T>, key: string, initial: T) {
  const [reloadTick, setReloadTick] = React.useState(0)
  const fullKey = `${key}#${reloadTick}`
  const [state, setState] = React.useState<{ key: string | null; data: T; error?: unknown }>({ key: null, data: initial })
  const loadRef = React.useRef(load)

  React.useEffect(() => {
    loadRef.current = load
  })

  React.useEffect(() => {
    let alive = true
    loadRef.current().then(
      (data) => {
        if (alive) setState({ key: fullKey, data })
      },
      (error: unknown) => {
        if (alive) setState((s) => ({ ...s, key: fullKey, error }))
      },
    )
    return () => {
      alive = false
    }
  }, [fullKey])

  const setData = React.useCallback((update: (data: T) => T) => setState((s) => ({ ...s, data: update(s.data) })), [])
  const reload = React.useCallback(() => setReloadTick((n) => n + 1), [])

  /** Set when the last load failed; `data` is then the previous result. */
  const error = state.key === fullKey ? state.error : undefined

  return { data: state.data, error, loading: state.key !== fullKey, reload, setData }
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export type KitFilterMode = "date" | "range" | "month"

export function defaultKitQuery(mode: KitFilterMode): HrKitQuery {
  const today = new Date()
  if (mode === "date") {
    const d = format(today, "yyyy-MM-dd")
    return { fromDate: d, toDate: d }
  }
  return { fromDate: format(startOfMonth(today), "yyyy-MM-dd"), toDate: format(mode === "month" ? endOfMonth(today) : today, "yyyy-MM-dd") }
}

/** Company / date / department filter shared by every report. Wraps `AttendanceCompanyFilter`. */
export function KitFilter({
  mode,
  value,
  onChange,
  isLoading,
}: {
  mode: KitFilterMode
  value: HrKitQuery
  onChange: (query: HrKitQuery) => void
  isLoading?: boolean
}) {
  const handle = React.useCallback(
    ({ query }: AttendanceFilterPayload) => {
      let { fromDate, toDate } = query
      if (mode === "month") {
        const start = new Date(`${fromDate.slice(0, 7)}-01T00:00:00`)
        fromDate = format(start, "yyyy-MM-dd")
        toDate = format(endOfMonth(start), "yyyy-MM-dd")
      }
      onChange({
        companyId: query.companyId,
        fromDate,
        toDate,
        departmentId: query.departmentId,
        sectionId: query.sectionId,
        designationId: query.designationId,
        searchTerm: query.searchTerm,
      })
    },
    [mode, onChange],
  )

  return (
    <AttendanceCompanyFilter
      onFilterChange={handle}
      isLoading={isLoading}
      showDate={mode !== "month"}
      showDateRange={mode === "range"}
      showMonth={mode === "month"}
      initialDate={value.fromDate}
      initialStartDate={value.fromDate}
      initialEndDate={value.toDate}
    />
  )
}

export function monthOf(query: HrKitQuery) {
  return query.fromDate.slice(0, 7)
}

// ---------------------------------------------------------------------------
// Company
// ---------------------------------------------------------------------------

const FALLBACK_COMPANY: LetterheadCompany = { name: "Your Company Ltd.", address: "Factory address" }

export function useLetterheadCompany(companyEntityId?: string): LetterheadCompany {
  const { companies } = useCompanyContext()
  const company = companies.find((c) => c.entityId === companyEntityId) ?? companies[0]
  if (!company) return FALLBACK_COMPANY
  return { name: company.companyNameEn || FALLBACK_COMPANY.name, address: company.addressEn || undefined }
}

export function CompanySelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { companies, isCompanyLocked, defaultCompany } = useCompanyFilterScope()
  const effective = value || defaultCompany?.entityId || ""
  return (
    <div className="relative">
      <IconBuilding className="pointer-events-none absolute left-2.5 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
      <NativeSelect
        value={effective}
        onChange={(e) => onChange(e.target.value)}
        disabled={isCompanyLocked || companies.length === 0}
        className="h-9 w-full pl-8"
      >
        {companies.length === 0 && <option value="">Sample company</option>}
        {companies.map((c) => (
          <option key={c.entityId} value={c.entityId}>
            {c.companyNameEn}
          </option>
        ))}
      </NativeSelect>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Employee picker
// ---------------------------------------------------------------------------

export function EmployeePicker({
  value,
  onChange,
  companyId,
  filter,
  className,
}: {
  value: KitEmployee | null
  onChange: (employee: KitEmployee) => void
  companyId?: string
  filter?: (employee: KitEmployee) => boolean
  className?: string
}) {
  const [term, setTerm] = React.useState("")
  const { data, loading } = useKitData(
    () => hrKitApi.searchEmployees({ companyId, searchTerm: term }),
    `${companyId ?? ""}|${term}`,
    [] as KitEmployee[],
  )
  const list = filter ? data.filter(filter) : data

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search ID, name, card…" className="h-9 pl-8" />
      </div>
      <div className="max-h-72 overflow-y-auto rounded-lg border">
        {loading && !list.length ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : !list.length ? (
          <div className="p-6 text-center text-xs text-muted-foreground">No employees found</div>
        ) : (
          list.map((e) => {
            const active = value?.entityId === e.entityId
            return (
              <button
                key={e.entityId}
                type="button"
                onClick={() => onChange(e)}
                className={cn(
                  "flex w-full items-center gap-3 border-b px-3 py-2 text-left last:border-b-0 hover:bg-muted/50",
                  active && "bg-primary/10 hover:bg-primary/10",
                )}
              >
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold",
                    active && "bg-primary text-primary-foreground",
                  )}
                >
                  {e.nameEn.replace(/^(Md\.|Mst\.)\s*/, "").charAt(0)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{e.nameEn}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {e.employeeId} · {e.designation}
                  </span>
                </span>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}

export function EmptyPreview({ text = "Select an employee to preview the document." }: { text?: string }) {
  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/20 p-8 text-center text-muted-foreground">
      <IconUser className="size-8 opacity-40" />
      <p className="text-sm">{text}</p>
    </div>
  )
}
