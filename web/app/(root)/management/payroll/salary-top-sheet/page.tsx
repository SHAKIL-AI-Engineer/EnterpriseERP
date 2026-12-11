"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { IconReportMoney } from "@tabler/icons-react"
import { defaultKitQuery, KitFilter, monthOf, useKitData } from "@/components/hr-kit/kit-data"
import { KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { KitHeader, KitPage, money, SampleBadge, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type HrKitQuery, type SalaryRow } from "@/lib/services/hr-kit"

interface TopRow {
  department: string
  headcount: number
  gross: number
  absentDeduction: number
  otHours: number
  otAmount: number
  attendanceBonus: number
  advance: number
  stamp: number
  net: number
}

type GroupBy = "department" | "section"

export default function SalaryTopSheetPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("month"))
  const [groupBy, setGroupBy] = React.useState<GroupBy>("department")
  const month = monthOf(query)
  const { data, loading } = useKitData(() => hrKitApi.getSalaryRows(month, query), JSON.stringify(query), [] as SalaryRow[])

  const rows = React.useMemo<TopRow[]>(() => {
    const map = new Map<string, TopRow>()
    for (const r of data) {
      const k = groupBy === "department" ? r.employee.department : r.employee.section
      const t = map.get(k) ?? { department: k, headcount: 0, gross: 0, absentDeduction: 0, otHours: 0, otAmount: 0, attendanceBonus: 0, advance: 0, stamp: 0, net: 0 }
      t.headcount++
      t.gross += r.breakup.gross
      t.absentDeduction += r.absentDeduction
      t.otHours += r.otHours
      t.otAmount += r.otAmount
      t.attendanceBonus += r.attendanceBonus
      t.advance += r.advance
      t.stamp += r.stamp
      t.net += r.netPayable
      map.set(k, t)
    }
    return [...map.values()].sort((a, b) => a.department.localeCompare(b.department))
  }, [data, groupBy])

  const m = (pick: (r: TopRow) => number) => ({
    cell: (r: TopRow) => money(pick(r)),
    value: pick,
    total: (l: TopRow[]) => money(sumBy(l, pick)),
    align: "right" as const,
  })

  const columns: KitColumn<TopRow>[] = [
    { key: "sl", header: "#", cell: (_, i) => i + 1, className: "w-10 text-muted-foreground" },
    { key: "dept", header: groupBy === "department" ? "Department" : "Section", exportHeader: "Group", cell: (r) => <span className="font-medium">{r.department}</span>, value: (r) => r.department },
    { key: "hc", header: "Manpower", align: "right", cell: (r) => r.headcount, value: (r) => r.headcount, total: (l) => sumBy(l, (r) => r.headcount) },
    { key: "gross", header: "Gross", ...m((r) => r.gross) },
    { key: "abs", header: "Absent ded.", ...m((r) => r.absentDeduction), className: "hidden md:table-cell" },
    { key: "oth", header: "OT h", align: "right", cell: (r) => r.otHours.toLocaleString(), value: (r) => r.otHours, total: (l) => sumBy(l, (r) => r.otHours).toLocaleString(), className: "hidden lg:table-cell" },
    { key: "ota", header: "OT amount", ...m((r) => r.otAmount) },
    { key: "bonus", header: "Att. bonus", ...m((r) => r.attendanceBonus), className: "hidden lg:table-cell" },
    { key: "adv", header: "Advance", ...m((r) => r.advance), className: "hidden md:table-cell" },
    { key: "stamp", header: "Stamp", ...m((r) => r.stamp), className: "hidden xl:table-cell" },
    { key: "net", header: "Net payable", ...m((r) => r.net) },
  ]

  const monthLabel = format(parseISO(`${month}-01`), "MMMM yyyy")

  return (
    <KitPage>
      <KitHeader icon={IconReportMoney} title="Salary Top Sheet" description={`Department-wise salary totals for ${monthLabel}.`} badge={<SampleBadge />} />
      <KitFilter mode="month" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        items={[
          { key: "hc", label: "Manpower", value: data.length },
          { key: "gross", label: "Gross salary", value: money(sumBy(data, (r) => r.breakup.gross), true) },
          { key: "ot", label: "OT amount", value: money(sumBy(data, (r) => r.otAmount), true), tone: "blue" },
          { key: "net", label: "Net payable", value: money(sumBy(data, (r) => r.netPayable), true), tone: "green" },
        ]}
      />
      <KitTable
        title="Top sheet"
        icon={IconReportMoney}
        rows={rows}
        columns={columns}
        getRowId={(r) => r.department}
        loading={loading}
        pageSize={50}
        exportName={`salary-top-sheet-${month}`}
        printTitle={`Salary Top Sheet — ${monthLabel}`}
        printLandscape
        toolbar={
          <div className="inline-flex rounded-lg border p-0.5 text-xs">
            {(["department", "section"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroupBy(g)}
                className={`rounded-md px-3 py-1.5 capitalize ${groupBy === g ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
              >
                {g}
              </button>
            ))}
          </div>
        }
      />
    </KitPage>
  )
}
