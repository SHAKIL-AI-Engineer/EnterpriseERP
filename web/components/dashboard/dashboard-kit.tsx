"use client"

import * as React from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { IconChartBar, IconTable } from "@tabler/icons-react"

import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { cn } from "@/lib/utils"
import type { AttendanceDay, PayrollMonth } from "@/lib/services/dashboard"

/* ------------------------------------------------------------------ */
/* Palette: categorical slots 1-4 in fixed order, light and dark steps */
/* ------------------------------------------------------------------ */

export const SERIES = [
  { light: "#257de0", dark: "#338ced" }, // 1 blue
  { light: "#f47230", dark: "#e76624" }, // 2 orange
  { light: "#00b894", dark: "#00a888" }, // 3 aqua
  { light: "#f2a600", dark: "#d28e05" }, // 4 yellow
] as const

export const attendanceConfig = {
  present: { label: "Present", theme: SERIES[0] },
  absent: { label: "Absent", theme: SERIES[1] },
  leave: { label: "On leave", theme: SERIES[2] },
  late: { label: "Late", theme: SERIES[3] },
} satisfies ChartConfig

export const salaryConfig = {
  net: { label: "Net salary", theme: SERIES[0] },
  deduction: { label: "Deductions", theme: SERIES[1] },
} satisfies ChartConfig

export const overtimeConfig = {
  otHours: { label: "Overtime hours", theme: SERIES[0] },
} satisfies ChartConfig

export const countConfig = {
  count: { label: "Employees", theme: SERIES[0] },
} satisfies ChartConfig

/* ------------------------------------------------------------------ */
/* Periods                                                             */
/* ------------------------------------------------------------------ */

export type Period = "daily" | "weekly" | "monthly"
export const PERIODS: { value: Period; label: string; hint: string }[] = [
  { value: "daily", label: "Daily", hint: "Last 14 days" },
  { value: "weekly", label: "Weekly", hint: "Last 12 weeks" },
  { value: "monthly", label: "Monthly", hint: "Last 12 months" },
]

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

const parseDay = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  return new Date(y, m - 1, d)
}

export const monthLabel = (year: number, month: number) => `${MONTHS[month - 1]} ${String(year).slice(2)}`

/** First day of the 12-month window that ends with the current month. */
export function attendanceWindow(today = new Date()) {
  const from = new Date(today.getFullYear(), today.getMonth() - 11, 1)
  return { from: ymd(from), to: ymd(today) }
}

/** Saturday on or before the day (the working week here starts on Saturday). */
function weekStart(d: Date) {
  const s = new Date(d)
  s.setDate(s.getDate() - ((s.getDay() + 1) % 7))
  return s
}

export type AttendanceBucket = {
  key: string
  label: string
  range: string
  workingDays: number
  present: number
  late: number
  absent: number
  leave: number
  missingPunch: number
  otHours: number
  /** Present as a share of employees expected at work (rest days excluded). */
  rate: number | null
}

const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * Daily buckets are actual head counts. Weekly and monthly buckets are averages per working day
 * (a day with anyone expected at work), so a short month and a full month compare fairly.
 * Overtime hours are totals for the bucket.
 */
