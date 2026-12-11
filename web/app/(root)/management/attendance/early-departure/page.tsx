"use client"

import * as React from "react"
import { IconCheck, IconDoorExit } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { defaultKitQuery, KitFilter, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { fmtDate, KitHeader, KitPage, Pill, SampleBadge, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type HrKitQuery, type LateEarlyRecord } from "@/lib/services/hr-kit"
import { cn } from "@/lib/utils"

type View = "all" | "pending" | "approved" | "long"

export default function EarlyDeparturePage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("range"))
  const [view, setView] = React.useState<View>("all")
  const [approvedNow, setApprovedNow] = React.useState<Set<string>>(() => new Set())
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())
  const { data, loading } = useKitData(
    async () => (await hrKitApi.getLateEarly(query)).filter((r) => r.earlyMinutes > 0),
    JSON.stringify(query),
    [] as LateEarlyRecord[],
  )

  const approved = React.useMemo(
    () => new Set([...data.filter((r) => r.approved).map((r) => r.id), ...approvedNow]),
    [data, approvedNow],
  )
  const rows = data.filter((r) => {
    if (view === "pending") return !approved.has(r.id)
    if (view === "approved") return approved.has(r.id)
    if (view === "long") return r.earlyMinutes >= 60
    return true
  })

  const approve = async (ids: string[]) => {
    try {
      const result = await hrKitApi.approveEarlyDepartures(query.companyId, ids)
      setApprovedNow((prev) => new Set([...prev, ...ids]))
      setSelected(new Set())
      toast.success(
        `${result.approved} early departure${result.approved === 1 ? "" : "s"} approved as gate pass${result.skipped ? ` · ${result.skipped} skipped (already approved or payroll locked)` : ""}`,
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
    }
  }

  const columns: KitColumn<LateEarlyRecord>[] = [
    ...employeeColumns<LateEarlyRecord>((r) => r.employee, { section: true }),
    { key: "date", header: "Date", cell: (r) => fmtDate(r.date), value: (r) => r.date },
    { key: "shift", header: "Shift end", cell: (r) => r.shiftEnd, value: (r) => r.shiftEnd, className: "hidden sm:table-cell tabular-nums" },
    { key: "out", header: "Out", cell: (r) => r.outTime, value: (r) => r.outTime, className: "tabular-nums" },
    {
      key: "early",
      header: "Early (min)",
      align: "right",
      cell: (r) => <span className={cn(r.earlyMinutes >= 60 && "font-semibold text-red-600 dark:text-red-400")}>{r.earlyMinutes}</span>,
      value: (r) => r.earlyMinutes,
      total: (list) => sumBy(list, (r) => r.earlyMinutes),
    },
    { key: "reason", header: "Reason", cell: (r) => r.reason || "—", value: (r) => r.reason ?? "", className: "hidden lg:table-cell" },
    {
      key: "status",
      header: "Status",
      cell: (r) => (approved.has(r.id) ? <Pill tone="green">Gate pass</Pill> : <Pill tone="amber">Unapproved</Pill>),
      value: (r) => (approved.has(r.id) ? "Gate pass" : "Unapproved"),
    },
  ]

  return (
    <KitPage className="pb-28">
      <KitHeader
        icon={IconDoorExit}
        title="Early Departure"
        description="Employees who left before shift end; approve valid ones as gate pass."
        badge={<SampleBadge />}
      />
      <KitFilter mode="range" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        active={view}
        onSelect={(k) => setView(k as View)}
        items={[
          { key: "all", label: "Early departures", value: data.length },
          { key: "pending", label: "Unapproved", value: data.filter((r) => !approved.has(r.id)).length, tone: "amber" },
          { key: "approved", label: "Gate pass", value: data.filter((r) => approved.has(r.id)).length, tone: "green" },
          { key: "long", label: "1 hour or more", value: data.filter((r) => r.earlyMinutes >= 60).length, tone: "red" },
        ]}
      />
      <KitTable
        title="Early departures"
        icon={IconDoorExit}
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        exportName={`early-departure-${query.fromDate}-${query.toDate}`}
        printTitle={`Early Departure — ${fmtDate(query.fromDate)} to ${fmtDate(query.toDate)}`}
        selection={{ selected, onChange: setSelected, isSelectable: (r) => !approved.has(r.id) }}
      />

      <div
        className={cn(
          "fixed inset-x-0 bottom-6 z-40 flex justify-center px-4 transition-all duration-200",
          selected.size ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0",
        )}
      >
        <div className="flex items-center gap-3 rounded-full border bg-background/95 py-2 pl-5 pr-2 shadow-lg backdrop-blur">
          <span className="text-sm">
            <span className="font-semibold tabular-nums">{selected.size}</span> selected
          </span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
          <Button size="sm" className="rounded-full" onClick={() => approve([...selected])}>
            <IconCheck className="size-4" />
            Approve gate pass
          </Button>
        </div>
      </div>
    </KitPage>
  )
}
