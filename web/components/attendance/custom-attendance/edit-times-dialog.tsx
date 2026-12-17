"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { IconAlertTriangle, IconCheck, IconLoader2, IconLogin2, IconLogout2 } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import type { CustomAttendanceRow } from "@/lib/services/attendance-api"

export type ChangeMode = "both" | "in" | "out"

export interface EditTimesValues {
  mode: ChangeMode
  /** HH:mm */
  inTime: string
  /** HH:mm */
  outTime: string
  /** Out punch is on the day after the attendance date. */
  outNextDay: boolean
  remarks: string
}

const MODES: { value: ChangeMode; label: string; hint: string }[] = [
  { value: "both", label: "In & Out", hint: "Replace both punches." },
  { value: "in", label: "In only", hint: "Replace the In punch; the recorded Out is kept." },
  { value: "out", label: "Out only", hint: "Replace the Out punch; the recorded In is kept." },
]

const PRESETS = [
  { label: "08:00 – 17:00", inTime: "08:00", outTime: "17:00", nextDay: false },
  { label: "08:00 – 19:00", inTime: "08:00", outTime: "19:00", nextDay: false },
  { label: "08:00 – 20:00", inTime: "08:00", outTime: "20:00", nextDay: false },
  { label: "20:00 – 08:00 (night)", inTime: "20:00", outTime: "08:00", nextDay: true },
]

const REASONS = ["Device failure", "Wrong punch", "Shift change", "Official duty", "Management approval"]

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return h * 60 + m
}

/** In and out minutes (from the attendance day's midnight) a row would end up with, or null when a side is unknown. */
function resulting(row: CustomAttendanceRow, v: EditTimesValues) {
  const inTime = v.mode === "out" ? row.inTime : v.inTime
  const outTime = v.mode === "in" ? row.outTime : v.outTime
  const outNextDay = v.mode === "in" ? row.outNextDay : v.outNextDay
  if (!inTime || !outTime) return null
  return { in: toMinutes(inTime), out: toMinutes(outTime) + (outNextDay ? 24 * 60 : 0) }
}

/** Why a row can't take these times, or null when it can. */
export function editProblem(row: CustomAttendanceRow, v: EditTimesValues): string | null {
  if (v.mode !== "out" && !v.inTime) return "In time is required"
  if (v.mode !== "in" && !v.outTime) return "Out time is required"
  const span = resulting(row, v)
  if (!span) return null
  if (span.out <= span.in) return "Out must be after In (night shift: tick next day)"
  if (span.out - span.in > 24 * 60) return "In to Out is more than 24 hours"
  return null
}

interface EditTimesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rows: CustomAttendanceRow[]
  isSaving: boolean
  onSubmit: (values: EditTimesValues) => void
}

