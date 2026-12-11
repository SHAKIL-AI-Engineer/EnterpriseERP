"use client"

import * as React from "react"
import { IconFileDollar, IconPrinter } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { defaultKitQuery, KitFilter, useKitData, useLetterheadCompany } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { fmtDate, KitHeader, KitPage, money, Pill, SampleBadge, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { A4Sheet, InfoTable, Letterhead, printElement, Signatures } from "@/components/hr-kit/print"
import { hrKitApi, type FinalSettlementRow, type HrKitQuery } from "@/lib/services/hr-kit"

const STATUS_TONE = { Pending: "amber", Approved: "blue", Paid: "green" } as const
const TYPE_TONE = { Resignation: "blue", Termination: "red", Left: "amber", Retirement: "violet" } as const

export default function FinalSettlementReportPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("range"))
  const { data, loading } = useKitData(() => hrKitApi.getFinalSettlements(query), JSON.stringify(query), [] as FinalSettlementRow[])
  const [open, setOpen] = React.useState<FinalSettlementRow | null>(null)
  const company = useLetterheadCompany(query.companyId)
  const sheetRef = React.useRef<HTMLDivElement>(null)

  const columns: KitColumn<FinalSettlementRow>[] = [
    ...employeeColumns<FinalSettlementRow>((r) => r.employee),
    { key: "type", header: "Type", cell: (r) => <Pill tone={TYPE_TONE[r.separationType]}>{r.separationType}</Pill>, value: (r) => r.separationType },
    { key: "lwd", header: "Last working day", cell: (r) => fmtDate(r.lastWorkingDate), value: (r) => r.lastWorkingDate, className: "hidden sm:table-cell" },
    { key: "svc", header: "Service (y)", align: "right", cell: (r) => r.serviceYears, value: (r) => r.serviceYears, className: "hidden lg:table-cell" },
    { key: "el", header: "Earn leave", align: "right", cell: (r) => money(r.earnLeaveAmount), value: (r) => r.earnLeaveAmount, className: "hidden xl:table-cell" },
    { key: "sb", header: "Service benefit", align: "right", cell: (r) => money(r.serviceBenefit), value: (r) => r.serviceBenefit, className: "hidden xl:table-cell" },
    { key: "net", header: "Net payable", align: "right", cell: (r) => money(r.netPayable), value: (r) => r.netPayable, total: (l) => money(sumBy(l, (r) => r.netPayable)) },
    { key: "status", header: "Status", cell: (r) => <Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill>, value: (r) => r.status },
    {
      key: "act",
      header: "",
      align: "right",
      cell: (r) => (
        <Button variant="outline" size="sm" onClick={() => setOpen(r)}>
          Statement
        </Button>
      ),
    },
  ]

  return (
    <KitPage>
      <KitHeader
        icon={IconFileDollar}
        title="Final Settlement Report"
        description="Dues of separated employees: unpaid wages, earn leave, service benefit and deductions."
        badge={<SampleBadge />}
      />
      <KitFilter mode="range" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        items={[
          { key: "n", label: "Settlements", value: data.length },
          { key: "p", label: "Pending approval", value: data.filter((r) => r.status === "Pending").length, tone: "amber" },
          { key: "el", label: "Earn leave payable", value: money(sumBy(data, (r) => r.earnLeaveAmount), true), tone: "blue" },
          { key: "net", label: "Total net payable", value: money(sumBy(data, (r) => r.netPayable), true), tone: "green" },
        ]}
      />
      <KitTable
        title="Settlements"
        icon={IconFileDollar}
        rows={data}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        exportName="final-settlement-report"
        printTitle="Final Settlement Report"
        printLandscape
      />

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Final settlement statement</DialogTitle>
            <DialogDescription>{open ? `${open.employee.nameEn} · ${open.employee.employeeId}` : ""}</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end">
            <Button size="sm" onClick={() => printElement(sheetRef.current, "Final settlement")}>
              <IconPrinter className="size-4" />
              Print
            </Button>
          </div>
          {open && (
            <A4Sheet ref={sheetRef}>
              <Letterhead company={company} title="FINAL SETTLEMENT STATEMENT" />
              <div className="space-y-5">
                <InfoTable
                  rows={[
                    ["Name", open.employee.nameEn],
                    ["ID / Card", `${open.employee.employeeId} / ${open.employee.cardNo}`],
                    ["Designation / Department", `${open.employee.designation} / ${open.employee.department}`],
                    ["Joining date", fmtDate(open.employee.joiningDate)],
                    ["Last working day", fmtDate(open.lastWorkingDate)],
                    ["Separation type", open.separationType],
                    ["Length of service", `${open.serviceYears} year(s)`],
                    ["Gross salary", `৳ ${money(open.employee.grossSalary)}`],
                  ]}
                />
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-neutral-100">
                      <th className="border border-neutral-300 px-2 py-1 text-left">Particulars</th>
                      <th className="border border-neutral-300 px-2 py-1 text-right">Amount (৳)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["Unpaid wages of the last month", open.unpaidSalary],
                        [`Earn leave encashment (${open.earnLeaveDays} days)`, open.earnLeaveAmount],
                        ["Service benefit / gratuity", open.serviceBenefit],
                        ["Notice pay", open.noticePay],
                        ["Overtime due", open.otAmount],
                        ["Less: deductions (notice shortfall, advances)", -open.deductions],
                      ] as const
                    ).map(([label, v]) => (
                      <tr key={label}>
                        <td className="border border-neutral-300 px-2 py-1">{label}</td>
                        <td className="border border-neutral-300 px-2 py-1 text-right">{v < 0 ? `(${money(-v)})` : money(v)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold">
                      <td className="border border-neutral-300 px-2 py-1">Net payable</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(open.netPayable)}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-xs text-neutral-600">
                  I have received the above amount in full and final settlement and have no further claim against the company.
                </p>
                <Signatures labels={["Employee", "Prepared by", "HR & Compliance", "Accounts", "Approved by"]} />
              </div>
            </A4Sheet>
          )}
        </DialogContent>
      </Dialog>
    </KitPage>
  )
}
