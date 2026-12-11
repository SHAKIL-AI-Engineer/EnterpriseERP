"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconGift } from "@tabler/icons-react"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { defaultKitQuery, KitFilter, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { DateField, FormRow, KitHeader, KitPage, money, Pill, SampleBadge, Section, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type BonusRow, type HrKitQuery } from "@/lib/services/hr-kit"

const TYPES = ["Attendance Bonus", "Production Bonus", "Performance Bonus", "Yearly Bonus"] as const
type Basis = "basic" | "gross" | "fixed"

export default function BonusPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("date"))
  const [type, setType] = React.useState<(typeof TYPES)[number]>("Performance Bonus")
  const [basis, setBasis] = React.useState<Basis>("basic")
  const [rate, setRate] = React.useState("25")
  const [minMonths, setMinMonths] = React.useState("6")
  const [asOf, setAsOf] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const { data, loading } = useKitData(() => hrKitApi.getBonusRows(type, query, asOf), `${JSON.stringify(query)}|${type}|${asOf}`, [] as BonusRow[])

  const calc = React.useCallback(
    (r: BonusRow) => {
      if (r.serviceMonths < (Number(minMonths) || 0)) return 0
      const v = Number(rate) || 0
      if (basis === "fixed") return Math.round(v)
      return Math.round(((basis === "basic" ? r.basic : r.gross) * v) / 100)
    },
    [basis, rate, minMonths],
  )
  const stamp = (r: BonusRow) => (calc(r) > 0 ? 10 : 0)
  const net = (r: BonusRow) => calc(r) - stamp(r)
  const eligible = data.filter((r) => calc(r) > 0)

  const columns: KitColumn<BonusRow>[] = [
    ...employeeColumns<BonusRow>((r) => r.employee),
    { key: "svc", header: "Service (m)", align: "right", cell: (r) => r.serviceMonths, value: (r) => r.serviceMonths },
    { key: "basic", header: "Basic", align: "right", cell: (r) => money(r.basic), value: (r) => r.basic, className: "hidden md:table-cell" },
    { key: "gross", header: "Gross", align: "right", cell: (r) => money(r.gross), value: (r) => r.gross, className: "hidden lg:table-cell" },
    {
      key: "elig",
      header: "Eligible",
      cell: (r) => (calc(r) > 0 ? <Pill tone="green">Yes</Pill> : <Pill>No</Pill>),
      value: (r) => (calc(r) > 0 ? "Yes" : "No"),
    },
    { key: "amt", header: "Bonus", align: "right", cell: (r) => money(calc(r)), value: calc, total: (l) => money(sumBy(l, calc)) },
    { key: "stamp", header: "Stamp", align: "right", cell: (r) => stamp(r), value: stamp, total: (l) => sumBy(l, stamp), className: "hidden sm:table-cell" },
    { key: "net", header: "Net", align: "right", cell: (r) => money(net(r)), value: net, total: (l) => money(sumBy(l, net)) },
  ]

  return (
    <KitPage>
      <KitHeader icon={IconGift} title="Bonus" description="Calculate attendance, production, performance or yearly bonus." badge={<SampleBadge />} />
      <KitFilter mode="date" value={query} onChange={setQuery} isLoading={loading} />
      <Section title="Bonus rule">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <FormRow label="Bonus type">
            <NativeSelect value={type} onChange={(e) => setType(e.target.value as (typeof TYPES)[number])} className="h-9 w-full">
              {TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </NativeSelect>
          </FormRow>
          <FormRow label="Calculated on">
            <NativeSelect value={basis} onChange={(e) => setBasis(e.target.value as Basis)} className="h-9 w-full">
              <option value="basic">% of basic</option>
              <option value="gross">% of gross</option>
              <option value="fixed">Fixed amount</option>
            </NativeSelect>
          </FormRow>
          <FormRow label={basis === "fixed" ? "Amount (৳)" : "Percent"}>
            <Input type="number" min={0} value={rate} onChange={(e) => setRate(e.target.value)} className="h-9" />
          </FormRow>
          <FormRow label="Minimum service (months)">
            <Input type="number" min={0} value={minMonths} onChange={(e) => setMinMonths(e.target.value)} className="h-9" />
          </FormRow>
          <FormRow label="Service counted until">
            <DateField value={asOf} onChange={setAsOf} />
          </FormRow>
        </div>
      </Section>
      <StatCards
        loading={loading}
        items={[
          { key: "all", label: "Employees", value: data.length },
          { key: "elig", label: "Eligible", value: eligible.length, tone: "green" },
          { key: "amt", label: "Total bonus", value: money(sumBy(data, calc), true), tone: "blue" },
          { key: "net", label: "Net payable", value: money(sumBy(data, net), true), tone: "green" },
        ]}
      />
      <KitTable
        title={type}
        icon={IconGift}
        rows={data}
        columns={columns}
        getRowId={(r) => r.employee.entityId}
        loading={loading}
        exportName={`${type.toLowerCase().replace(/\s+/g, "-")}-${asOf}`}
        printTitle={`${type} Sheet`}
      />
    </KitPage>
  )
}