export function EditTimesDialog({ open, onOpenChange, rows, isSaving, onSubmit }: EditTimesDialogProps) {
  const single = rows.length === 1 ? rows[0] : null

  // The parent remounts the dialog (via `key`) each time it opens, so state starts fresh.
  // A single record starts from its recorded times.
  const [values, setValues] = React.useState<EditTimesValues>(() => ({
    mode: "both",
    inTime: single?.inTime ?? "08:00",
    outTime: single?.outTime ?? "17:00",
    outNextDay: single?.outNextDay ?? false,
    remarks: "",
  }))
  const set = <K extends keyof EditTimesValues>(key: K, value: EditTimesValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }))

  const problems = React.useMemo(
    () => rows.map((r) => ({ row: r, problem: editProblem(r, values) })).filter((p) => p.problem),
    [rows, values],
  )

  const duration = React.useMemo(() => {
    if (!single || problems.length) return null
    const span = resulting(single, values)
    if (!span) return null
    const minutes = span.out - span.in
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
  }, [single, values, problems.length])

  const dates = Array.from(new Set(rows.map((r) => r.date))).sort()
  const dateLabel =
    dates.length === 0
      ? "—"
      : dates.length === 1
        ? format(parseISO(dates[0]), "EEE, dd MMM yyyy")
        : `${format(parseISO(dates[0]), "dd MMM")} – ${format(parseISO(dates[dates.length - 1]), "dd MMM yyyy")}`

  const showIn = values.mode !== "out"
  const showOut = values.mode !== "in"

  return (
    <Dialog open={open} onOpenChange={(next) => !isSaving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-[580px] gap-0 p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle className="text-lg font-semibold">Edit attendance time</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{dateLabel}</span>
            <span aria-hidden>·</span>
            <span>
              {rows.length} {rows.length === 1 ? "record" : "records"}
            </span>
          </DialogDescription>
        </DialogHeader>

        <form
          id="edit-times-form"
          className="px-6 py-5 space-y-5 max-h-[68vh] overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault()
            if (problems.length === 0) onSubmit(values)
          }}
        >
          {/* Selected records */}
          <div className="flex flex-wrap gap-1.5">
            {rows.slice(0, 6).map((r) => (
              <span key={r.attendanceId} className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-xs">
                <span className="font-medium tabular-nums">{r.employeeId}</span>
                <span className="text-muted-foreground truncate max-w-[140px]">{r.employeeName}</span>
                {dates.length > 1 && <span className="text-muted-foreground tabular-nums">· {format(parseISO(r.date), "dd MMM")}</span>}
              </span>
            ))}
            {rows.length > 6 && (
              <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                +{rows.length - 6} more
              </span>
            )}
          </div>

          {/* Recorded times for a single record */}
          {single && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">Recorded In</p>
                <p className="font-semibold tabular-nums">{single.inTime ?? "—"}</p>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">Recorded Out</p>
                <p className="font-semibold tabular-nums">
                  {single.outTime ? `${single.outTime}${single.outNextDay ? " (+1)" : ""}` : "—"}
                </p>
              </div>
            </div>
          )}

          {/* What to change */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Change</Label>
            <div className="grid grid-cols-3 gap-2" role="radiogroup">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={values.mode === m.value}
                  onClick={() => set("mode", m.value)}
                  className={cn(
                    "h-9 rounded-lg border text-sm font-medium transition-colors",
                    values.mode === m.value ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{MODES.find((m) => m.value === values.mode)?.hint}</p>
          </div>

          <div className="space-y-4 rounded-xl border bg-muted/20 p-4">
            {values.mode === "both" && (
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => {
                  const active = values.inTime === p.inTime && values.outTime === p.outTime && values.outNextDay === p.nextDay
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setValues((v) => ({ ...v, inTime: p.inTime, outTime: p.outTime, outNextDay: p.nextDay }))}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors",
                        active ? "border-primary bg-primary/10 text-primary" : "bg-background hover:bg-muted",
                      )}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {showIn && (
                <div className="space-y-2">
                  <Label htmlFor="et-in" className="flex items-center gap-1.5 text-sm font-medium">
                    <IconLogin2 className="size-4 text-muted-foreground" /> In time
                  </Label>
                  <Input id="et-in" type="time" value={values.inTime} onChange={(e) => set("inTime", e.target.value)} className="h-9 tabular-nums" />
                </div>
              )}
              {showOut && (
                <div className="space-y-2">
                  <Label htmlFor="et-out" className="flex items-center gap-1.5 text-sm font-medium">
                    <IconLogout2 className="size-4 text-muted-foreground" /> Out time
                  </Label>
                  <Input id="et-out" type="time" value={values.outTime} onChange={(e) => set("outTime", e.target.value)} className="h-9 tabular-nums" />
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox checked={values.outNextDay} onCheckedChange={(c) => set("outNextDay", c === true)} />
                    Out is on the next day (night shift)
                  </label>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              {duration ? `Total ${duration} · ` : ""}Late, early-out, working hours and OT are recalculated from the shift.
            </p>
          </div>

          {/* Reason */}
          <div className="space-y-2">
            <Label htmlFor="et-reason" className="text-sm font-medium">Reason</Label>
            <Input
              id="et-reason"
              placeholder="Why are the times being changed?"
              maxLength={250}
              value={values.remarks}
              onChange={(e) => set("remarks", e.target.value)}
              className="h-10"
            />
            <div className="flex flex-wrap gap-1.5">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => set("remarks", r)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs transition-colors",
                    values.remarks === r ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {problems.length > 0 && (
            <div className="flex gap-2 rounded-lg border border-red-300/60 bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-500/10 dark:text-red-300">
              <IconAlertTriangle className="size-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-medium">
                  {problems.length} {problems.length === 1 ? "record doesn't" : "records don't"} fit these times:
                </p>
                {problems.slice(0, 4).map(({ row, problem }) => (
                  <p key={row.attendanceId} className="tabular-nums">
                    {row.employeeId} · {format(parseISO(row.date), "dd MMM")}: {problem}
                  </p>
                ))}
                {problems.length > 4 && <p>…and {problems.length - 4} more</p>}
              </div>
            </div>
          )}
        </form>

        <DialogFooter className="px-6 py-4 border-t bg-muted/20">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-times-form" disabled={isSaving || problems.length > 0 || rows.length === 0}>
            {isSaving ? <IconLoader2 className="size-4 animate-spin" /> : <IconCheck className="size-4" />}
            {isSaving ? "Saving…" : `Update ${rows.length}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
