"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { IconCalendarMonth } from "@tabler/icons-react"
import { defaultKitQuery, KitFilter, monthOf, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { KitHeader, KitPage, SampleBadge, StatCards, sumBy } from "@/components/hr-kit/kit-ui"
import { hrKitApi, type DayCode, type HrKitQuery, type MonthlyAttendanceRow } from "@/lib/services/hr-kit"
import { cn } from "@/lib/utils"

const CODE_STYLE: Record<DayCode, string> = {
  P: "text-emerald-700 dark:text-emerald-400",
  L: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  A: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300",
  W: "text-muted-foreground",
  H: "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  LV: "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
  E: "bg-orange-100 text-orange-700",
  M: "bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300",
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
]

export default function MonthlyAttendanceSheetPage() {
  const [query, setQuery] = React.useState<HrKitQuery>(() => defaultKitQuery("month"))
  const [showTimes, setShowTimes] = React.useState(false)
  const month = monthOf(query)
  const { data, loading } = useKitData(() => hrKitApi.getMonthlyAttendance(month, query), JSON.stringify(query), [] as MonthlyAttendanceRow[])

  const days = data[0]?.days ?? []

  const columns: KitColumn<MonthlyAttendanceRow>[] = [
    ...employeeColumns<MonthlyAttendanceRow>((r) => r.employee),
    ...days.map<KitColumn<MonthlyAttendanceRow>>((d, i) => ({
      key: `d${i}`,
      header: (
        <div className="flex flex-col items-center leading-tight">
          <span>{i + 1}</span>
          <span className="text-[10px] font-normal text-muted-foreground">{format(parseISO(d.date), "EEEEE")}</span>
        </div>
      ),
      exportHeader: String(i + 1),
      align: "center",
      className: "px-1",
      value: (r) => r.days[i]?.code,
      cell: (r) => {
        const c = r.days[i]
        if (!c) return null
        return (
          <span
            title={c.inTime ? `${c.inTime} – ${c.outTime}` : undefined}
            className={cn("inline-flex min-w-7 flex-col items-center rounded px-1 text-xs font-semibold", CODE_STYLE[c.code])}
          >
            {c.code}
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
    })),
    { key: "present", header: "P", align: "right", cell: (r) => r.present + r.late, value: (r) => r.present + r.late, total: (rows) => sumBy(rows, (r) => r.present + r.late) },
    { key: "late", header: "Late", align: "right", cell: (r) => r.late, value: (r) => r.late, total: (rows) => sumBy(rows, (r) => r.late) },
    { key: "absent", header: "A", align: "right", cell: (r) => r.absent, value: (r) => r.absent, total: (rows) => sumBy(rows, (r) => r.absent) },
    { key: "leave", header: "LV", align: "right", cell: (r) => r.leave, value: (r) => r.leave, total: (rows) => sumBy(rows, (r) => r.leave) },
    { key: "off", header: "W/H", align: "right", cell: (r) => r.weekend + r.holiday, value: (r) => r.weekend + r.holiday },
    { key: "ot", header: "OT h", align: "right", cell: (r) => r.otHours, value: (r) => r.otHours, total: (rows) => sumBy(rows, (r) => r.otHours) },
  ]

  const totalWorking = sumBy(data, (r) => r.present + r.late + r.absent + r.leave)
  const attendanceRate = totalWorking ? Math.round((sumBy(data, (r) => r.present + r.late) / totalWorking) * 1000) / 10 : 0

  return (
    <KitPage>
      <KitHeader
        icon={IconCalendarMonth}
        title="Monthly Attendance Sheet"
        description={`Day-by-day attendance for ${format(parseISO(`${month}-01`), "MMMM yyyy")}.`}
        badge={<SampleBadge />}
      />
      <KitFilter mode="month" value={query} onChange={setQuery} isLoading={loading} />
      <StatCards
        loading={loading}
        items={[
          { key: "emp", label: "Employees", value: data.length },
          { key: "rate", label: "Attendance rate", value: `${attendanceRate}%`, tone: "green" },
          { key: "late", label: "Late days", value: sumBy(data, (r) => r.late), tone: "amber" },
          { key: "absent", label: "Absent days", value: sumBy(data, (r) => r.absent), tone: "red" },
        ]}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {LEGEND.map(([code, label]) => (
          <span key={code} className="inline-flex items-center gap-1.5">
            <span className={cn("inline-flex min-w-7 justify-center rounded px-1 font-semibold", CODE_STYLE[code])}>{code}</span>
            {label}
          </span>
        ))}
        <label className="ml-auto inline-flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={showTimes} onChange={(e) => setShowTimes(e.target.checked)} className="accent-primary" />
          Show in/out times
        </label>
      </div>
      <KitTable
        title="Attendance sheet"
        icon={IconCalendarMonth}
        rows={data}
        columns={columns}
        getRowId={(r) => r.employee.entityId}
        loading={loading}
        exportName={`monthly-attendance-${month}`}
        printTitle={`Monthly Attendance Sheet — ${format(parseISO(`${month}-01`), "MMMM yyyy")}`}
        printLandscape
      />
    </KitPage>
  )
}
