"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { DatePicker } from "@/components/ui/date-picker"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { toBanglaBijoy } from "@/lib/bangla"
import { cn } from "@/lib/utils"

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

export function money(value: number | null | undefined, withSymbol = false) {
  const text = Math.round(value ?? 0).toLocaleString("en-IN")
  return withSymbol ? `৳ ${text}` : text
}

export function fmtDate(iso?: string | null, pattern = "dd MMM yyyy") {
  if (!iso) return "—"
  try {
    return format(parseISO(iso), pattern)
  } catch {
    return iso
  }
}

export function sumBy<T>(rows: T[], pick: (row: T) => number) {
  return rows.reduce((total, row) => total + (pick(row) || 0), 0)
}

/** Bangla text rendered with SutonnyMJ. Unicode input is converted to Bijoy. */
export function Bn({ children, className }: { children: string; className?: string }) {
  return <span className={cn("font-sutonny", className)}>{toBanglaBijoy(children)}</span>
}

// ---------------------------------------------------------------------------
// Page chrome
// ---------------------------------------------------------------------------

export function KitPage({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex w-full min-w-0 flex-col gap-5 p-4 sm:p-6", className)}>{children}</div>
}

export function KitHeader({
  icon: Icon,
  title,
  description,
  actions,
  badge,
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  description?: string
  actions?: React.ReactNode
  badge?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-5" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
            {badge}
          </div>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Small "sample data" marker shown while a page runs on the stub service. */
/** Shown only when NEXT_PUBLIC_HR_KIT_SAMPLE=1 (sample data instead of the live API). */
export function SampleBadge() {
  if (process.env.NEXT_PUBLIC_HR_KIT_SAMPLE !== "1") return null
  return (
    <span
      title="Showing sample data (NEXT_PUBLIC_HR_KIT_SAMPLE=1)"
      className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400"
    >
      Sample data
    </span>
  )
}

// ---------------------------------------------------------------------------
// Stat cards
// ---------------------------------------------------------------------------

export type StatTone = "default" | "green" | "amber" | "red" | "blue" | "violet"

const TONES: Record<StatTone, string> = {
  default: "text-foreground",
  green: "text-emerald-600 dark:text-emerald-400",
  amber: "text-amber-600 dark:text-amber-400",
  red: "text-red-600 dark:text-red-400",
  blue: "text-sky-600 dark:text-sky-400",
  violet: "text-violet-600 dark:text-violet-400",
}

export interface StatItem {
  key: string
  label: string
  value: React.ReactNode
  hint?: string
  tone?: StatTone
}

export function StatCards({
  items,
  active,
  onSelect,
  loading,
  className,
}: {
  items: StatItem[]
  active?: string
  onSelect?: (key: string) => void
  loading?: boolean
  className?: string
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-3", items.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3", className)}>
      {items.map((item) => {
        const body = (
          <>
            <div className="text-xs font-medium text-muted-foreground">{item.label}</div>
            <div className={cn("mt-1 text-xl font-semibold tabular-nums sm:text-2xl", TONES[item.tone ?? "default"])}>
              {loading ? <Skeleton className="h-7 w-16" /> : item.value}
            </div>
            {item.hint && <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{item.hint}</div>}
          </>
        )
        return onSelect ? (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelect(item.key)}
            className={cn(
              "rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40",
              active === item.key && "border-primary ring-1 ring-primary",
            )}
          >
            {body}
          </button>
        ) : (
          <div key={item.key} className="rounded-xl border bg-card px-4 py-3">
            {body}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Form helpers
// ---------------------------------------------------------------------------

export function FormRow({
  label,
  children,
  className,
  hint,
}: {
  label: string
  children: React.ReactNode
  className?: string
  hint?: string
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Section({
  title,
  icon: Icon,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title: React.ReactNode
  icon?: React.ComponentType<{ className?: string }>
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <div className={cn("rounded-xl border bg-card", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          {Icon && <Icon className="size-4 text-muted-foreground" />}
          {title}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </div>
  )
}

export const STATUS_PILL: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400",
  amber: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400",
  red: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400",
  blue: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400",
  violet: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-400",
  muted: "bg-muted text-muted-foreground ring-border",
}

export function Pill({ tone = "muted", children }: { tone?: keyof typeof STATUS_PILL; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        STATUS_PILL[tone],
      )}
    >
      {children}
    </span>
  )
}

export function EmployeeCell({
  name,
  id,
  sub,
}: {
  name: string
  id: string
  sub?: string
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="truncate text-sm font-medium">{name}</span>
      <span className="truncate text-xs text-muted-foreground tabular-nums">
        {id}
        {sub ? ` · ${sub}` : ""}
      </span>
    </div>
  )
}

const MAX_YEAR = new Date().getFullYear() + 2

/** yyyy-MM-dd string bound to the shared DatePicker. */
export function DateField({
  value,
  onChange,
  placeholder = "Pick a date",
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  const date = value ? parseISO(value) : undefined
  return (
    <DatePicker
      date={date}
      setDate={(d) => onChange(d ? format(d, "yyyy-MM-dd") : "")}
      placeholder={placeholder}
      className="h-9 w-full"
      captionLayout="dropdown"
      toYear={MAX_YEAR}
    />
  )
}