export function bucketAttendance(days: AttendanceDay[], period: Period, today = new Date()): AttendanceBucket[] {
  const byDay = new Map(days.map((d) => [d.date.slice(0, 10), d]))
  const keys: { key: string; label: string; range: string; start: Date; end: Date }[] = []

  if (period === "daily") {
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
      keys.push({ key: ymd(d), label: `${d.getDate()} ${MONTHS[d.getMonth()]}`, range: d.toDateString(), start: d, end: d })
    }
  } else if (period === "weekly") {
    const current = weekStart(today)
    for (let i = 11; i >= 0; i--) {
      const start = new Date(current.getFullYear(), current.getMonth(), current.getDate() - i * 7)
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
      keys.push({
        key: ymd(start),
        label: `${start.getDate()} ${MONTHS[start.getMonth()]}`,
        range: `${start.getDate()} ${MONTHS[start.getMonth()]} – ${end.getDate()} ${MONTHS[end.getMonth()]}`,
        start,
        end,
      })
    }
  } else {
    for (let i = 11; i >= 0; i--) {
      const start = new Date(today.getFullYear(), today.getMonth() - i, 1)
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 0)
      keys.push({ key: ymd(start), label: monthLabel(start.getFullYear(), start.getMonth() + 1), range: `${MONTHS[start.getMonth()]} ${start.getFullYear()}`, start, end })
    }
  }

  return keys.map(({ key, label, range, start, end }) => {
    const inBucket: AttendanceDay[] = []
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const row = byDay.get(ymd(d))
      if (row) inBucket.push(row)
    }
    const working = inBucket.filter((d) => d.records - d.off > 0)
    const n = period === "daily" ? 1 : Math.max(working.length, 1)
    const sum = (pick: (d: AttendanceDay) => number) => working.reduce((s, d) => s + pick(d), 0)
    const present = sum((d) => d.present)
    const expected = sum((d) => d.present + d.absent + d.leave + d.missingPunch)
    return {
      key,
      label,
      range,
      workingDays: working.length,
      present: round1(present / n),
      late: round1(sum((d) => d.late) / n),
      absent: round1(sum((d) => d.absent) / n),
      leave: round1(sum((d) => d.leave) / n),
      missingPunch: round1(sum((d) => d.missingPunch) / n),
      otHours: round1(inBucket.reduce((s, d) => s + d.overtimeMinutes, 0) / 60),
      rate: expected > 0 ? Math.round((present / expected) * 1000) / 10 : null,
    }
  })
}

export type SalaryBucket = { key: string; label: string; net: number; deduction: number; gross: number; otAmount: number; otHours: number; employees: number; approved: number; paid: number }

export const bucketPayroll = (rows: PayrollMonth[]): SalaryBucket[] =>
  rows.map((r) => ({
    key: `${r.yearNo}-${r.monthNo}`,
    label: monthLabel(r.yearNo, r.monthNo),
    net: r.netSalary,
    deduction: r.totalDeduction,
    gross: r.grossSalary,
    otAmount: r.overtimeAmount,
    otHours: r.overtimeHours,
    employees: r.employees,
    approved: r.approvedEmployees,
    paid: r.paidEmployees,
  }))

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

export const num = (n: number | null | undefined, digits = 0) =>
  (n ?? 0).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 })

export const taka = (n: number | null | undefined) => `৳${num(n)}`

/** ৳1.2M / ৳850K for axis ticks and tight spots. */
export const takaShort = (n: number) => {
  const a = Math.abs(n)
  if (a >= 10_000_000) return `৳${round1(n / 10_000_000)}Cr`
  if (a >= 100_000) return `৳${round1(n / 100_000)}L`
  if (a >= 1_000) return `৳${Math.round(n / 1_000)}K`
  return `৳${Math.round(n)}`
}

export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0)

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  footer,
}: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  footer?: React.ReactNode
}) {
  return (
    <section className={cn("viz-card flex min-w-0 flex-col rounded-xl border bg-card shadow-xs", className)}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className="min-w-0 flex-1">{children}</div>
      {footer && <footer className="border-t px-5 py-2.5 text-[11px] text-muted-foreground">{footer}</footer>}
    </section>
  )
}

export type Tone = "blue" | "green" | "amber" | "red" | "violet" | "slate"
const TONES: Record<Tone, string> = {
  blue: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  green: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  red: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  violet: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  slate: "bg-muted text-muted-foreground",
}

