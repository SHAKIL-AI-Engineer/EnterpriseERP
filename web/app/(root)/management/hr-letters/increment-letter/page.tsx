"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconArrowUpRight } from "@tabler/icons-react"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { DateField, fmtDate, FormRow, money } from "@/components/hr-kit/kit-ui"
import { LetterWorkspace } from "@/components/hr-kit/letter-workspace"
import { Letterhead, Signatures } from "@/components/hr-kit/print"
import { salaryBreakup } from "@/lib/services/hr-kit"

export default function SalaryIncrementLetterPage() {
  const [refNo, setRefNo] = React.useState("HR/INC/2026/")
  const [issueDate, setIssueDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [effectiveDate, setEffectiveDate] = React.useState(() => format(new Date(), "yyyy-MM-01"))
  const [mode, setMode] = React.useState<"percent" | "amount">("percent")
  const [value, setValue] = React.useState("5")

  return (
    <LetterWorkspace
      icon={IconArrowUpRight}
      title="Salary Increment Letter"
      description="Yearly increment letter (minimum 5% of basic under the Labour Act)."
      options={() => (
        <>
          <FormRow label="Reference no.">
            <Input value={refNo} onChange={(e) => setRefNo(e.target.value)} className="h-9" />
          </FormRow>
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Issue date">
              <DateField value={issueDate} onChange={setIssueDate} />
            </FormRow>
            <FormRow label="Effective from">
              <DateField value={effectiveDate} onChange={setEffectiveDate} />
            </FormRow>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Increment by">
              <NativeSelect value={mode} onChange={(e) => setMode(e.target.value as "percent" | "amount")} className="h-9 w-full">
                <option value="percent">% of basic</option>
                <option value="amount">Fixed amount</option>
              </NativeSelect>
            </FormRow>
            <FormRow label={mode === "percent" ? "Percent" : "Amount (৳)"}>
              <Input type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} className="h-9" />
            </FormRow>
          </div>
        </>
      )}
      render={({ employee: e, company }) => {
        const before = salaryBreakup(e.grossSalary)
        // Increment is applied to basic; house rent follows at 50% of basic.
        const basicRaise = mode === "percent" ? Math.round((before.basic * (Number(value) || 0)) / 100) : Math.round((Number(value) || 0) / 1.5)
        const grossRaise = Math.round(basicRaise * 1.5)
        const after = salaryBreakup(e.grossSalary + grossRaise)
        return (
          <>
            <Letterhead company={company} title="SALARY INCREMENT LETTER" />
            <div className="space-y-4">
              <div className="flex justify-between">
                <span>Ref: {refNo}{e.cardNo}</span>
                <span>Date: {fmtDate(issueDate)}</span>
              </div>
              <p>
                {e.nameEn}
                <br />
                ID: {e.employeeId} · {e.designation} · {e.department}
              </p>
              <p className="font-semibold">Subject: Annual salary increment</p>
              <p>
                We are pleased to inform you that, on completion of another year of service, the management has approved an
                increment of <strong>৳ {money(grossRaise)}</strong> to your gross salary
                {mode === "percent" ? ` (${value}% of basic)` : ""}, effective from <strong>{fmtDate(effectiveDate)}</strong>.
              </p>
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="border border-neutral-300 px-2 py-1 text-left">Component</th>
                    <th className="border border-neutral-300 px-2 py-1 text-right">Present (৳)</th>
                    <th className="border border-neutral-300 px-2 py-1 text-right">Increment (৳)</th>
                    <th className="border border-neutral-300 px-2 py-1 text-right">New (৳)</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ["Basic", "basic"],
                      ["House rent", "houseRent"],
                      ["Medical", "medical"],
                      ["Transport", "transport"],
                      ["Food", "food"],
                      ["Gross", "gross"],
                    ] as const
                  ).map(([label, k]) => (
                    <tr key={k} className={k === "gross" ? "font-semibold" : undefined}>
                      <td className="border border-neutral-300 px-2 py-1">{label}</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(before[k])}</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(after[k] - before[k])}</td>
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(after[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>All other terms of your employment remain unchanged. We appreciate your contribution and wish you continued success.</p>
              <Signatures labels={["Received by employee", "HR & Compliance", "Authorized signatory"]} />
            </div>
          </>
        )
      }}
    />
  )
}
