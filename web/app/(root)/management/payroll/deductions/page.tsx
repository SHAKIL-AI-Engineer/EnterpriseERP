"use client"

import { DeductionsWorkspace } from "@/components/payroll/deductions-workspace"

export default function DeductionsPage() {
  return (
    <DeductionsWorkspace
      title="Payroll Deductions"
      description="OT hours, absent days, loan, tax, PF and other deductions for a salary month. They are taken when that month's salary is processed."
    />
  )
}
