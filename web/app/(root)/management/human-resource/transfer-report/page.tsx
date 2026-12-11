"use client"

import * as React from "react"
import { IconArrowRight, IconArrowsExchange } from "@tabler/icons-react"
import { defaultKitQuery, KitFilter, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { fmtDate, KitHeader, KitPage, Pill, SampleBadge, StatCards } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type HrKitQuery, type TransferRecord } from "@/lib/services/hr-kit"

type View = "all" | TransferRecord["type"]

const TYPE_TONE = { Transfer: "blue", "Line Change": "violet", "Shift Change": "amber" } as const

function FromTo({ from, to }: { from: string; to: string }) {
  if (from === to) return <span className="text-muted-foreground">{from}</span>
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className="text-muted-foreground">{from}</span>
      <IconArrowRight className="size-3.5 text-muted-foreground" />
      <span className="font-medium">{to}</span>
    </span>
  )
}

export default function EmployeeTransferReportPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("range"))
  const [view, setView] = React.useState<View>("all")
  const { data, loading } = useKitData(() => hrKitApi.getTransfers(query), JSON.stringify(query), [] as TransferRecord[])
  const rows = view === "all" ? data : data.filter((r) => r.type === view)
  const count = (t: TransferRecord["type"]) => data.filter((r) => r.type === t).length

  const columns: KitColumn<TransferRecord>[] = [
    ...employeeColumns<TransferRecord>((r) => r.employee).filter((c) => c.key !== "department"),
    { key: "date", header: "Date", cell: (r) => fmtDate(r.date), value: (r) => r.date },
    { key: "type", header: "Type", cell: (r) => <Pill tone={TYPE_TONE[r.type]}>{r.type}</Pill>, value: (r) => r.type },
    { key: "dept", header: "Department", cell: (r) => <FromTo from={r.fromDepartment} to={r.toDepartment} />, value: (r) => `${r.fromDepartment} > ${r.toDepartment}` },
    { key: "sec", header: "Section", cell: (r) => <FromTo from={r.fromSection} to={r.toSection} />, value: (r) => `${r.fromSection} > ${r.toSection}`, className: "hidden md:table-cell" },
    { key: "line", header: "Line", cell: (r) => <FromTo from={r.fromLine} to={r.toLine} />, value: (r) => `${r.fromLine} > ${r.toLine}`, className: "hidden lg:table-cell" },
    { key: "by", header: "Approved by", cell: (r) => r.approvedBy, value: (r) => r.approvedBy, className: "hidden xl:table-cell" },
    { key: "rem", header: "Remarks", cell: (r) => r.remarks || "—", value: (r) => r.remarks, className: "hidden xl:table-cell" },
  ]

  return (
    <KitPage>
      <KitHeader
        icon={IconArrowsExchange}
        title="Employee Transfer Report"
        description="Department, section, line and shift changes in a period."
        badge={<SampleBadge />}
      />
      <KitFilter mode="range" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        active={view}
        onSelect={(k) => setView(k as View)}
        items={[
          { key: "all", label: "All movements", value: data.length },
          { key: "Transfer", label: "Department transfers", value: count("Transfer"), tone: "blue" },
          { key: "Line Change", label: "Line changes", value: count("Line Change"), tone: "violet" },
          { key: "Shift Change", label: "Shift changes", value: count("Shift Change"), tone: "amber" },
        ]}
      />
      <KitTable
        title="Transfers"
        icon={IconArrowsExchange}
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        exportName={`transfer-report-${query.fromDate}-${query.toDate}`}
        printTitle={`Employee Transfer Report — ${fmtDate(query.fromDate)} to ${fmtDate(query.toDate)}`}
      />
    </KitPage>
  )
}
