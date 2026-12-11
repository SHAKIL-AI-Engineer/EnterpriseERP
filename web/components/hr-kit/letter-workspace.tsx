"use client"

import * as React from "react"
import { IconPrinter, IconUsers } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import type { KitEmployee } from "@/lib/services/hr-kit"
import { CompanySelect, EmployeePicker, EmptyPreview, useLetterheadCompany } from "./kit-data"
import { FormRow, KitHeader, KitPage, SampleBadge, Section } from "./kit-ui"
import { A4Sheet, printElement, type LetterheadCompany } from "./print"

export interface LetterContext {
  employee: KitEmployee
  company: LetterheadCompany
}

/**
 * Two-pane screen used by every letter and certificate:
 * pick a company and an employee on the left, fill the letter's own
 * details, and print the A4 preview on the right.
 */
export function LetterWorkspace({
  icon,
  title,
  description,
  options,
  render,
  filter,
  initialEmployee,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  description: string
  /** Letter-specific inputs (dates, new salary…), shown under the picker. */
  options?: (employee: KitEmployee | null) => React.ReactNode
  render: (ctx: LetterContext) => React.ReactNode
  filter?: (employee: KitEmployee) => boolean
  initialEmployee?: KitEmployee | null
}) {
  const [companyId, setCompanyId] = React.useState("")
  const [employee, setEmployee] = React.useState<KitEmployee | null>(initialEmployee ?? null)
  const company = useLetterheadCompany(companyId || undefined)
  const sheetRef = React.useRef<HTMLDivElement>(null)

  const print = () => printElement(sheetRef.current, employee ? `${title} - ${employee.employeeId}` : title)

  return (
    <KitPage>
      <KitHeader
        icon={icon}
        title={title}
        description={description}
        badge={<SampleBadge />}
        actions={
          <Button size="sm" onClick={print} disabled={!employee}>
            <IconPrinter className="size-4" />
            Print
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <Section title="Employee" icon={IconUsers} bodyClassName="flex flex-col gap-3">
            <FormRow label="Company">
              <CompanySelect value={companyId} onChange={setCompanyId} />
            </FormRow>
            <EmployeePicker value={employee} onChange={setEmployee} companyId={companyId} filter={filter} />
          </Section>
          {options && (
            <Section title="Letter details" bodyClassName="flex flex-col gap-3">
              {options(employee)}
            </Section>
          )}
        </div>

        <div className="min-w-0">
          {employee ? <A4Sheet ref={sheetRef}>{render({ employee, company })}</A4Sheet> : <EmptyPreview />}
        </div>
      </div>
    </KitPage>
  )
}
