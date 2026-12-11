"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { IconCalendarTime } from "@tabler/icons-react"
import { defaultKitQuery, KitFilter, monthOf, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { KitHeader, KitPage, money, SampleBadge, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type HrKitQuery, type OtRow } from "@/lib/services/hr-kit"

export default function MonthlyOtSheetPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("month"))
  const [includeExtra, setIncludeExtra] = React.useState(true)
  const month = monthOf(query)
  const { data, loading } = useKitData(() => hrKitApi.getOtRows(query, false), JSON.stringify(query), [] as OtRow[])

  const hours = (r: OtRow) => r.regularOt + (includeExtra ? r.extraOt : 0)
  const amount = (r: OtRow) => Math.round(hours(r) * r.otRate)
  const monthLabel = format(parseISO(`${month}-01`), "MMMM yyyy")

  const columns: KitColumn<OtRow>[] = [
    ...employeeColumns<OtRow>((r) => r.employee, { section: true }),
    { key: "reg", header: "OT h", align: "right", cell: (r) => r.regularOt, value: (r) => r.regularOt, total: (l) => sumBy(l, (r) => r.regularOt) },
    ...(includeExtra
      ? [{ key: "extra", header: "Extra OT h", align: "right" as const, cell: (r: OtRow) => r.extraOt, value: (r: OtRow) => r.extraOt, total: (l: OtRow[]) => sumBy(l, (r) => r.extraOt) }]
      : []),
    { key: "total", header: "Total h", align: "right", cell: (r) => hours(r), value: hours, total: (l) => sumBy(l, hours) },
    { key: "rate", header: "Rate", align: "right", cell: (r) => r.otRate.toFixed(2), value: (r) => r.otRate, className: "hidden sm:table-cell" },
    { key: "amt", header: "Amount (৳)", align: "right", cell: (r) => money(amount(r)), value: amount, total: (l) => money(sumBy(l, amount)) },
    { key: "sign", header: "Signature", cell: () => <span className="inline-block w-20 border-b border-dashed" />, className: "hidden xl:table-cell" },
  ]

  return (
    <KitPage>
      <KitHeader icon={IconCalendarTime} title="Monthly OT Sheet" description={`Overtime totals per employee for ${monthLabel}.`} badge={<SampleBadge />} />
      <KitFilter mode="month" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        items={[
          { key: "emp", label: "Employees", value: data.length },
          { key: "hours", label: "Total OT hours", value: sumBy(data, hours).toLocaleString(), tone: "blue" },
          { key: "avg", label: "Average per employee", value: data.length ? (sumBy(data, hours) / data.length).toFixed(1) : 0 },
          { key: "amt", label: "OT payable", value: money(sumBy(data, amount), true), tone: "green" },
        ]}
      />
      <KitTable
        title="Monthly overtime"
        icon={IconCalendarTime}
        rows={data}
        columns={columns}
        getRowId={(r) => r.employee.entityId}
        loading={loading}
        exportName={`monthly-ot-${month}`}
        printTitle={`Monthly OT Sheet — ${monthLabel}`}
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
