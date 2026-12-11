"use client"

import * as React from "react"
import { format } from "date-fns"
import { IconTrendingUp } from "@tabler/icons-react"
import { Input } from "@/components/ui/input"
import { DateField, fmtDate, FormRow, money } from "@/components/hr-kit/kit-ui"
import { LetterWorkspace } from "@/components/hr-kit/letter-workspace"
import { InfoTable, Letterhead, Signatures } from "@/components/hr-kit/print"
import { salaryBreakup } from "@/lib/services/hr-kit"

export default function PromotionLetterPage() {
  const [refNo, setRefNo] = React.useState("HR/PRM/2026/")
  const [issueDate, setIssueDate] = React.useState(() => format(new Date(), "yyyy-MM-dd"))
  const [effectiveDate, setEffectiveDate] = React.useState(() => format(new Date(), "yyyy-MM-01"))
  const [newDesignation, setNewDesignation] = React.useState("Senior Sewing Operator")
  const [newGrade, setNewGrade] = React.useState("Grade-3")
  const [raise, setRaise] = React.useState("1200")

  return (
    <LetterWorkspace
      icon={IconTrendingUp}
      title="Promotion Letter"
      description="Promotion to a new designation and grade with the revised salary."
      options={(employee) => (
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
          <FormRow label="New designation">
            <Input value={newDesignation} onChange={(e) => setNewDesignation(e.target.value)} className="h-9" />
          </FormRow>
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="New grade">
              <Input value={newGrade} onChange={(e) => setNewGrade(e.target.value)} className="h-9" />
            </FormRow>
            <FormRow label="Gross increase (৳)">
              <Input type="number" min={0} value={raise} onChange={(e) => setRaise(e.target.value)} className="h-9" />
            </FormRow>
          </div>
          {employee && (
            <p className="text-xs text-muted-foreground">
              Current: {employee.designation}, {employee.grade}, gross ৳{money(employee.grossSalary)}
            </p>
          )}
        </>
      )}
      render={({ employee: e, company }) => {
        const before = salaryBreakup(e.grossSalary)
        const after = salaryBreakup(e.grossSalary + (Number(raise) || 0))
        return (
          <>
            <Letterhead company={company} title="PROMOTION LETTER" />
            <div className="space-y-4">
              <div className="flex justify-between">
                <span>Ref: {refNo}{e.cardNo}</span>
                <span>Date: {fmtDate(issueDate)}</span>
              </div>
              <p>
                {e.nameEn}
                <br />
                ID: {e.employeeId} · Card: {e.cardNo}
                <br />
                {e.designation}, {e.department} ({e.section})
              </p>
              <p className="font-semibold">Subject: Promotion to {newDesignation}</p>
              <p>Dear {e.nameEn.replace(/^(Md\.|Mst\.)\s*/, "")},</p>
              <p>
                In recognition of your performance, skill and dedication, the management is pleased to promote you from{" "}
                <strong>{e.designation} ({e.grade})</strong> to <strong>{newDesignation} ({newGrade})</strong> with effect from{" "}
                <strong>{fmtDate(effectiveDate)}</strong>. Your revised monthly salary is as follows:
              </p>
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="border border-neutral-300 px-2 py-1 text-left">Component</th>
                    <th className="border border-neutral-300 px-2 py-1 text-right">Present (৳)</th>
                    <th className="border border-neutral-300 px-2 py-1 text-right">Revised (৳)</th>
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
                      <td className="border border-neutral-300 px-2 py-1 text-right">{money(after[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>
                All other terms and conditions of your service remain unchanged. We congratulate you and expect you to carry out
                your new responsibilities with the same sincerity.
              </p>
              <InfoTable className="mt-2 w-2/3" rows={[["Copy to", "Personnel file, Accounts, Department head"]]} />
              <Signatures labels={["Received by employee", "HR & Compliance", "Authorized signatory"]} />
            </div>
          </>
        )
      }}
    />
  )
}
