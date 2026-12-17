"use client"

import * as React from "react"
import {
  IconAlertTriangle,
  IconBriefcase,
  IconCalendarStats,
  IconHourglass,
  IconRefresh,
  IconUserMinus,
  IconUserPlus,
  IconUsers,
} from "@tabler/icons-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useDashboardData } from "@/components/dashboard/use-dashboard-data"
import {
  AttendanceChart,
  BarList,
  CountColumnChart,
  DataTableView,
  EmptyNote,
  Kpi,
  Panel,
  SalaryChart,
  ShareBar,
  ViewToggle,
  VizStyles,
  bucketAttendance,
  bucketPayroll,
  monthLabel,
  num,
  pct,
  taka,
} from "@/components/dashboard/dashboard-kit"

/** Compact list of one figure per month, with a bar scaled to the largest value. */
function MonthlyMetric({ rows, format, empty }: { rows: { label: string; value: number | null }[]; format: (v: number) => string; empty: string }) {
  const values = rows.map((r) => r.value).filter((v): v is number => v !== null)
  if (values.length === 0) return <EmptyNote>{empty}</EmptyNote>
  const top = Math.max(...values, 1)
  return (
    <ul className="space-y-1.5 p-5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[52px_1fr_84px] items-center gap-3 text-xs">
          <span className="text-muted-foreground">{r.label}</span>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            {r.value !== null && <div className="h-full rounded-full bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${(r.value / top) * 100}%` }} />}
          </div>
          <span className="text-right font-medium tabular-nums">{r.value === null ? "—" : format(r.value)}</span>
        </li>
      ))}
    </ul>
  )
}

