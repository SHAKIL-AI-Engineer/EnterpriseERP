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
import type { MissingEntry } from "@/lib/services/attendance-api"

export interface FixPunchValues {
  /** HH:mm, for rows missing the In punch. */
  inTime: string
  /** HH:mm, for rows missing the Out punch. */
  outTime: string
  /** Out punch is on the day after the attendance date. */
  outNextDay: boolean
  remarks: string
}

const IN_PRESETS = ["07:00", "08:00", "09:00", "20:00"]
const OUT_PRESETS = [
  { time: "17:00", nextDay: false },
  { time: "18:00", nextDay: false },
  { time: "20:00", nextDay: false },
  { time: "08:00", nextDay: true },
]
const REASONS = ["Device failure", "Forgot to punch", "Card lost", "Field visit", "Official duty"]

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number)
  return h * 60 + m
}

/** Why a row can't take these times, or null when it can. */
export function fixProblem(row: MissingEntry, v: FixPunchValues): string | null {
  if (row.missingType === "InTime") {
    if (!v.inTime) return "In time is required"
    if (!row.outTime) return null
    const out = toMinutes(row.outTime) + (row.outNextDay ? 24 * 60 : 0)
    return toMinutes(v.inTime) < out ? null : `In must be before the out punch ${row.outTime}`
  }
  if (row.missingType === "OutTime") {
    if (!v.outTime) return "Out time is required"
    if (!row.inTime) return null
    const out = toMinutes(v.outTime) + (v.outNextDay ? 24 * 60 : 0)
    return out > toMinutes(row.inTime) ? null : `Out must be after the in punch ${row.inTime} (night shift: tick next day)`
  }
  return "Both punches are missing; use Manual Entry"
}

interface FixPunchDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rows: MissingEntry[]
  isSaving: boolean
  onSubmit: (values: FixPunchValues) => void
}

export function FixPunchDialog({ open, onOpenChange, rows, isSaving, onSubmit }: FixPunchDialogProps) {
  const missingIn = rows.filter((r) => r.missingType === "InTime")
  const missingOut = rows.filter((r) => r.missingType === "OutTime")
  const single = rows.length === 1 ? rows[0] : null

  // The parent remounts the dialog (via `key`) each time it opens, so state starts fresh.
  const [values, setValues] = React.useState<FixPunchValues>({
    inTime: "08:00",
    outTime: "17:00",
    outNextDay: false,
    remarks: "",
  })
  const set = <K extends keyof FixPunchValues>(key: K, value: FixPunchValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }))

  const problems = React.useMemo(
    () => rows.map((r) => ({ row: r, problem: fixProblem(r, values) })).filter((p) => p.problem),
    [rows, values],
  )

  const dates = Array.from(new Set(rows.map((r) => r.date))).sort()
  const dateLabel =
    dates.length === 0
      ? "—"
      : dates.length === 1
        ? format(parseISO(dates[0]), "EEE, dd MMM yyyy")
        : `${format(parseISO(dates[0]), "dd MMM")} – ${format(parseISO(dates[dates.length - 1]), "dd MMM yyyy")}`

  return (
    <Dialog open={open} onOpenChange={(next) => !isSaving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-[580px] gap-0 p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle className="text-lg font-semibold">Fix missing punch</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{dateLabel}</span>
            <span aria-hidden>·</span>
            <span>
              {rows.length} {rows.length === 1 ? "record" : "records"}
            </span>
            {missingIn.length > 0 && <span className="text-amber-700 dark:text-amber-400">· {missingIn.length} missing In</span>}
            {missingOut.length > 0 && <span className="text-amber-700 dark:text-amber-400">· {missingOut.length} missing Out</span>}
          </DialogDescription>
        </DialogHeader>

        <form
          id="fix-punch-form"
          className="px-6 py-5 space-y-5 max-h-[68vh] overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault()
            if (problems.length === 0) onSubmit(values)
          }}
        >
          {/* Selected records */}
          <div className="flex flex-wrap gap-1.5">
            {rows.slice(0, 6).map((r) => (
              <span key={`${r.employeeId}-${r.date}`} className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-xs">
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

          {/* Recorded punch for a single record */}
          {single && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">Recorded In</p>
                <p className={cn("font-semibold tabular-nums", !single.inTime && "text-red-600 dark:text-red-400")}>
                  {single.inTime ?? "Missing"}
                </p>
              </div>
              <div className="rounded-lg border px-3 py-2">
                <p className="text-xs text-muted-foreground">Recorded Out</p>
                <p className={cn("font-semibold tabular-nums", !single.outTime && "text-red-600 dark:text-red-400")}>
                  {single.outTime ? `${single.outTime}${single.outNextDay ? " (+1)" : ""}` : "Missing"}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-4 rounded-xl border bg-muted/20 p-4">
            {missingIn.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor="fp-in" className="flex items-center gap-1.5 text-sm font-medium">
                  <IconLogin2 className="size-4 text-muted-foreground" /> In time
                  {!single && <span className="font-normal text-muted-foreground">for {missingIn.length} missing In</span>}
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input id="fp-in" type="time" value={values.inTime} onChange={(e) => set("inTime", e.target.value)} className="h-9 w-36 tabular-nums" />
                  {IN_PRESETS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => set("inTime", t)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors",
                        values.inTime === t ? "border-primary bg-primary/10 text-primary" : "bg-background hover:bg-muted",
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {missingOut.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor="fp-out" className="flex items-center gap-1.5 text-sm font-medium">
                  <IconLogout2 className="size-4 text-muted-foreground" /> Out time
                  {!single && <span className="font-normal text-muted-foreground">for {missingOut.length} missing Out</span>}
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input id="fp-out" type="time" value={values.outTime} onChange={(e) => set("outTime", e.target.value)} className="h-9 w-36 tabular-nums" />
                  {OUT_PRESETS.map((p) => (
                    <button
                      key={`${p.time}-${p.nextDay}`}
                      type="button"
                      onClick={() => setValues((v) => ({ ...v, outTime: p.time, outNextDay: p.nextDay }))}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors",
                        values.outTime === p.time && values.outNextDay === p.nextDay
                          ? "border-primary bg-primary/10 text-primary"
                          : "bg-background hover:bg-muted",
                      )}
                    >
                      {p.time}
                      {p.nextDay ? " +1" : ""}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox checked={values.outNextDay} onCheckedChange={(c) => set("outNextDay", c === true)} />
                  Out is on the next day (night shift)
                </label>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Only the missing punch is filled in; the recorded punch is kept. Late, early-out and OT are recalculated from the shift.
            </p>
          </div>

          {/* Reason */}
          <div className="space-y-2">
            <Label htmlFor="fp-reason" className="text-sm font-medium">Reason</Label>
            <Input
              id="fp-reason"
              placeholder="Why was the punch missing?"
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
                  <p key={`${row.employeeId}-${row.date}`} className="tabular-nums">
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
          <Button type="submit" form="fix-punch-form" disabled={isSaving || problems.length > 0 || rows.length === 0}>
            {isSaving ? <IconLoader2 className="size-4 animate-spin" /> : <IconCheck className="size-4" />}
            {isSaving ? "Saving…" : `Fix ${rows.length}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
