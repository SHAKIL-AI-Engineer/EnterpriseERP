"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconBabyCarriage, IconCash, IconPlus, IconPrinter } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { defaultKitQuery, EmployeePicker, KitFilter, useKitData, useLetterheadCompany } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { DateField, fmtDate, FormRow, KitHeader, KitPage, money, Pill, SampleBadge, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { A4Sheet, InfoTable, Letterhead, printElement, Signatures } from "@/components/hr-kit/print"
import { hrKitApi, type HrKitQuery, type KitEmployee, type MaternityBillRow } from "@/lib/services/hr-kit"

type Status = MaternityBillRow["status"]
const TONE: Record<Status, "amber" | "blue" | "green"> = { Pending: "amber", "First Paid": "blue", "Fully Paid": "green" }

function NewBillDialog({
  companyId,
  open,
  onOpenChange,
  onCreated,
}: {
  companyId?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (row: MaternityBillRow) => void
}) {
  const [employee, setEmployee] = React.useState<KitEmployee | null>(null)
  const [applicationDate, setApplicationDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [expectedDelivery, setExpectedDelivery] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const save = async () => {
    if (!employee) return toast.error("Select an employee")
    if (!expectedDelivery) return toast.error("Pick the expected delivery date")
    if (expectedDelivery <= applicationDate) return toast.error("Expected delivery must be after the application date")
    setSaving(true)
    try {
      const row = await hrKitApi.createMaternityBill({ employee, applicationDate, expectedDelivery, companyId })
      onCreated(row)
      toast.success(`Maternity bill created for ${employee.nameEn} · ৳${money(row.firstInstallment + row.secondInstallment)}`)
      setEmployee(null)
      setExpectedDelivery("")
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New maternity bill</DialogTitle>
          <DialogDescription>
            Average daily wage of the last 3 months × 112 days, in two installments. Requires 6 months of service.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <FormRow label="Employee">
            <EmployeePicker value={employee} onChange={setEmployee} companyId={companyId} filter={(e) => e.gender === "Female"} />
          </FormRow>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Application date">
              <DateField value={applicationDate} onChange={setApplicationDate} />
            </FormRow>
            <FormRow label="Expected delivery">
              <DateField value={expectedDelivery} onChange={setExpectedDelivery} />
            </FormRow>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Create bill"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default function MaternityBillPage() {
  const [creating, setCreating] = React.useState(false)
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("date"))
  const [view, setView] = React.useState<"all" | Status>("all")
  const { data, loading, setData } = useKitData(() => hrKitApi.getMaternityBills(query), JSON.stringify(query), [] as MaternityBillRow[])
  const [bill, setBill] = React.useState<MaternityBillRow | null>(null)
  const company = useLetterheadCompany(query.companyId)
  const sheetRef = React.useRef<HTMLDivElement>(null)

  const rows = view === "all" ? data : data.filter((r) => r.status === view)
  const total = (r: MaternityBillRow) => r.firstInstallment + r.secondInstallment
  const paid = (r: MaternityBillRow) => (r.status === "Fully Paid" ? total(r) : r.status === "First Paid" ? r.firstInstallment : 0)

  const payNext = async (row: MaternityBillRow) => {
    let next: Status
    try {
      next = (await hrKitApi.payMaternityInstallment(row, query.companyId)).status
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
      return
    }
    setData((list) => list.map((r) => (r.id === row.id ? { ...r, status: next } : r)))
    setBill((b) => (b?.id === row.id ? { ...b, status: next } : b))
    toast.success(`${row.employee.nameEn}: ${next === "First Paid" ? "1st" : "2nd"} installment marked paid`)
  }

  const columns: KitColumn<MaternityBillRow>[] = [
    ...employeeColumns<MaternityBillRow>((r) => r.employee),
    { key: "edd", header: "Expected delivery", cell: (r) => fmtDate(r.expectedDelivery), value: (r) => r.expectedDelivery, className: "hidden md:table-cell" },
    { key: "leave", header: "Leave period", cell: (r) => `${fmtDate(r.leaveFrom, "dd MMM")} – ${fmtDate(r.leaveTo)}`, value: (r) => `${r.leaveFrom} to ${r.leaveTo}`, className: "hidden lg:table-cell" },
    { key: "daily", header: "Daily wage", align: "right", cell: (r) => money(r.avgDailyWage), value: (r) => r.avgDailyWage, className: "hidden sm:table-cell" },
    { key: "total", header: "Total benefit", align: "right", cell: (r) => money(total(r)), value: total, total: (l) => money(sumBy(l, total)) },
    { key: "paid", header: "Paid", align: "right", cell: (r) => money(paid(r)), value: paid, total: (l) => money(sumBy(l, paid)) },
    { key: "status", header: "Status", cell: (r) => <Pill tone={TONE[r.status]}>{r.status}</Pill>, value: (r) => r.status },
    {
      key: "act",
      header: "",
      align: "right",
      cell: (r) => (
        <Button variant="outline" size="sm" onClick={() => setBill(r)}>
          Bill
        </Button>
      ),
    },
  ]

  return (
    <KitPage>
      <KitHeader
        icon={IconBabyCarriage}
        title="Maternity Bill"
        description="Maternity benefit for 112 days (16 weeks), paid in two installments (Labour Act §46–48)."
        badge={<SampleBadge />}
        actions={
          <Button onClick={() => setCreating(true)}>
            <IconPlus className="size-4" />
            New bill
          </Button>
        }
      />
      <NewBillDialog
        companyId={query.companyId}
        open={creating}
        onOpenChange={setCreating}
        onCreated={(row) => setData((list) => [row, ...list])}
      />
      <KitFilter mode="date" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        active={view}
        onSelect={(k) => setView(k as typeof view)}
        items={[
          { key: "all", label: "Beneficiaries", value: data.length, hint: money(sumBy(data, total), true) },
          { key: "Pending", label: "Pending", value: data.filter((r) => r.status === "Pending").length, tone: "amber" },
          { key: "First Paid", label: "1st installment paid", value: data.filter((r) => r.status === "First Paid").length, tone: "blue" },
          { key: "Fully Paid", label: "Fully paid", value: data.filter((r) => r.status === "Fully Paid").length, tone: "green" },
        ]}
      />
      <KitTable
        title="Maternity benefit"
        icon={IconBabyCarriage}
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        exportName="maternity-bill"
        printTitle="Maternity Bill"
      />

      <Dialog open={!!bill} onOpenChange={(o) => !o && setBill(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Maternity benefit bill</DialogTitle>
            <DialogDescription>{bill ? `${bill.employee.nameEn} · ${bill.employee.employeeId}` : ""}</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => printElement(sheetRef.current, "Maternity bill")}>
              <IconPrinter className="size-4" />
              Print
            </Button>
            {bill && bill.status !== "Fully Paid" && (
              <Button size="sm" onClick={() => payNext(bill)}>
                <IconCash className="size-4" />
                Pay {bill.status === "Pending" ? "1st" : "2nd"} installment
              </Button>
            )}
          </div>
          {bill && (
            <A4Sheet ref={sheetRef}>
              <Letterhead company={company} title="MATERNITY BENEFIT BILL" subtitle="Bangladesh Labour Act 2006, Sections 45–50" />
              <div className="space-y-5">
                <InfoTable
                  rows={[
                    ["Name", bill.employee.nameEn],
                    ["ID / Card", `${bill.employee.employeeId} / ${bill.employee.cardNo}`],
                    ["Designation / Section", `${bill.employee.designation} / ${bill.employee.section}`],
                    ["Joining date", fmtDate(bill.employee.joiningDate)],
                    ["Application date", fmtDate(bill.applicationDate)],
                    ["Expected delivery date", fmtDate(bill.expectedDelivery)],
                    ["Leave period (112 days)", `${fmtDate(bill.leaveFrom)} to ${fmtDate(bill.leaveTo)}`],
                  ]}
                />
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-neutral-100">
                      <th className="border border-neutral-300 px-2 py-1 text-left">Particulars</th>
                      <th className="border border-neutral-300 px-2 py-1 text-right">Days</th>
                      <th className="border border-neutral-300 px-2 py-1 text-right">Rate (৳)</th>
                      <th className="border border-neutral-300 px-2 py-1 text-right">Amount (৳)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-neutral-300 px-2 py-1">1st installment (before delivery)</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">56</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(bill.avgDailyWage)}</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(bill.firstInstallment)}</td>
                    </tr>
                    <tr>
                      <td className="border border-neutral-300 px-2 py-1">2nd installment (after delivery)</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">56</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(bill.avgDailyWage)}</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(bill.secondInstallment)}</td>
                    </tr>
                    <tr className="font-semibold">
                      <td className="border border-neutral-300 px-2 py-1" colSpan={3}>
                        Total maternity benefit
                      </td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(total(bill))}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-xs text-neutral-600">
                  Daily rate = total wages of the last three months ÷ days actually worked in that period. Status: {bill.status}.
                </p>
                <Signatures labels={["Prepared by", "HR & Compliance", "Accounts", "Received by"]} />
              </div>
            </A4Sheet>
          )}
        </DialogContent>
      </Dialog>
    </KitPage>
  )
}