export function Kpi({
  label,
  value,
  hint,
  icon: Icon,
  tone = "slate",
  loading,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  icon: React.ElementType
  tone?: Tone
  loading?: boolean
}) {
  return (
    <div className="viz-card flex items-start gap-3 rounded-xl border bg-card p-4 shadow-xs">
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", TONES[tone])}>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
        {loading ? (
          <div className="mt-1.5 h-6 w-16 animate-pulse rounded bg-muted" />
        ) : (
          <p className="text-2xl font-semibold tabular-nums leading-tight">{value}</p>
        )}
        {hint && !loading && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border bg-muted/50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-md px-3 py-1 text-xs font-medium transition-colors",
            value === o.value ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Chart / table switch: every chart has a table view of the same rows. */
export function ViewToggle({ table, onChange }: { table: boolean; onChange: (table: boolean) => void }) {
  return (
    <div className="inline-flex rounded-lg border bg-muted/50 p-0.5" role="radiogroup" aria-label="View">
      {[
        { v: false, icon: IconChartBar, label: "Chart" },
        { v: true, icon: IconTable, label: "Table" },
      ].map(({ v, icon: Icon, label }) => (
        <button
          key={label}
          type="button"
          role="radio"
          aria-checked={table === v}
          aria-label={label}
          title={label}
          onClick={() => onChange(v)}
          className={cn("rounded-md p-1.5", table === v ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}
        >
          <Icon className="size-3.5" />
        </button>
      ))}
    </div>
  )
}

export function DataTableView<T>({
  rows,
  columns,
}: {
  rows: T[]
  columns: { header: string; cell: (row: T) => React.ReactNode; align?: "right" }[]
}) {
  return (
    <div className="max-h-[320px] overflow-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-muted/80 text-muted-foreground backdrop-blur">
          <tr>
            {columns.map((c) => (
              <th key={c.header} className={cn("px-4 py-2 font-semibold", c.align === "right" ? "text-right" : "text-left")}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row, i) => (
            <tr key={i} className="hover:bg-muted/30">
              {columns.map((c) => (
                <td key={c.header} className={cn("px-4 py-1.5 tabular-nums", c.align === "right" && "text-right")}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full min-h-[200px] items-center justify-center p-6 text-center text-sm text-muted-foreground">{children}</div>
}

/* ------------------------------------------------------------------ */
/* Charts                                                              */
/* ------------------------------------------------------------------ */

const axisProps = { tickLine: false, axisLine: false, tickMargin: 8, fontSize: 11 } as const

export function AttendanceChart({ data, period, height = 280 }: { data: AttendanceBucket[]; period: Period; height?: number }) {
  return (
    <ChartContainer config={attendanceConfig} className="w-full" style={{ height }}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={period === "daily" ? "22%" : "28%"}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border/60" />
        <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={8} />
        <YAxis {...axisProps} width={40} allowDecimals={false} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => {
                const row = payload?.[0]?.payload as AttendanceBucket | undefined
                if (!row) return null
                return (
                  <span>
                    {row.range}
                    {row.rate !== null && <span className="ml-1.5 font-normal text-muted-foreground">· {row.rate}% present</span>}
                  </span>
                )
              }}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="present" stackId="a" fill="var(--color-present)" stroke="var(--card)" strokeWidth={1} />
        <Bar dataKey="absent" stackId="a" fill="var(--color-absent)" stroke="var(--card)" strokeWidth={1} />
        <Bar dataKey="leave" stackId="a" fill="var(--color-leave)" stroke="var(--card)" strokeWidth={1} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ChartContainer>
  )
}

export function LateChart({ data, height = 180 }: { data: AttendanceBucket[]; height?: number }) {
  return (
    <ChartContainer config={attendanceConfig} className="w-full" style={{ height }}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border/60" />
        <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={8} />
        <YAxis {...axisProps} width={40} allowDecimals={false} />
        <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={<ChartTooltipContent labelFormatter={(_, p) => (p?.[0]?.payload as AttendanceBucket | undefined)?.range} />} />
        <Bar dataKey="late" fill="var(--color-late)" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ChartContainer>
  )
}

export function OvertimeChart({ data, height = 260 }: { data: { label: string; range?: string; otHours: number }[]; height?: number }) {
  return (
    <ChartContainer config={overtimeConfig} className="w-full" style={{ height }}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border/60" />
        <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={8} />
        <YAxis {...axisProps} width={44} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={<ChartTooltipContent labelFormatter={(label, p) => (p?.[0]?.payload as { range?: string } | undefined)?.range ?? label} formatter={(v) => <span className="font-mono font-medium tabular-nums">{num(Number(v), 1)} h</span>} />}
        />
        <Bar dataKey="otHours" fill="var(--color-otHours)" radius={[4, 4, 0, 0]} maxBarSize={32} />
      </BarChart>
    </ChartContainer>
  )
}

export function SalaryChart({ data, height = 260 }: { data: SalaryBucket[]; height?: number }) {
  return (
    <ChartContainer config={salaryConfig} className="w-full" style={{ height }}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border/60" />
        <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={8} />
        <YAxis {...axisProps} width={56} tickFormatter={(v) => takaShort(Number(v))} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={
            <ChartTooltipContent
              formatter={(value, name, item) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-[2px]" style={{ background: item.color }} />
                    {salaryConfig[name as keyof typeof salaryConfig]?.label ?? name}
                  </span>
                  <span className="font-mono font-medium tabular-nums">{taka(Number(value))}</span>
                </div>
              )}
            />
          }
        />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar dataKey="net" stackId="s" fill="var(--color-net)" stroke="var(--card)" strokeWidth={1} />
        <Bar dataKey="deduction" stackId="s" fill="var(--color-deduction)" stroke="var(--card)" strokeWidth={1} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ChartContainer>
  )
}

export function CountColumnChart({ data, height = 220 }: { data: { label: string; count: number }[]; height?: number }) {
  return (
    <ChartContainer config={countConfig} className="w-full" style={{ height }}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border/60" />
        <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={6} />
        <YAxis {...axisProps} width={36} allowDecimals={false} />
        <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={<ChartTooltipContent />} />
        <Bar dataKey="count" fill="var(--color-count)" radius={[4, 4, 0, 0]} maxBarSize={32} />
      </BarChart>
    </ChartContainer>
  )
}

/** Horizontal bar list for categories: one hue (magnitude), name and value as text. */
export function BarList({ items, total, max = 8, emptyText = "No data" }: { items: { name: string; count: number }[]; total?: number; max?: number; emptyText?: string }) {
  if (items.length === 0) return <EmptyNote>{emptyText}</EmptyNote>
  const shown = items.slice(0, max)
  const rest = items.slice(max)
  const rows = rest.length ? [...shown, { name: `Other (${rest.length})`, count: rest.reduce((s, r) => s + r.count, 0) }] : shown
  const top = Math.max(...rows.map((r) => r.count), 1)
  const sum = total ?? items.reduce((s, r) => s + r.count, 0)
  return (
    <ul className="space-y-2.5 p-5">
      {rows.map((r) => (
        <li key={r.name} className="group" title={`${r.name}: ${num(r.count)} (${pct(r.count, sum)}%)`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate font-medium">{r.name}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              <span className="font-medium text-foreground">{num(r.count)}</span> · {pct(r.count, sum)}%
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-[#257de0] transition-[width] group-hover:opacity-80 dark:bg-[#338ced]" style={{ width: `${(r.count / top) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** One segmented bar for a share split (e.g. gender), with a labelled legend. */
export function ShareBar({ parts }: { parts: { name: string; count: number }[] }) {
  const total = parts.reduce((s, p) => s + p.count, 0)
  if (total === 0) return <EmptyNote>No data</EmptyNote>
  return (
    <div className="space-y-3">
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
        {parts.map((p, i) =>
          p.count > 0 ? (
            <div
              key={p.name}
              title={`${p.name}: ${num(p.count)} (${pct(p.count, total)}%)`}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{ width: `${(p.count / total) * 100}%`, background: `var(--share-${i})` }}
            />
          ) : null,
        )}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {parts.map((p, i) => (
          <li key={p.name} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: `var(--share-${i})` }} />
            <span className="text-muted-foreground">{p.name}</span>
            <span className="font-medium tabular-nums">{num(p.count)}</span>
            <span className="text-muted-foreground">({pct(p.count, total)}%)</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Sets the share-bar colour variables (categorical slots in order) for light and dark. */
export function VizStyles() {
  const vars = (mode: "light" | "dark") => SERIES.map((s, i) => `--share-${i}:${s[mode]};`).join("")
  return <style>{`.viz-root{${vars("light")}}.dark .viz-root{${vars("dark")}}`}</style>
}
