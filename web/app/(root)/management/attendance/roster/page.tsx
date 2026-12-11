"use client"

import * as React from "react"
import { addDays, format, parseISO, startOfWeek } from "date-fns"
import { IconCalendarUser, IconChevronLeft, IconChevronRight, IconDeviceFloppy, IconWand } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { CompanySelect, useKitData } from "@/components/hr-kit/kit-data"
import { employeeColumns, KitTable, type KitColumn } from "@/components/hr-kit/kit-table"
import { DateField, FormRow, KitHeader, KitPage, SampleBadge, Section, StatCards } from "@/components/hr-kit/kit-ui"
import { hrKitApi, KIT_SHIFTS, type KitEmployee, type RosterAssignment } from "@/lib/services/hr-kit"
import { cn } from "@/lib/utils"

type Shift = (typeof KIT_SHIFTS)[number]

const SHIFT_STYLE: Record<string, string> = {
  General: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
  Day: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
  Night: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300",
  Off: "bg-muted text-muted-foreground",
}

const SHIFT_TIME: Record<string, string> = { General: "08–17", Day: "08–20", Night: "20–08", Off: "Off" }

export default function RosterPage() {
  const [companyId, setCompanyId] = React.useState("")
  const [weekStart, setWeekStart] = React.useState(() => format(startOfWeek(new Date(), { weekStartsOn: 6 }), "yyyy-MM-dd"))
  const [span, setSpan] = React.useState(7)
  const [edits, setEdits] = React.useState<Record<string, Shift>>({})
  const [selected, setSelected] = React.useState<Set<string>>(() => new Set())
  const [bulkShift, setBulkShift] = React.useState<Shift>("Day")
  const [saving, setSaving] = React.useState(false)

  const employees = useKitData(() => hrKitApi.searchEmployees({ companyId }), companyId, [] as KitEmployee[])
  const roster = useKitData(() => hrKitApi.getRoster(weekStart, span, { companyId }), `${companyId}|${weekStart}|${span}`, [] as RosterAssignment[])

  const days = React.useMemo(() => Array.from({ length: span }, (_, i) => format(addDays(parseISO(weekStart), i), "yyyy-MM-dd")), [weekStart, span])

  const base = React.useMemo(() => {
    const m = new Map<string, string>()
    for (const a of roster.data) m.set(`${a.employeeEntityId}|${a.date}`, a.shift)
    return m
  }, [roster.data])

  const shiftOf = (emp: string, date: string) => edits[`${emp}|${date}`] ?? base.get(`${emp}|${date}`) ?? "General"
  const setShift = (emp: string, date: string, shift: Shift) => setEdits((prev) => ({ ...prev, [`${emp}|${date}`]: shift }))

  const moveWeek = (dir: number) => {
    setWeekStart((w) => format(addDays(parseISO(w), dir * span), "yyyy-MM-dd"))
    setEdits({})
  }

  const applyBulk = () => {
    if (!selected.size) return toast.error("Select employees first")
    setEdits((prev) => {
      const next = { ...prev }
      for (const emp of selected) for (const d of days) next[`${emp}|${d}`] = bulkShift
      return next
    })
    toast.success(`${bulkShift} assigned to ${selected.size} employees for ${span} days`)
    setSelected(new Set())
  }

  const save = async () => {
    setSaving(true)
    try {
      const cells = Object.entries(edits).map(([k, shift]) => {
        const [employeeEntityId, date] = k.split("|")
        return { employeeEntityId, date, shift }
      })
      await hrKitApi.saveRoster(companyId || undefined, cells)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Request failed")
      return
    } finally {
      setSaving(false)
    }
    toast.success(`Roster saved · ${Object.keys(edits).length} changes`)
    roster.setData((list) => {
      const map = new Map(list.map((a) => [`${a.employeeEntityId}|${a.date}`, a]))
      for (const [k, shift] of Object.entries(edits)) {
        const [employeeEntityId, date] = k.split("|")
        map.set(k, { employeeEntityId, date, shift })
      }
      return [...map.values()]
    })
    setEdits({})
  }

  const counts = React.useMemo(() => {
    const c: Record<string, number> = { General: 0, Day: 0, Night: 0, Off: 0 }
    const today = days[0]
    for (const e of employees.data) c[shiftOf(e.entityId, today)] = (c[shiftOf(e.entityId, today)] ?? 0) + 1
    return c
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employees.data, days, base, edits])

  const columns: KitColumn<KitEmployee>[] = [
    ...employeeColumns<KitEmployee>((e) => e).filter((c) => c.key !== "sl"),
    ...days.map<KitColumn<KitEmployee>>((d) => ({
      key: d,
      header: (
        <div className="flex flex-col items-center leading-tight">
          <span>{format(parseISO(d), "EEE")}</span>
          <span className="text-[10px] font-normal text-muted-foreground">{format(parseISO(d), "dd MMM")}</span>
        </div>
      ),
      exportHeader: d,
      align: "center",
      className: "px-1",
      value: (e) => shiftOf(e.entityId, d),
      cell: (e) => {
        const s = shiftOf(e.entityId, d)
        const changed = `${e.entityId}|${d}` in edits
        return (
          <select
            aria-label={`Shift for ${e.nameEn} on ${d}`}
            value={s}
            onClick={(ev) => ev.stopPropagation()}
            onChange={(ev) => setShift(e.entityId, d, ev.target.value as Shift)}
            title={SHIFT_TIME[s]}
            className={cn(
              "h-7 w-[74px] cursor-pointer rounded-md border-0 px-1.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
              SHIFT_STYLE[s],
              changed && "ring-2 ring-primary",
            )}
          >
            {KIT_SHIFTS.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        )
      },
    })),
  ]

  const dirty = Object.keys(edits).length

  return (
    <KitPage>
      <KitHeader
        icon={IconCalendarUser}
        title="Roster"
        description="Plan shifts per employee and day. Click a cell to change it, or select rows to assign in bulk."
        badge={<SampleBadge />}
        actions={
          <Button size="sm" onClick={save} disabled={!dirty || saving}>
            <IconDeviceFloppy className="size-4" />
            {saving ? "Saving…" : dirty ? `Save ${dirty} changes` : "Saved"}
          </Button>
        }
      />
      <Section title="Period & bulk assign">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <FormRow label="Company">
            <CompanySelect value={companyId} onChange={setCompanyId} />
          </FormRow>
          <FormRow label="Start date">
            <div className="flex gap-1">
              <Button variant="outline" size="icon" className="size-9 shrink-0" onClick={() => moveWeek(-1)} aria-label="Previous period">
                <IconChevronLeft className="size-4" />
              </Button>
              <DateField value={weekStart} onChange={(v) => v && setWeekStart(v)} />
              <Button variant="outline" size="icon" className="size-9 shrink-0" onClick={() => moveWeek(1)} aria-label="Next period">
                <IconChevronRight className="size-4" />
              </Button>
            </div>
          </FormRow>
          <FormRow label="Days">
            <NativeSelect value={String(span)} onChange={(e) => setSpan(Number(e.target.value))} className="h-9 w-full">
              <option value="7">7 days</option>
              <option value="14">14 days</option>
            </NativeSelect>
          </FormRow>
          <FormRow label={`Assign to selected (${selected.size})`}>
            <NativeSelect value={bulkShift} onChange={(e) => setBulkShift(e.target.value as Shift)} className="h-9 w-full">
              {KIT_SHIFTS.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </NativeSelect>
          </FormRow>
          <Button variant="secondary" onClick={applyBulk} disabled={!selected.size}>
            <IconWand className="size-4" />
            Apply to period
          </Button>
        </div>
      </Section>
      <StatCards
        loading={employees.loading}
        items={KIT_SHIFTS.map((s) => ({
          key: s,
          label: `${s} · ${format(parseISO(days[0]), "dd MMM")}`,
          value: counts[s] ?? 0,
          hint: SHIFT_TIME[s],
          tone: s === "General" ? "green" : s === "Day" ? "blue" : s === "Night" ? "violet" : "default",
        }))}
      />
      <KitTable
        title="Shift plan"
        icon={IconCalendarUser}
        rows={employees.data}
        columns={columns}
        getRowId={(e) => e.entityId}
        loading={employees.loading || roster.loading}
        exportName={`roster-${weekStart}`}
        printTitle={`Roster — ${format(parseISO(days[0]), "dd MMM")} to ${format(parseISO(days[days.length - 1]), "dd MMM yyyy")}`}
        printLandscape
        selection={{ selected, onChange: setSelected }}
      />
    </KitPage>
  )
}
