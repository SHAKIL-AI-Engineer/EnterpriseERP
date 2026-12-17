"use client"

import * as React from "react"
import Link from "next/link"
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCake,
  IconCalendarOff,
  IconChartBar,
  IconClockExclamation,
  IconClockHour4,
  IconConfetti,
  IconListCheck,
  IconRefresh,
  IconReportMoney,
  IconUserCheck,
  IconUsers,
  IconUserX,
} from "@tabler/icons-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useAuth } from "@/components/providers/auth-provider"
import { useDashboardData } from "@/components/dashboard/use-dashboard-data"
import {
  AttendanceChart,
  BarList,
  DataTableView,
  EmptyNote,
  Kpi,
  OvertimeChart,
  PERIODS,
  Panel,
  SalaryChart,
  Segmented,
  ShareBar,
  ViewToggle,
  VizStyles,
  bucketAttendance,
  bucketPayroll,
  monthLabel,
  num,
  pct,
  taka,
  type AttendanceBucket,
  type Period,
  type SalaryBucket,
  ymd,
} from "@/components/dashboard/dashboard-kit"
import type { AttendanceDay } from "@/lib/services/dashboard"

const fmtDay = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })

export default function ManagementDashboardPage() {
  const { user } = useAuth()
  const data = useDashboardData()
  const [period, setPeriod] = React.useState<Period>("daily")
  const [attendanceTable, setAttendanceTable] = React.useState(false)
  const [salaryTable, setSalaryTable] = React.useState(false)

  const days = React.useMemo(() => data.attendance.data ?? [], [data.attendance.data])
  const buckets = React.useMemo(() => bucketAttendance(days, period), [days, period])
  const salary = React.useMemo(() => bucketPayroll(data.payroll.data ?? []), [data.payroll.data])

  // "Today" is the latest day with anyone expected at work, so a rest day or unprocessed morning
  // still shows the last real figures, labelled with their date.
  const latest: AttendanceDay | undefined = React.useMemo(
    () => [...days].reverse().find((d) => d.records - d.off > 0),
    [days],
  )
  const todayIso = ymd(new Date())
  const latestIsToday = latest?.date.slice(0, 10) === todayIso
  const expectedLatest = latest ? latest.present + latest.absent + latest.leave + latest.missingPunch : 0

  const w = data.workforce.data
  const lastPayroll = [...salary].reverse().find((s) => s.employees > 0)
  const periodHint = PERIODS.find((p) => p.value === period)!.hint
  const averaged = period !== "daily"

  const windowTotals = React.useMemo(() => {
    const withWork = buckets.filter((b) => b.workingDays > 0)
    const avg = (pick: (b: AttendanceBucket) => number) => (withWork.length ? withWork.reduce((s, b) => s + pick(b), 0) / withWork.length : 0)
    const rates = withWork.map((b) => b.rate).filter((r): r is number => r !== null)
    return {
      present: avg((b) => b.present),
      absent: avg((b) => b.absent),
      leave: avg((b) => b.leave),
      late: avg((b) => b.late),
      missing: avg((b) => b.missingPunch),
      rate: rates.length ? Math.round((rates.reduce((s, r) => s + r, 0) / rates.length) * 10) / 10 : null,
      otHours: buckets.reduce((s, b) => s + b.otHours, 0),
    }
  }, [buckets])

  const errors = [data.workforce.error, data.attendance.error, !data.payrollForbidden ? data.payroll.error : null].filter(Boolean) as string[]
  const greeting = (() => {
    const h = new Date().getHours()
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"
  })()

  return (
    <div className="viz-root flex flex-col gap-5 p-4 lg:p-6">
      <VizStyles />

      {/* Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">
            {greeting}
            {user?.fullName ? `, ${user.fullName.split(" ")[0]}` : ""}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Management dashboard</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {data.companyName || "No company selected"} · {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} ·{" "}
            <span className="font-medium text-foreground">Active employees only</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Segmented label="Summary period" value={period} onChange={setPeriod} options={PERIODS} />
          <Button variant="outline" size="sm" onClick={data.reload} disabled={data.loading}>
            <IconRefresh className={cn("mr-2 size-4", data.loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {!data.companyId && !data.loading && (
        <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">Choose a company in the top bar to see its dashboard.</p>
      )}
      {errors.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-300">
          <IconAlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{errors.join(" ")}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi
          label="Active employees"
          value={num(w?.activeEmployees)}
          hint={w ? `${w.joinedThisMonth} joined this month` : undefined}
          icon={IconUsers}
          tone="blue"
          loading={data.loading}
        />
        <Kpi
          label={latestIsToday || !latest ? "Present today" : `Present · ${fmtDay(latest.date)}`}
          value={latest ? num(latest.present) : "—"}
          hint={latest ? `${pct(latest.present, expectedLatest)}% of ${num(expectedLatest)} expected` : "No attendance processed yet"}
          icon={IconUserCheck}
          tone="green"
          loading={data.loading}
        />
        <Kpi label="Absent" value={latest ? num(latest.absent) : "—"} hint={latest ? `${pct(latest.absent, expectedLatest)}% absent` : undefined} icon={IconUserX} tone="red" loading={data.loading} />
        <Kpi label="On leave" value={latest ? num(latest.leave) : "—"} hint={latest && latest.missingPunch > 0 ? `${latest.missingPunch} missing punch` : "Approved leave"} icon={IconCalendarOff} tone="violet" loading={data.loading} />
        <Kpi label="Late arrivals" value={latest ? num(latest.late) : "—"} hint={latest ? `${pct(latest.late, latest.present)}% of those present` : undefined} icon={IconClockExclamation} tone="amber" loading={data.loading} />
        <Kpi label="Overtime" value={latest ? `${num(latest.overtimeMinutes / 60, 1)} h` : "—"} hint={latest ? (latestIsToday ? "Today" : fmtDay(latest.date)) : undefined} icon={IconClockHour4} tone="slate" loading={data.loading} />
      </div>

      {/* Attendance */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title="Attendance summary"
          description={`${periodHint} · ${averaged ? "average employees per working day" : "employees per day"}`}
          actions={<ViewToggle table={attendanceTable} onChange={setAttendanceTable} />}
          footer="Late arrivals are counted within Present. Rest days and holidays are left out of averages and rates."
        >
          {data.loading ? (
            <div className="m-5 h-[280px] animate-pulse rounded-lg bg-muted/50" />
          ) : days.length === 0 ? (
            <EmptyNote>No processed attendance for active employees in the last 12 months.</EmptyNote>
          ) : attendanceTable ? (
            <DataTableView
              rows={buckets}
              columns={[
                { header: period === "daily" ? "Day" : period === "weekly" ? "Week" : "Month", cell: (r) => r.range },
                { header: "Present", cell: (r) => num(r.present, 1), align: "right" },
                { header: "Late", cell: (r) => num(r.late, 1), align: "right" },
                { header: "Absent", cell: (r) => num(r.absent, 1), align: "right" },
                { header: "Leave", cell: (r) => num(r.leave, 1), align: "right" },
                { header: "Rate", cell: (r) => (r.rate === null ? "—" : `${r.rate}%`), align: "right" },
                { header: "OT hours", cell: (r) => num(r.otHours, 1), align: "right" },
              ]}
            />
          ) : (
            <div className="px-3 pb-2 pt-4">
              <AttendanceChart data={buckets} period={period} />
            </div>
          )}
        </Panel>

        <Panel title={`${PERIODS.find((p) => p.value === period)!.label} figures`} description={`${periodHint} · per working day`}>
          <dl className="divide-y">
            {[
              { label: "Attendance rate", value: windowTotals.rate === null ? "—" : `${windowTotals.rate}%`, strong: true },
              { label: "Present", value: num(windowTotals.present, 1) },
              { label: "Late", value: num(windowTotals.late, 1) },
              { label: "Absent", value: num(windowTotals.absent, 1) },
              { label: "On leave", value: num(windowTotals.leave, 1) },
              { label: "Missing punch", value: num(windowTotals.missing, 1) },
              { label: "Overtime (total)", value: `${num(windowTotals.otHours, 1)} h` },
            ].map((r) => (
              <div key={r.label} className="flex items-center justify-between px-5 py-2.5 text-sm">
                <dt className="text-muted-foreground">{r.label}</dt>
                <dd className={cn("tabular-nums", r.strong ? "text-lg font-semibold" : "font-medium")}>{data.loading ? "…" : r.value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>

      {/* Salary */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title="Salary summary"
          description={
            period === "monthly"
              ? "Last 12 months · processed payroll, net salary plus deductions"
              : `${periodHint} · overtime hours from attendance`
          }
          actions={<ViewToggle table={salaryTable} onChange={setSalaryTable} />}
          footer={
            period === "monthly"
              ? "Totals include only employees who are active today."
              : "Salary is processed once a month, so there is no daily or weekly salary amount. Overtime is the part of pay that changes day to day; choose Monthly for salary totals."
          }
        >
          {data.loading ? (
            <div className="m-5 h-[260px] animate-pulse rounded-lg bg-muted/50" />
          ) : period !== "monthly" ? (
            salaryTable ? (
              <DataTableView rows={buckets} columns={[{ header: period === "daily" ? "Day" : "Week", cell: (r) => r.range }, { header: "Overtime hours", cell: (r) => num(r.otHours, 1), align: "right" }]} />
            ) : (
              <div className="px-3 pb-2 pt-4">
                <OvertimeChart data={buckets} />
              </div>
            )
          ) : data.payrollForbidden ? (
            <EmptyNote>Your role cannot view salary figures.</EmptyNote>
          ) : salary.every((s) => s.employees === 0) ? (
            <EmptyNote>No payroll has been processed for active employees in the last 12 months.</EmptyNote>
          ) : salaryTable ? (
            <DataTableView<SalaryBucket>
              rows={salary}
              columns={[
                { header: "Month", cell: (r) => r.label },
                { header: "Employees", cell: (r) => num(r.employees), align: "right" },
                { header: "Gross", cell: (r) => taka(r.gross), align: "right" },
                { header: "OT amount", cell: (r) => taka(r.otAmount), align: "right" },
                { header: "Deductions", cell: (r) => taka(r.deduction), align: "right" },
                { header: "Net", cell: (r) => taka(r.net), align: "right" },
              ]}
            />
          ) : (
            <div className="px-3 pb-2 pt-4">
              <SalaryChart data={salary} />
            </div>
          )}
        </Panel>

        <Panel
          title={lastPayroll ? `Payroll · ${monthLabel(Number(lastPayroll.key.split("-")[0]), Number(lastPayroll.key.split("-")[1]))}` : "Latest payroll"}
          description="Most recent processed month"
          actions={
            <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
              <Link href="/management/payroll/salary-sheet">Salary sheet</Link>
            </Button>
          }
        >
          {data.payrollForbidden ? (
            <EmptyNote>Your role cannot view salary figures.</EmptyNote>
          ) : !lastPayroll ? (
            <EmptyNote>{data.loading ? "Loading…" : "No processed payroll yet."}</EmptyNote>
          ) : (
            <div className="space-y-4 p-5">
              <div>
                <p className="text-xs text-muted-foreground">Net salary</p>
                <p className="text-3xl font-semibold tabular-nums">{taka(lastPayroll.net)}</p>
                <p className="text-xs text-muted-foreground">{num(lastPayroll.employees)} employees · average {taka(lastPayroll.net / Math.max(lastPayroll.employees, 1))}</p>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[
                  { label: "Gross salary", value: taka(lastPayroll.gross) },
                  { label: "Overtime pay", value: taka(lastPayroll.otAmount) },
                  { label: "Overtime hours", value: `${num(lastPayroll.otHours, 1)} h` },
                  { label: "Deductions", value: taka(lastPayroll.deduction) },
                ].map((r) => (
                  <div key={r.label} className="rounded-lg bg-muted/50 px-3 py-2">
                    <dt className="text-[11px] text-muted-foreground">{r.label}</dt>
                    <dd className="font-medium tabular-nums">{r.value}</dd>
                  </div>
                ))}
              </dl>
              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-muted-foreground">Approved</span>
                  <span className="tabular-nums">
                    {num(lastPayroll.approved)} / {num(lastPayroll.employees)}
                    {lastPayroll.paid > 0 && ` · ${num(lastPayroll.paid)} paid`}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${pct(lastPayroll.approved, lastPayroll.employees)}%` }} />
                </div>
              </div>
            </div>
          )}
        </Panel>
      </div>

      {/* Workforce */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-4">
        <Panel title="Departments" description="Active employees" className="xl:col-span-1">
          {w ? <BarList items={w.departments.map((d) => ({ name: d.name, count: d.count }))} total={w.activeEmployees} max={6} /> : <EmptyNote>{data.loading ? "Loading…" : "—"}</EmptyNote>}
        </Panel>

        <Panel title="Workforce mix" description="Active employees">
          {w ? (
            <div className="space-y-5 p-5">
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Gender</p>
                <ShareBar parts={[{ name: "Male", count: w.male }, { name: "Female", count: w.female }, ...(w.otherGender ? [{ name: "Not set", count: w.otherGender }] : [])]} />
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Employment type</p>
                <ShareBar parts={w.employmentTypes.slice(0, 4).map((t) => ({ name: t.name, count: t.count }))} />
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-muted/50 px-3 py-2">
                  <dt className="text-[11px] text-muted-foreground">Average tenure</dt>
                  <dd className="font-medium tabular-nums">{w.averageTenureYears} yrs</dd>
                </div>
                <div className="rounded-lg bg-muted/50 px-3 py-2">
                  <dt className="text-[11px] text-muted-foreground">Open positions</dt>
                  <dd className="font-medium tabular-nums">{num(w.openPositions)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <EmptyNote>{data.loading ? "Loading…" : "—"}</EmptyNote>
          )}
        </Panel>

        <Panel title="Upcoming" description="Birthdays and work anniversaries, next 30 days">
          {!w || w.upcomingEvents.length === 0 ? (
            <EmptyNote>{data.loading ? "Loading…" : "Nothing in the next 30 days."}</EmptyNote>
          ) : (
            <ul className="divide-y">
              {w.upcomingEvents.slice(0, 7).map((e) => (
                <li key={`${e.id}-${e.type}`} className="flex items-center gap-3 px-5 py-2.5">
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", e.type === "Birthday" ? "bg-pink-500/10 text-pink-600 dark:text-pink-400" : "bg-blue-500/10 text-blue-600 dark:text-blue-400")}>
                    {e.type === "Birthday" ? <IconCake className="size-4" /> : <IconConfetti className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{e.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {e.type === "Birthday" ? "Birthday" : `${e.years} year${e.years === 1 ? "" : "s"} with us`} · {e.department}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{fmtDay(e.date)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Recent joiners"
          description={w ? `${w.joinedThisMonth} this month · ${w.joinedLastMonth} last month` : "Newest active employees"}
        >
          {!w || w.recentHires.length === 0 ? (
            <EmptyNote>{data.loading ? "Loading…" : "No employees yet."}</EmptyNote>
          ) : (
            <ul className="divide-y">
              {w.recentHires.map((h) => (
                <li key={h.id}>
                  <Link href={`/management/human-resource/employee-info/${h.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/40">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                      {h.name.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{h.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {h.designation} · {h.department}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{fmtDay(h.joinDate)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Shortcuts */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { href: "/management/analytics", label: "Workforce analytics", icon: IconChartBar, hint: "Headcount, tenure and trends" },
          { href: "/management/lifecycle", label: "Lifecycle tasks", icon: IconListCheck, hint: "Onboarding to offboarding" },
          { href: "/management/attendance/daily-report", label: "Daily attendance", icon: IconUserCheck, hint: "Who is in today" },
          { href: "/management/payroll/salary-summary", label: "Salary summary", icon: IconReportMoney, hint: "Month by month" },
        ].map((s) => (
          <Link key={s.href} href={s.href} className="viz-card group flex items-center gap-3 rounded-xl border bg-card p-4 shadow-xs transition-colors hover:border-primary/40 hover:bg-muted/30">
            <span className="flex size-9 items-center justify-center rounded-lg bg-muted text-muted-foreground group-hover:text-primary">
              <s.icon className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{s.label}</p>
              <p className="truncate text-[11px] text-muted-foreground">{s.hint}</p>
            </div>
            <IconArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>
    </div>
  )
}
