"use client"

import { DeductionsWorkspace } from "@/components/payroll/deductions-workspace"

/**
 * OT deductions are payroll deductions of type OT: hours per salary month, Pending/Approved like the
 * Payroll → Deductions page, and taken from the employee's OT pay when that month's salary is processed.
 */
export default function OTDeductionPage() {
  return (
    <DeductionsWorkspace
      lockedType="OT"
      title="OT Deduction"
      description="OT hours to take back from employees for a salary month. The amount is the hours × each employee's OT rate (never more than the OT they earned), worked out when that month's salary is processed."
    />
  )
}
