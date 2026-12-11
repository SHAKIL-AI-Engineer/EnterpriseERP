"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { IconClockExclamation } from "@tabler/icons-react"
import { defaultKitQuery, KitFilter, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { fmtDate, KitHeader, KitPage, Pill, SampleBadge, Section, StatCards } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type HrKitQuery, type LateEarlyRecord } from "@/lib/services/hr-kit"
import { cn } from "@/lib/utils"

type View = "all" | "late" | "early" | "both"

function Bars({ items, tone }: { items: { label: string; value: number; sub?: string }[]; tone: "amber" | "orange" }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  if (!items.length) return <p className="py-6 text-center text-xs text-muted-foreground">No data</p>
  return (
    <div className="space-y-2.5">
      {items.map((i) => (
        <div key={i.label} className="space-y-1">
          <div className="flex justify-between gap-2 text-xs">
            <span className="truncate">{i.label}</span>
            <span className="tabular-nums text-muted-foreground">{i.sub ?? i.value}</span>
          </div>
          <div className="h-2 rounded-full bg-muted">
            <div
              className={cn("h-2 rounded-full", tone === "amber" ? "bg-amber-500" : "bg-orange-500")}
              style={{ width: `${(i.value / max) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function LateEarlyDashboardPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("range"))
  const [view, setView] = React.useState<View>("all")
  const { data, loading } = useKitData(() => hrKitApi.getLateEarly(query), JSON.stringify(query), [] as LateEarlyRecord[])

  const stats = React.useMemo(() => {
    const late = data.filter((r) => r.lateMinutes > 0)
    const early = data.filter((r) => r.earlyMinutes > 0)
    const both = data.filter((r) => r.lateMinutes > 0 && r.earlyMinutes > 0)
    const byDept = new Map<string, { late: number; early: number }>()
    const byEmp = new Map<string, { name: string; count: number; minutes: number }>()
    const byDay = new Map<string, { late: number; early: number }>()
    for (const r of data) {
      const d = byDept.get(r.employee.department) ?? { late: 0, early: 0 }
      if (r.lateMinutes) d.late++
      if (r.earlyMinutes) d.early++
      byDept.set(r.employee.department, d)
      const e = byEmp.get(r.employee.entityId) ?? { name: `${r.employee.nameEn} (${r.employee.employeeId})`, count: 0, minutes: 0 }
      e.count++
      e.minutes += r.lateMinutes + r.earlyMinutes
      byEmp.set(r.employee.entityId, e)
      const day = byDay.get(r.date) ?? { late: 0, early: 0 }
      if (r.lateMinutes) day.late++
      if (r.earlyMinutes) day.early++
      byDay.set(r.date, day)
    }
    return {
      late,
      early,
      both,
      lateMinutes: late.reduce((s, r) => s + r.lateMinutes, 0),
      earlyMinutes: early.reduce((s, r) => s + r.earlyMinutes, 0),
      repeat: [...byEmp.values()].filter((e) => e.count >= 3).length,
      byDept: [...byDept.entries()].sort((a, b) => b[1].late + b[1].early - (a[1].late + a[1].early)),
      topEmp: [...byEmp.values()].sort((a, b) => b.count - a.count).slice(0, 6),
      byDay: [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])),
    }
  }, [data])

  const rows = view === "late" ? stats.late : view === "early" ? stats.early : view === "both" ? stats.both : data
  const dayMax = Math.max(1, ...stats.byDay.map(([, v]) => v.late + v.early))

  const columns: KitColumn<LateEarlyRecord>[] = [
    ...employeeColumns<LateEarlyRecord>((r) => r.employee),
    { key: "date", header: "Date", cell: (r) => fmtDate(r.date), value: (r) => r.date },
    { key: "in", header: "In", cell: (r) => r.inTime, value: (r) => r.inTime, className: "tabular-nums" },
    { key: "out", header: "Out", cell: (r) => r.outTime, value: (r) => r.outTime, className: "tabular-nums" },
    {
      key: "late",
      header: "Late (min)",
      align: "right",
      cell: (r) => (r.lateMinutes ? <Pill tone="amber">{r.lateMinutes}</Pill> : "—"),
      value: (r) => r.lateMinutes,
    },
    {
      key: "early",
      header: "Early (min)",
      align: "right",
      cell: (r) => (r.earlyMinutes ? <Pill tone="red">{r.earlyMinutes}</Pill> : "—"),
      value: (r) => r.earlyMinutes,
    },
    { key: "reason", header: "Reason", cell: (r) => r.reason || "—", value: (r) => r.reason ?? "", className: "hidden xl:table-cell" },
  ]

  return (
    <KitPage>
      <KitHeader
        icon={IconClockExclamation}
        title="Late Attendance & Early Departure"
        description="Who came late or left early, by department, day and employee."
        badge={<SampleBadge />}
      />
      <KitFilter mode="range" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        active={view}
        onSelect={(k) => setView(k as View)}
        items={[
          { key: "all", label: "All incidents", value: data.length, hint: `${stats.repeat} employees with 3+ incidents` },
          { key: "late", label: "Late arrivals", value: stats.late.length, tone: "amber", hint: `${stats.lateMinutes.toLocaleString()} min in total` },
          { key: "early", label: "Early departures", value: stats.early.length, tone: "red", hint: `${stats.earlyMinutes.toLocaleString()} min in total` },
          { key: "both", label: "Late and early", value: stats.both.length, tone: "violet" },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Daily trend" className="lg:col-span-2">
          {stats.byDay.length ? (
            <div className="flex h-44 items-end gap-1 overflow-x-auto">
              {stats.byDay.map(([day, v]) => (
                <div key={day} className="flex min-w-5 flex-1 flex-col items-center gap-1" title={`${fmtDate(day)} · late ${v.late}, early ${v.early}`}>
                  <div className="flex w-full flex-1 flex-col justify-end">
                    <div className="w-full rounded-t bg-orange-500/80" style={{ height: `${(v.early / dayMax) * 100}%` }} />
                    <div className="w-full bg-amber-400" style={{ height: `${(v.late / dayMax) * 100}%` }} />
                  </div>
                  <span className="text-[10px] text-muted-foreground">{format(parseISO(day), "d")}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-12 text-center text-xs text-muted-foreground">{loading ? "Loading…" : "No incidents in this range"}</p>
          )}
          <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-amber-400" />Late</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-orange-500/80" />Early</span>
          </div>
        </Section>
        <Section title="Most frequent">
          <Bars tone="orange" items={stats.topEmp.map((e) => ({ label: e.name, value: e.count, sub: `${e.count}× · ${e.minutes} min` }))} />
        </Section>
      </div>

      <Section title="By department">
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {stats.byDept.map(([dept, v]) => (
            <div key={dept} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-medium">{dept}</span>
                <span className="text-muted-foreground tabular-nums">late {v.late} · early {v.early}</span>
              </div>
              <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                <div className="bg-amber-400" style={{ width: `${(v.late / Math.max(1, data.length)) * 300}%` }} />
                <div className="bg-orange-500/80" style={{ width: `${(v.early / Math.max(1, data.length)) * 300}%` }} />
              </div>
            </div>
          ))}
        </div>
      </Section>

      <KitTable
        title="Incidents"
        icon={IconClockExclamation}
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        loading={loading}
        exportName={`late-early-${query.fromDate}-${query.toDate}`}
        printTitle={`Late Attendance & Early Departure — ${fmtDate(query.fromDate)} to ${fmtDate(query.toDate)}`}
      />
    </KitPage>
  )
}
