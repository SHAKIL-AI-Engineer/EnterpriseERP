"use client"

import * as React from "react"
import { format, getDay, parseISO } from "date-fns"
import { IconCalendarMonth, IconInfoCircle } from "@tabler/icons-react"
import { defaultKitQuery, KitFilter, monthOf, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { MonthApprovalActions } from "@/components/attendance/month-approval-actions"
import { KitHeader, KitPage, SampleBadge, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type DayCode, type HrKitQuery, type MonthlyAttendanceRow, type MonthlyAttendanceSheet } from "@/lib/services/hr-kit"
import { cn } from "@/lib/utils"

const CODE_STYLE: Record<DayCode, string> = {
  P: "text-emerald-700 dark:text-emerald-400",
  L: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  A: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300",
  W: "text-muted-foreground",
  H: "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  LV: "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
  E: "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300",
  M: "bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300",
  // Outside the employment period: never counted, never paid.
  NJ: "text-muted-foreground/50 bg-[repeating-linear-gradient(135deg,transparent_0_3px,var(--muted)_3px_5px)]",
  SP: "text-muted-foreground/50 bg-[repeating-linear-gradient(45deg,transparent_0_3px,var(--muted)_3px_5px)]",
  "": "text-muted-foreground/40",
}

const LEGEND: [DayCode, string][] = [
  ["P", "Present"],
  ["L", "Late"],
  ["A", "Absent"],
  ["LV", "Leave"],
  ["W", "Weekend"],
  ["H", "Holiday"],
  ["M", "Missing punch"],
  ["NJ", "Before joining"],
  ["SP", "After separation"],
]

type Scope = "all" | "full" | "joined" | "separated"

const fmtDate = (iso?: string) => (iso ? format(parseISO(iso), "dd MMM yyyy") : "—")
const inMonth = (iso: string | undefined, month: string) => !!iso && iso.startsWith(month)

const emptySheet: MonthlyAttendanceSheet = { rows: [], joined: 0, separated: 0 }

export default function MonthlyAttendanceSheetPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("month"))
  const [showTimes, setShowTimes] = React.useState(false)
  const [scope, setScope] = React.useState<Scope>("all")
  const month = monthOf(query)
  const { data, loading } = useKitData(() => hrKitApi.getMonthlyAttendanceSheet(month, query), JSON.stringify(query), emptySheet)

  const all = data.rows
  const monthDays = all[0]?.days.length ?? 0
  const isPartial = (r: MonthlyAttendanceRow) => (r.employedDays ?? monthDays) < monthDays
  const rows = all.filter((r) =>
    scope === "full" ? !isPartial(r)
    : scope === "joined" ? inMonth(r.joinDate, month)
    : scope === "separated" ? inMonth(r.separationDate, month)
    : true,
  )
  const days = all[0]?.days ?? []

  const columns: KitColumn<MonthlyAttendanceRow>[] = [
    ...employeeColumns<MonthlyAttendanceRow>((r) => r.employee),
    {
      key: "employment",
      header: "Employment",
      exportHeader: "Joined",
      value: (r) => r.joinDate ?? "",
      cell: (r) => {
        const joinedNow = inMonth(r.joinDate, month)
        const leftNow = inMonth(r.separationDate, month)
        return (
          <div className="flex min-w-[140px] flex-col gap-0.5 text-xs">
            <span className="tabular-nums">
              <span className="text-muted-foreground">Joined </span>
              <span className={cn(joinedNow && "font-semibold text-emerald-700 dark:text-emerald-400")}>{fmtDate(r.joinDate)}</span>
            </span>
            {r.separationDate && (
              <span className="tabular-nums">
                <span className="text-muted-foreground">Left </span>
                <span className={cn(leftNow ? "font-semibold text-red-700 dark:text-red-400" : "")}>{fmtDate(r.separationDate)}</span>
              </span>
            )}
            {(joinedNow || leftNow) && (
              <span className="flex flex-wrap gap-1">
                {joinedNow && <span className="rounded bg-emerald-500/10 px-1.5 py-px text-[10px] font-medium text-emerald-700 dark:text-emerald-400">New joiner</span>}
                {leftNow && <span className="rounded bg-red-500/10 px-1.5 py-px text-[10px] font-medium text-red-700 dark:text-red-400">{r.employmentStatus && r.employmentStatus !== "Active" ? r.employmentStatus : "Separated"}</span>}
              </span>
            )}
          </div>
        )
      },
    },
    ...days.map<KitColumn<MonthlyAttendanceRow>>((d, i) => {
      const date = parseISO(d.date)
      const friday = getDay(date) === 5
      return {
        key: `d${i}`,
        header: (
          <div className={cn("flex flex-col items-center leading-tight", friday && "text-muted-foreground")}>
            <span>{i + 1}</span>
            <span className="text-[10px] font-normal text-muted-foreground">{format(date, "EEEEE")}</span>
          </div>
        ),
        exportHeader: String(i + 1),
        align: "center",
        className: "px-1",
        value: (r) => r.days[i]?.code,
        cell: (r) => {
          const c = r.days[i]
          if (!c) return null
          const outside = c.code === "NJ" || c.code === "SP"
          const title = c.code === "NJ"
            ? `Before joining (${fmtDate(r.joinDate)}): not counted or paid`
            : c.code === "SP"
              ? `After separation (${fmtDate(r.separationDate)}): not counted or paid`
              : c.inTime
                ? `${c.inTime} – ${c.outTime}`
                : undefined
          return (
            <span title={title} className={cn("inline-flex min-w-7 flex-col items-center rounded px-1 text-xs font-semibold", CODE_STYLE[c.code])}>
              {outside ? "·" : c.code}
              {showTimes && c.inTime && (
                <span className="text-[9px] font-normal leading-tight text-muted-foreground">
                  {c.inTime}
                  <br />
                  {c.outTime}
                </span>
              )}
            </span>
          )
        },
      }
    }),
    {
      key: "employedDays",
      header: <span title="Calendar days employed this month (the days salary is paid for)">Days</span>,
      exportHeader: "Employed days",
      align: "right",
      value: (r) => r.employedDays ?? monthDays,
      cell: (r) => (
        <span className={cn("tabular-nums", isPartial(r) && "font-semibold text-sky-700 dark:text-sky-400")}>
          {r.employedDays ?? monthDays}
          {isPartial(r) && <span className="font-normal text-muted-foreground">/{monthDays}</span>}
        </span>
      ),
    },
    { key: "present", header: "P", align: "right", cell: (r) => r.present + r.late, value: (r) => r.present + r.late, total: (rs) => sumBy(rs, (r) => r.present + r.late) },
    { key: "late", header: "Late", align: "right", cell: (r) => r.late, value: (r) => r.late, total: (rs) => sumBy(rs, (r) => r.late) },
    { key: "absent", header: "A", align: "right", cell: (r) => <span className={cn(r.absent > 0 && "font-semibold text-red-700 dark:text-red-400")}>{r.absent}</span>, value: (r) => r.absent, total: (rs) => sumBy(rs, (r) => r.absent) },
    { key: "leave", header: "LV", align: "right", cell: (r) => r.leave, value: (r) => r.leave, total: (rs) => sumBy(rs, (r) => r.leave) },
    { key: "off", header: "W/H", align: "right", cell: (r) => r.weekend + r.holiday, value: (r) => r.weekend + r.holiday },
    { key: "missing", header: "M", align: "right", cell: (r) => r.missingPunch ?? 0, value: (r) => r.missingPunch ?? 0, total: (rs) => sumBy(rs, (r) => r.missingPunch ?? 0) },
    { key: "ot", header: "OT h", align: "right", cell: (r) => r.otHours, value: (r) => r.otHours, total: (rs) => sumBy(rs, (r) => r.otHours) },
  ]

  const totalWorking = sumBy(rows, (r) => r.present + r.late + r.absent + r.leave)
  const attendanceRate = totalWorking ? Math.round((sumBy(rows, (r) => r.present + r.late) / totalWorking) * 1000) / 10 : 0
  const partial = all.filter(isPartial).length
  const monthTitle = format(parseISO(`${month}-01`), "MMMM yyyy")

  return (
    <KitPage>
      <KitHeader
        icon={IconCalendarMonth}
        title="Monthly Attendance Sheet"
        description={`Day-by-day attendance for ${monthTitle}, for everyone employed during the month.`}
        badge={<SampleBadge />}
        actions={<MonthApprovalActions companyId={query.companyId} month={month} />}
      />
      <KitFilter mode="month" value={query} onChange={setQuery} isLoading={loading} />

      <StatCards
        loading={loading}
        active={scope}
        onSelect={(k) => setScope((current) => (current === k || k === "rate" ? "all" : (k as Scope)))}
        className="lg:grid-cols-5"
        items={[
          { key: "all", label: "Employed this month", value: all.length, hint: `${partial} for part of the month` },
          { key: "full", label: "Full month", value: all.length - partial, tone: "blue" },
          { key: "joined", label: "Joined this month", value: data.joined, tone: "green", hint: "Days before joining are not counted" },
          { key: "separated", label: "Left this month", value: data.separated, tone: "red", hint: "Days after leaving are not counted" },
          { key: "rate", label: "Attendance rate", value: `${attendanceRate}%`, tone: "violet", hint: `${sumBy(rows, (r) => r.absent)} absent · ${sumBy(rows, (r) => r.late)} late days` },
        ]}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {LEGEND.map(([code, label]) => (
          <span key={code} className="inline-flex items-center gap-1.5">
            <span className={cn("inline-flex min-w-7 justify-center rounded px-1 font-semibold", CODE_STYLE[code])}>{code === "NJ" || code === "SP" ? "·" : code}</span>
            {label}
          </span>
        ))}
        <label className="ml-auto inline-flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={showTimes} onChange={(e) => setShowTimes(e.target.checked)} className="accent-primary" />
          Show in/out times
        </label>
      </div>

      <p className="flex items-start gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        <IconInfoCircle className="mt-px size-4 shrink-0" />
        <span>
          Each employee is counted only from their joining date to their separation date (approved or completed separations).
          Salary processing uses the same days: shaded days are not absences and are not paid. &ldquo;Days&rdquo; is the number of calendar days employed this month.
        </span>
      </p>

      <KitTable
        title={scope === "all" ? "Attendance sheet" : scope === "full" ? "Employed the full month" : scope === "joined" ? "Joined this month" : "Left this month"}
        icon={IconCalendarMonth}
        rows={rows}
        columns={columns}
        getRowId={(r) => r.employee.entityId}
        loading={loading}
        exportName={`monthly-attendance-${month}`}
        printTitle={`Monthly Attendance Sheet — ${monthTitle}`}
        printLandscape
        emptyTitle={scope === "all" ? "No employees employed this month" : "Nobody in this group"}
      />
    </KitPage>
  )
}
