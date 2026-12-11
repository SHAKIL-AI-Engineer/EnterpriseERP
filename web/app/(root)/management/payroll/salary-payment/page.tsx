"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { IconCash, IconDeviceFloppy } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { CompanySelect, EmployeePicker, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { DateField, fmtDate, FormRow, KitHeader, KitPage, money, Pill, SampleBadge, Section, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type KitEmployee, type SalaryPayment } from "@/lib/services/hr-kit"

type Method = SalaryPayment["method"]
const METHOD_TONE: Record<Method, "green" | "blue" | "violet"> = { Cash: "green", Bank: "blue", "Mobile Banking": "violet" }

function lastMonths(n: number) {
  const now = new Date()
  return Array.from({ length: n }, (_, i) => format(new Date(now.getFullYear(), now.getMonth() - i - 1, 1), "yyyy-MM"))
}

export default function SalaryPaymentPage() {
  const [months] = React.useState(() => lastMonths(12))
  const [month, setMonth] = React.useState(months[0])
  const [companyId, setCompanyId] = React.useState("")
  const [employee, setEmployee] = React.useState<KitEmployee | null>(null)
  const [amount, setAmount] = React.useState("")
  const [method, setMethod] = React.useState<Method>("Cash")
  const [reference, setReference] = React.useState("")
  const [paidOn, setPaidOn] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [saving, setSaving] = React.useState(false)
  const { data, loading, setData } = useKitData(() => hrKitApi.getSalaryPayments(month, companyId || undefined), `${month}|${companyId}`, [] as SalaryPayment[])

  const pickEmployee = (e: KitEmployee) => {
    setEmployee(e)
    setAmount(String(e.grossSalary - 10))
  }

  const alreadyPaid = employee ? data.find((p) => p.employee.entityId === employee.entityId) : undefined

  const save = async () => {
    if (!employee) return toast.error("Select an employee")
    const value = Number(amount)
    if (!value || value <= 0) return toast.error("Enter a valid amount")
    if (method !== "Cash" && !reference.trim()) return toast.error("Enter the transaction / cheque reference")
    setSaving(true)
    try {
      const saved = await hrKitApi.recordSalaryPayment({
        employee,
        month,
        amount: value,
        method,
        reference: reference.trim(),
        paidOn,
        companyId: companyId || undefined,
      })
      setData((list) => [saved, ...list])
      setReference("")
      toast.success(`Payment of ৳${money(value)} recorded for ${employee.nameEn}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
    } finally {
      setSaving(false)
    }
  }

  const columns: KitColumn<SalaryPayment>[] = [
    ...employeeColumns<SalaryPayment>((r) => r.employee),
    { key: "paid", header: "Paid on", cell: (r) => fmtDate(r.paidOn), value: (r) => r.paidOn },
    { key: "method", header: "Method", cell: (r) => <Pill tone={METHOD_TONE[r.method]}>{r.method}</Pill>, value: (r) => r.method },
    { key: "ref", header: "Reference", cell: (r) => r.reference || "—", value: (r) => r.reference, className: "hidden lg:table-cell" },
    { key: "amt", header: "Amount (৳)", align: "right", cell: (r) => money(r.amount), value: (r) => r.amount, total: (l) => money(sumBy(l, (r) => r.amount)) },
  ]

  const by = (m: Method) => sumBy(data.filter((p) => p.method === m), (p) => p.amount)

  return (
    <KitPage>
      <KitHeader
        icon={IconCash}
        title="Salary Payment"
        description="Record salary disbursement by cash, bank or mobile banking."
        badge={<SampleBadge />}
        actions={
          <NativeSelect value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 w-44">
            {months.map((m) => (
              <option key={m} value={m}>
                {format(parseISO(`${m}-01`), "MMMM yyyy")}
              </option>
            ))}
          </NativeSelect>
        }
      />
      <StatCards
        loading={loading}
        items={[
          { key: "t", label: "Total paid", value: money(sumBy(data, (p) => p.amount), true), hint: `${data.length} payments` },
          { key: "c", label: "Cash", value: money(by("Cash"), true), tone: "green" },
          { key: "b", label: "Bank", value: money(by("Bank"), true), tone: "blue" },
          { key: "m", label: "Mobile banking", value: money(by("Mobile Banking"), true), tone: "violet" },
        ]}
      />
      <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Section title="Record payment" bodyClassName="flex flex-col gap-3">
          <FormRow label="Company">
            <CompanySelect value={companyId} onChange={setCompanyId} />
          </FormRow>
          <FormRow label="Employee">
            <EmployeePicker value={employee} onChange={pickEmployee} companyId={companyId} />
          </FormRow>
          {alreadyPaid && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              Already paid ৳{money(alreadyPaid.amount)} on {fmtDate(alreadyPaid.paidOn)} for this month.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Amount (৳)">
              <Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} className="h-9" />
            </FormRow>
            <FormRow label="Paid on">
              <DateField value={paidOn} onChange={setPaidOn} />
            </FormRow>
          </div>
          <FormRow label="Method">
            <NativeSelect value={method} onChange={(e) => setMethod(e.target.value as Method)} className="h-9 w-full">
              <option>Cash</option>
              <option>Bank</option>
              <option>Mobile Banking</option>
            </NativeSelect>
          </FormRow>
          {method !== "Cash" && (
            <FormRow label={method === "Bank" ? "Cheque / transfer ref." : "Transaction ID"}>
              <Input value={reference} onChange={(e) => setReference(e.target.value)} className="h-9" />
            </FormRow>
          )}
          <Button onClick={save} disabled={saving || !employee}>
            <IconDeviceFloppy className="size-4" />
            {saving ? "Saving…" : "Save payment"}
          </Button>
        </Section>
        <KitTable
          title={`Payments · ${format(parseISO(`${month}-01`), "MMM yyyy")}`}
          icon={IconCash}
          rows={data}
          columns={columns}
          getRowId={(r) => r.id}
          loading={loading}
          exportName={`salary-payments-${month}`}
          printTitle={`Salary Payments — ${format(parseISO(`${month}-01`), "MMMM yyyy")}`}
        />
      </div>
    </KitPage>
  )
}
