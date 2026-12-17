/** Year and month choices for report and payroll filters (salary sheet, payslip, bank sheet, bonus, advance...). */

export const REPORT_YEAR_FROM = 2010
export const REPORT_YEAR_TO = 2030

/** 2010 … 2030. */
export const REPORT_YEARS: number[] = Array.from(
  { length: REPORT_YEAR_TO - REPORT_YEAR_FROM + 1 },
  (_, i) => REPORT_YEAR_FROM + i,
)

export const REPORT_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
].map((label, i) => ({ label, value: i + 1 }))

/** Keeps a year inside the list (e.g. a default of the current year). */
export function clampReportYear(year: number): number {
  return Math.min(REPORT_YEAR_TO, Math.max(REPORT_YEAR_FROM, year))
}