export default function WorkforceAnalyticsPage() {
  const data = useDashboardData()
  const [joinTable, setJoinTable] = React.useState(false)
  const w = data.workforce.data

  const monthly = React.useMemo(() => bucketAttendance(data.attendance.data ?? [], "monthly"), [data.attendance.data])
  const salary = React.useMemo(() => bucketPayroll(data.payroll.data ?? []), [data.payroll.data])
  const joiners = (w?.joiners ?? []).map((j) => ({ label: monthLabel(j.year, j.month), count: j.count }))

  const errors = [data.workforce.error, data.attendance.error, !data.payrollForbidden ? data.payroll.error : null].filter(Boolean) as string[]
  const joinedDelta = w ? w.joinedThisMonth - w.joinedLastMonth : 0

  return (
    <div className="viz-root flex flex-col gap-5 p-4 lg:p-6">
      <VizStyles />

      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Workforce analytics</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {data.companyName || "No company selected"} · <span className="font-medium text-foreground">Active employees only</span>
            {data.loadedAt && ` · updated ${data.loadedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={data.reload} disabled={data.loading} className="self-start md:self-auto">
          <IconRefresh className={cn("mr-2 size-4", data.loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {errors.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-300">
          <IconAlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>{errors.join(" ")}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Active employees" value={num(w?.activeEmployees)} hint={w ? `${num(w.otEnabled)} eligible for overtime` : undefined} icon={IconUsers} tone="blue" loading={data.loading} />
        <Kpi
          label="Joined this month"
          value={num(w?.joinedThisMonth)}
          hint={w ? `${joinedDelta >= 0 ? "+" : ""}${joinedDelta} vs last month (${w.joinedLastMonth})` : undefined}
          icon={IconUserPlus}
          tone="green"
          loading={data.loading}
        />
        <Kpi label="Leaving this month" value={num(w?.separationsThisMonth)} hint={w ? `${w.pendingSeparations} separation requests pending` : undefined} icon={IconUserMinus} tone="red" loading={data.loading} />
        <Kpi label="Open positions" value={num(w?.openPositions)} hint="Pending or approved manpower requests" icon={IconBriefcase} tone="violet" loading={data.loading} />
        <Kpi label="Average tenure" value={w ? `${w.averageTenureYears} yrs` : "—"} icon={IconHourglass} tone="amber" loading={data.loading} />
        <Kpi label="Average age" value={w && w.averageAge > 0 ? `${w.averageAge} yrs` : "—"} hint="Where date of birth is recorded" icon={IconCalendarStats} tone="slate" loading={data.loading} />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title="Joiners by month"
          description="Last 12 months · active employees by joining date"
          actions={<ViewToggle table={joinTable} onChange={setJoinTable} />}
        >
          {!w ? (
            <EmptyNote>{data.loading ? "Loading…" : "—"}</EmptyNote>
          ) : joinTable ? (
            <DataTableView rows={joiners} columns={[{ header: "Month", cell: (r) => r.label }, { header: "Joined", cell: (r) => num(r.count), align: "right" }]} />
          ) : (
            <div className="px-3 pb-2 pt-4">
              <CountColumnChart data={joiners} height={240} />
            </div>
          )}
        </Panel>

        <Panel title="Composition" description="Share of active employees">
          {!w ? (
            <EmptyNote>{data.loading ? "Loading…" : "—"}</EmptyNote>
          ) : (
            <div className="space-y-5 p-5">
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Gender</p>
                <ShareBar parts={[{ name: "Male", count: w.male }, { name: "Female", count: w.female }, ...(w.otherGender ? [{ name: "Not set", count: w.otherGender }] : [])]} />
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Employment type</p>
                <ShareBar parts={w.employmentTypes.slice(0, 4).map((t) => ({ name: t.name, count: t.count }))} />
              </div>
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">Overtime eligibility</p>
                <ShareBar parts={[{ name: "Overtime on", count: w.otEnabled }, { name: "Overtime off", count: w.activeEmployees - w.otEnabled }]} />
              </div>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
        <Panel title="Departments" description={w ? `${w.departments.length} departments` : undefined}>
          {w ? <BarList items={w.departments} total={w.activeEmployees} max={10} /> : <EmptyNote>{data.loading ? "Loading…" : "—"}</EmptyNote>}
        </Panel>
        <Panel title="Top designations" description="Ten largest">
          {w ? <BarList items={w.designations} total={w.activeEmployees} max={10} /> : <EmptyNote>{data.loading ? "Loading…" : "—"}</EmptyNote>}
        </Panel>
        <div className="flex flex-col gap-5">
          <Panel title="Length of service">
            {w ? (
              <div className="px-3 pb-2 pt-4">
                <CountColumnChart data={w.tenure.map((t) => ({ label: t.name, count: t.count }))} height={150} />
              </div>
            ) : (
              <EmptyNote>{data.loading ? "Loading…" : "—"}</EmptyNote>
            )}
          </Panel>
          <Panel title="Age" description="Where date of birth is recorded">
            {w ? (
              <div className="px-3 pb-2 pt-4">
                <CountColumnChart data={w.ageBands.map((t) => ({ label: t.name, count: t.count }))} height={150} />
              </div>
            ) : (
              <EmptyNote>{data.loading ? "Loading…" : "—"}</EmptyNote>
            )}
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Attendance by month" description="Average employees per working day" footer="Late arrivals are counted within Present.">
          {(data.attendance.data ?? []).length === 0 ? (
            <EmptyNote>{data.loading ? "Loading…" : "No processed attendance in the last 12 months."}</EmptyNote>
          ) : (
            <div className="px-3 pb-2 pt-4">
              <AttendanceChart data={monthly} period="monthly" height={260} />
            </div>
          )}
        </Panel>
        <Panel title="Attendance rate" description="Present ÷ expected at work, by month">
          <MonthlyMetric rows={monthly.map((m) => ({ label: m.label, value: m.rate }))} format={(v) => `${v}%`} empty={data.loading ? "Loading…" : "No attendance yet."} />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Payroll cost by month" description="Processed payroll for active employees">
          {data.payrollForbidden ? (
            <EmptyNote>Your role cannot view salary figures.</EmptyNote>
          ) : salary.every((s) => s.employees === 0) ? (
            <EmptyNote>{data.loading ? "Loading…" : "No processed payroll in the last 12 months."}</EmptyNote>
          ) : (
            <div className="px-3 pb-2 pt-4">
              <SalaryChart data={salary} height={260} />
            </div>
          )}
        </Panel>
        <Panel title="Net salary per employee" description="Average by month">
          {data.payrollForbidden ? (
            <EmptyNote>Your role cannot view salary figures.</EmptyNote>
          ) : (
            <MonthlyMetric
              rows={salary.map((s) => ({ label: s.label, value: s.employees > 0 ? Math.round(s.net / s.employees) : null }))}
              format={taka}
              empty={data.loading ? "Loading…" : "No processed payroll yet."}
            />
          )}
        </Panel>
      </div>

      <p className="text-[11px] text-muted-foreground">
        Every figure counts employees whose HR status is Active today, except &ldquo;Leaving this month&rdquo;, which counts separations with a last working day this month.
        {w && w.activeEmployees > 0 && ` Female share: ${pct(w.female, w.activeEmployees)}%.`}
      </p>
    </div>
  )
}
