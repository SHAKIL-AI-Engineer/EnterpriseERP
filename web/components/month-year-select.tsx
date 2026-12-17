"use client"

import { NativeSelect } from "@/components/ui/native-select"
import { REPORT_MONTHS, REPORT_YEARS, clampReportYear } from "@/lib/report-periods"
import { cn } from "@/lib/utils"

/** Month and year dropdowns (years 2010–2030) bound to a "yyyy-MM" value. */
export function MonthYearSelect({
  value,
  onChange,
  className,
  selectClassName,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  className?: string
  selectClassName?: string
  disabled?: boolean
}) {
  const now = new Date()
  const [y, m] = (value || "").split("-").map(Number)
  const year = Number.isFinite(y) && y > 0 ? y : clampReportYear(now.getFullYear())
  const month = Number.isFinite(m) && m >= 1 && m <= 12 ? m : now.getMonth() + 1
  const emit = (nextYear: number, nextMonth: number) => onChange(`${nextYear}-${String(nextMonth).padStart(2, "0")}`)

  return (
    <div className={cn("grid grid-cols-[1fr_auto] gap-2", className)}>
      <NativeSelect
        aria-label="Month"
        value={month}
        disabled={disabled}
        onChange={(e) => emit(year, Number(e.target.value))}
        className={selectClassName}
      >
        {REPORT_MONTHS.map((mo) => (
          <option key={mo.value} value={mo.value}>{mo.label}</option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label="Year"
        value={year}
        disabled={disabled}
        onChange={(e) => emit(Number(e.target.value), month)}
        className={cn("min-w-[92px]", selectClassName)}
      >
        {REPORT_YEARS.map((yr) => (
          <option key={yr} value={yr}>{yr}</option>
        ))}
      </NativeSelect>
    </div>
  )
}
