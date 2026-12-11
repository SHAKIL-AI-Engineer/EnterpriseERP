"use client"

import * as React from "react"
import { IconClockPlus } from "@tabler/icons-react"
import { defaultKitQuery, KitFilter, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { fmtDate, KitHeader, KitPage, money, SampleBadge, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type HrKitQuery, type OtRow } from "@/lib/services/hr-kit"

export default function OtSheetPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("range"))
  const [includeExtra, setIncludeExtra] = React.useState(true)
  const { data, loading } = useKitData(() => hrKitApi.getOtRows(query, true), JSON.stringify(query), [] as OtRow[])

  const hours = (r: OtRow) => r.regularOt + (includeExtra ? r.extraOt : 0)
  const amount = (r: OtRow) => Math.round(hours(r) * r.otRate)
  const rows = includeExtra ? data : data.filter((r) => r.regularOt > 0)

  const columns: KitColumn<OtRow>[] = [
    ...employeeColumns<OtRow>((r) => r.employee),
    { key: "date", header: "Date", cell: (r) => fmtDate(r.date), value: (r) => r.date },
    { key: "in", header: "In", cell: (r) => r.inTime, value: (r) => r.inTime, className: "tabular-nums" },
    { key: "out", header: "Out", cell: (r) => r.outTime, value: (r) => r.outTime, className: "tabular-nums" },
    { key: "reg", header: "OT h", align: "right", cell: (r) => r.regularOt, value: (r) => r.regularOt, total: (l) => sumBy(l, (r) => r.regularOt) },
    ...(includeExtra
      ? [{ key: "extra", header: "Extra OT h", align: "right" as const, cell: (r: OtRow) => r.extraOt || "—", value: (r: OtRow) => r.extraOt, total: (l: OtRow[]) => sumBy(l, (r) => r.extraOt) }]
      : []),
    { key: "rate", header: "Rate", align: "right", cell: (r) => r.otRate.toFixed(2), value: (r) => r.otRate, className: "hidden sm:table-cell" },
    { key: "amt", header: "Amount (৳)", align: "right", cell: (r) => money(amount(r)), value: (r) => amount(r), total: (l) => money(sumBy(l, amount)) },
  ]

  return (
    <KitPage>
      <KitHeader icon={IconClockPlus} title="OT Sheet" description="Overtime by employee and day for a date range." badge={<SampleBadge />} />
      <KitFilter mode="range" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        items={[
          { key: "emp", label: "Employees with OT", value: new Set(rows.map((r) => r.employee.entityId)).size },
          { key: "reg", label: "OT hours", value: sumBy(rows, (r) => r.regularOt), tone: "blue" },
          { key: "extra", label: "Extra OT hours", value: includeExtra ? sumBy(rows, (r) => r.extraOt) : "Hidden", tone: "violet" },
          { key: "amt", label: "OT amount", value: money(sumBy(rows, amount), true), tone: "green" },
        ]}
      />
      <KitTable
        title="Overtime"
        icon={IconClockPlus}
        rows={rows}
        columns={columns}
        getRowId={(r) => `${r.employee.entityId}-${r.date}`}
        loading={loading}
        exportName={`ot-sheet-${query.fromDate}-${query.toDate}`}
        printTitle={`OT Sheet — ${fmtDate(query.fromDate)} to ${fmtDate(query.toDate)}`}
        toolbar={
          <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap text-xs text-muted-foreground">
            <input type="checkbox" checked={includeExtra} onChange={(e) => setIncludeExtra(e.target.checked)} className="accent-primary" />
            Include extra OT
          </label>
        }
      />
    </KitPage>
  )
}
