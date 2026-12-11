"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { IconCalculator, IconPlayerPlay, IconRefresh } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { defaultKitQuery, KitFilter, monthOf, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { FormRow, KitHeader, KitPage, money, Pill, SampleBadge, Section, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type HrKitQuery, type SalaryRow } from "@/lib/services/hr-kit"

type Method = "basic-minute" | "gross-minute" | "fixed-minute" | "half-day"

const METHODS: { value: Method; label: string; hint: string }[] = [
  { value: "basic-minute", label: "Per minute of basic", hint: "basic ÷ 30 ÷ 480 × minutes" },
  { value: "gross-minute", label: "Per minute of gross", hint: "gross ÷ 30 ÷ 480 × minutes" },
  { value: "fixed-minute", label: "Fixed rate per minute", hint: "rate × minutes" },
  { value: "half-day", label: "Half-day basic per 4h", hint: "½ day basic for every 240 minutes" },
]

export default function SalaryProcessEarlyDeductionPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("month"))
  const month = monthOf(query)
  const [method, setMethod] = React.useState<Method>("basic-minute")
  const [grace, setGrace] = React.useState("15")
  const [fixedRate, setFixedRate] = React.useState("1")
  const [processed, setProcessed] = React.useState<string | null>(null)
  const [running, setRunning] = React.useState(false)
  const { data, loading, reload } = useKitData(() => hrKitApi.getSalaryRows(month, query), JSON.stringify(query), [] as SalaryRow[])

  const deduction = React.useCallback(
    (r: SalaryRow) => {
      const minutes = Math.max(0, r.earlyMinutes - (Number(grace) || 0))
      if (!minutes) return 0
      switch (method) {
        case "basic-minute":
          return Math.round((r.breakup.basic / 30 / 480) * minutes)
        case "gross-minute":
          return Math.round((r.breakup.gross / 30 / 480) * minutes)
        case "fixed-minute":
          return Math.round((Number(fixedRate) || 0) * minutes)
        case "half-day":
          return Math.floor(minutes / 240) * Math.round(r.breakup.basic / 30 / 2)
      }
    },
    [method, grace, fixedRate],
  )
  const net = (r: SalaryRow) => (r.netBeforeEarly ?? r.netPayable) - deduction(r)
  const affected = data.filter((r) => deduction(r) > 0)
  const isProcessed = processed === `${month}|${method}|${grace}|${fixedRate}`

  const process = async () => {
    setRunning(true)
    try {
      const result = await hrKitApi.applyEarlyDeduction({
        companyId: query.companyId,
        month,
        method,
        graceMinutes: Number(grace) || 0,
        ratePerMinute: Number(fixedRate) || 0,
      })
      setProcessed(`${month}|${method}|${grace}|${fixedRate}`)
      toast.success(
        `Early deduction saved for ${result.created + result.updated} employees · ৳${money(result.totalAmount)}. Re-process salary for ${month} to include it.`,
      )
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
    } finally {
      setRunning(false)
    }
  }

  const columns: KitColumn<SalaryRow>[] = [
    ...employeeColumns<SalaryRow>((r) => r.employee),
    { key: "gross", header: "Gross", align: "right", cell: (r) => money(r.breakup.gross), value: (r) => r.breakup.gross, className: "hidden md:table-cell" },
    { key: "pd", header: "Present", align: "right", cell: (r) => r.presentDays, value: (r) => r.presentDays, className: "hidden lg:table-cell" },
    { key: "ot", header: "OT", align: "right", cell: (r) => money(r.otAmount), value: (r) => r.otAmount, className: "hidden lg:table-cell" },
    {
      key: "min",
      header: "Early min",
      align: "right",
      cell: (r) => (r.earlyMinutes ? <Pill tone={deduction(r) ? "red" : "muted"}>{r.earlyMinutes}</Pill> : "—"),
      value: (r) => r.earlyMinutes,
      total: (l) => sumBy(l, (r) => r.earlyMinutes),
    },
    { key: "ded", header: "Early ded.", align: "right", cell: (r) => (deduction(r) ? money(deduction(r)) : "—"), value: deduction, total: (l) => money(sumBy(l, deduction)) },
    { key: "before", header: "Net before", align: "right", cell: (r) => money(r.netPayable), value: (r) => r.netPayable, className: "hidden sm:table-cell" },
    { key: "net", header: "Net payable", align: "right", cell: (r) => <span className="font-medium">{money(net(r))}</span>, value: net, total: (l) => money(sumBy(l, net)) },
  ]

  const monthLabel = format(parseISO(`${month}-01`), "MMMM yyyy")

  return (
    <KitPage>
      <KitHeader
        icon={IconCalculator}
        title="Salary Process with Early Deduction"
        description={`Save ${monthLabel} early-departure deductions; the next salary process includes them.`}
        badge={isProcessed ? <Pill tone="green">Saved</Pill> : <SampleBadge />}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={reload} disabled={loading}>
              <IconRefresh className={loading ? "size-4 animate-spin" : "size-4"} />
              Refresh
            </Button>
            <Button size="sm" onClick={process} disabled={running || loading || !data.length}>
              <IconPlayerPlay className="size-4" />
              {running ? "Saving…" : "Save early deduction"}
            </Button>
          </>
        }
      />
      <KitFilter mode="month" value={query} onChange={setQuery} isLoading={loading} />
      <Section title="Early deduction rule">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormRow label="Method" hint={METHODS.find((m) => m.value === method)?.hint}>
            <NativeSelect value={method} onChange={(e) => setMethod(e.target.value as Method)} className="h-9 w-full">
              {METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </NativeSelect>
          </FormRow>
          <FormRow label="Grace minutes (per month)">
            <Input type="number" min={0} value={grace} onChange={(e) => setGrace(e.target.value)} className="h-9" />
          </FormRow>
          {method === "fixed-minute" && (
            <FormRow label="Rate per minute (৳)">
              <Input type="number" min={0} step="0.5" value={fixedRate} onChange={(e) => setFixedRate(e.target.value)} className="h-9" />
            </FormRow>
          )}
        </div>
      </Section>
      <StatCards
        loading={loading}
        items={[
          { key: "emp", label: "Employees", value: data.length },
          { key: "aff", label: "With early deduction", value: affected.length, tone: "amber" },
          { key: "ded", label: "Total early deduction", value: money(sumBy(data, deduction), true), tone: "red" },
          { key: "net", label: "Net payable", value: money(sumBy(data, net), true), tone: "green" },
        ]}
      />
      <KitTable
        title="Salary preview"
        icon={IconCalculator}
        rows={data}
        columns={columns}
        getRowId={(r) => r.employee.entityId}
        loading={loading}
        exportName={`salary-early-deduction-${month}`}
        printTitle={`Salary with Early Deduction — ${monthLabel}`}
        printLandscape
      />
    </KitPage>
  )
}
