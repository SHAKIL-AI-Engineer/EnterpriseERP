import * as React from "react"

/**
 * Fallback only: the amounts in force come from payroll allowance scales (see useAllowanceStructure).
 * Mirrors backend PayrollService SalaryStructureCalculator.
 */
export const DEFAULT_SALARY_STRUCTURE: SalaryStructureAmounts = {
  fixedMedical: 750,
  fixedFood: 1250,
  fixedConveyance: 450,
  basicDivisor: 1.5,
}

export type SalaryStructureAmounts = {
  fixedMedical: number
  fixedFood: number
  fixedConveyance: number
  basicDivisor: number
  /** Allowance scale name, when the amounts came from one. */
  label?: string
}

export type SalaryBreakdown = {
  grossSalary: number
  basicSalary: number
  houseRent: number
  medicalAllowance: number
  foodAllowance: number
  conveyance: number
}

export function calculateSalaryFromGross(
  grossSalary: number,
  structure: SalaryStructureAmounts = DEFAULT_SALARY_STRUCTURE,
): SalaryBreakdown {
  const gross = Math.max(0, grossSalary)
  const fixedTotal =
    structure.fixedMedical + structure.fixedFood + structure.fixedConveyance
  const divisor = structure.basicDivisor <= 0 ? 1.5 : structure.basicDivisor
  const basic = Math.round(((gross - fixedTotal) / divisor) * 100) / 100
  const houseRent = Math.round((gross - basic - fixedTotal) * 100) / 100

  return {
    grossSalary: gross,
    basicSalary: basic,
    houseRent,
    medicalAllowance: structure.fixedMedical,
    foodAllowance: structure.fixedFood,
    conveyance: structure.fixedConveyance,
  }
}

/**
 * The allowance scale in force on a date for a company (numeric HR id), from the payroll API.
 * Falls back to DEFAULT_SALARY_STRUCTURE while loading or if the lookup fails.
 */
export function useAllowanceStructure(companyId?: number, date?: string): SalaryStructureAmounts {
  const [amounts, setAmounts] = React.useState<SalaryStructureAmounts>(DEFAULT_SALARY_STRUCTURE)

  React.useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [{ companyService }, { payrollService }] = await Promise.all([
          import("@/lib/services/company"),
          import("@/lib/services/payroll"),
        ])
        const companyGuid = companyId
          ? (await companyService.getAll()).find((c) => c.id === companyId)?.entityId
          : undefined
        const r = await payrollService.resolveAllowanceScale({ companyId: companyGuid, date })
        if (cancelled) return
        setAmounts({
          fixedMedical: r.medicalAllowance,
          fixedFood: r.foodAllowance,
          fixedConveyance: r.conveyanceAllowance,
          basicDivisor: r.basicDivisor,
          label: r.scaleName ?? undefined,
        })
      } catch {
        if (!cancelled) setAmounts(DEFAULT_SALARY_STRUCTURE)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [companyId, date])

  return amounts
}
