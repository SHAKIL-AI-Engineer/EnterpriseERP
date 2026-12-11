"use client"

import * as React from "react"
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns"
import {
  IconAlertTriangle,
  IconCalendarEvent,
  IconCheck,
  IconLoader2,
  IconLogin2,
  IconLogout2,
} from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { DatePicker } from "@/components/ui/date-picker"
import { DateTimePicker } from "@/components/ui/datetime-picker"
import type { ManualEntryRosterRow, ManualEntryStatus } from "@/lib/services/attendance-api"

export interface RecordAttendanceValues {
  /** Attendance date, yyyy-MM-dd. The in time is on this date. */
  date: string
  status: ManualEntryStatus
  /** HH:mm */
  inTime: string
  /** yyyy-MM-dd — the attendance date or the next day. */
  outDate: string
  /** HH:mm, empty when not known */
  outTime: string
  remarks: string
}

const STATUS_OPTIONS: { value: ManualEntryStatus; label: string; hint: string }[] = [
  { value: "Present", label: "Present", hint: "Enter in/out date and time. Late, early-out and OT are calculated from the shift." },
  { value: "Absent", label: "Absent", hint: "Clears any times and marks the day absent." },
  { value: "Leave", label: "Leave", hint: "Paid leave. Times are cleared." },
  { value: "LeaveWithoutPay", label: "Leave w/o pay", hint: "Unpaid leave. Times are cleared." },
]

const TIME_PRESETS = [
  { label: "08:00 – 17:00", inTime: "08:00", outTime: "17:00", nextDay: false },
  { label: "09:00 – 18:00", inTime: "09:00", outTime: "18:00", nextDay: false },
  { label: "08:00 – 20:00", inTime: "08:00", outTime: "20:00", nextDay: false },
  { label: "20:00 – 08:00 (night)", inTime: "20:00", outTime: "08:00", nextDay: true },
]

const REASONS = ["Device failure", "Forgot to punch", "Card lost", "Field visit", "Official duty"]

function shiftDate(value: string, days: number) {
  return format(addDays(parseISO(value), days), "yyyy-MM-dd")
}

/** yyyy-MM-dd + HH:mm → local Date (for the date-time picker). */
function toDateTime(day: string, time: string): Date | undefined {
  if (!day || !time) return undefined
  const [h, m] = time.split(":").map(Number)
  const d = parseISO(day)
  d.setHours(h, m, 0, 0)
  return d
}

function prettyDate(value: string, pattern = "EEE, dd MMM yyyy") {
  return value ? format(parseISO(value), pattern) : "—"
}

/** Minutes between in (on `date`) and out (on `outDate`). */
function spanMinutes(v: RecordAttendanceValues) {
  const [ih, im] = v.inTime.split(":").map(Number)
  const [oh, om] = v.outTime.split(":").map(Number)
  const dayOffset = differenceInCalendarDays(parseISO(v.outDate), parseISO(v.date))
  return dayOffset * 24 * 60 + (oh * 60 + om) - (ih * 60 + im)
}

interface RecordAttendanceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Date the roster was loaded for (yyyy-MM-dd); the dialog starts on it. */
  date: string
  employees: ManualEntryRosterRow[]
  isSaving: boolean
  onSubmit: (values: RecordAttendanceValues) => void
}

export function RecordAttendanceDialog({
  open,
  onOpenChange,
  date,
  employees,
  isSaving,
  onSubmit,
}: RecordAttendanceDialogProps) {
  // The parent remounts this dialog (via `key`) each time it opens, so state starts fresh.
  // A single employee with saved times starts from them.
  const [values, setValues] = React.useState<RecordAttendanceValues>(() => {
    const start = date || format(new Date(), "yyyy-MM-dd")
    const only = employees.length === 1 ? employees[0] : null
    if (only?.inTime) {
      return {
        date: start,
        status: "Present",
        inTime: only.inTime,
        outDate: only.outNextDay ? shiftDate(start, 1) : start,
        outTime: only.outTime ?? "",
        remarks: "",
      }
    }
    return { date: start, status: "Present", inTime: "08:00", outDate: start, outTime: "17:00", remarks: "" }
  })

  const set = <K extends keyof RecordAttendanceValues>(key: K, value: RecordAttendanceValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }))

  // Moving the attendance date keeps the out date on the same day / next day.
  const changeDate = (next: string) => {
    if (!next) return
    setValues((v) => {
      const offset = differenceInCalendarDays(parseISO(v.outDate), parseISO(v.date)) === 1 ? 1 : 0
      return { ...v, date: next, outDate: shiftDate(next, offset) }
    })
  }

  const isPresent = values.status === "Present"
  const nextDay = shiftDate(values.date, 1)
  const isRosterDate = values.date === date
  const overwriteCount = isRosterDate ? employees.filter((e) => e.attendanceId).length : 0

  const error = React.useMemo(() => {
    if (!values.date) return "Select the attendance date."
    if (!isPresent) return null
    if (!values.inTime) return "In time is required."
    if (values.outTime) {
      if (values.outDate !== values.date && values.outDate !== nextDay) {
        return "Out date must be the attendance date or the next day."
      }
      if (spanMinutes(values) <= 0) {
        return "Out must be after in. For a night shift, set the out date to the next day."
      }
    }
    return null
  }, [isPresent, values, nextDay])

  const duration = React.useMemo(() => {
    if (!isPresent || !values.inTime || !values.outTime || error) return null
    const minutes = spanMinutes(values)
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
  }, [isPresent, values, error])

  return (
    <Dialog open={open} onOpenChange={(next) => !isSaving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-[580px] gap-0 p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle className="text-lg font-semibold">Record attendance</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <IconCalendarEvent className="size-4" />
              {prettyDate(values.date)}
            </span>
            <span aria-hidden>·</span>
            <span>
              {employees.length} {employees.length === 1 ? "employee" : "employees"}
            </span>
          </DialogDescription>
        </DialogHeader>

        <form
          id="record-attendance-form"
          className="px-6 py-5 space-y-5 max-h-[68vh] overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault()
            if (!error) onSubmit(values)
          }}
        >
          {/* Selected employees */}
          <div className="flex flex-wrap gap-1.5">
            {employees.slice(0, 6).map((emp) => (
              <span
                key={emp.employeeEntityId}
                className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-xs"
              >
                <span className="font-medium tabular-nums">{emp.employeeId}</span>
                <span className="text-muted-foreground truncate max-w-[140px]">{emp.employeeName}</span>
              </span>
            ))}
            {employees.length > 6 && (
              <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                +{employees.length - 6} more
              </span>
            )}
          </div>

          {/* Attendance date */}
          <div className="space-y-1.5">
            <Label htmlFor="me-date" className="text-sm font-medium">Attendance date</Label>
            <DatePicker
              variant="input"
              date={values.date ? parseISO(values.date) : undefined}
              setDate={(d) => d && changeDate(format(d, "yyyy-MM-dd"))}
              placeholder="dd/mm/yyyy"
              toYear={new Date().getFullYear() + 1}
              className="sm:w-64"
            />
          </div>

          {/* Status */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Status</Label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={values.status === opt.value}
                  onClick={() => set("status", opt.value)}
                  className={cn(
                    "h-9 rounded-lg border text-sm font-medium transition-colors",
                    values.status === opt.value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background hover:bg-muted"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {STATUS_OPTIONS.find((o) => o.value === values.status)?.hint}
            </p>
          </div>

          {/* In / out date and time */}
          {isPresent && (
            <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
              <div className="flex flex-wrap gap-1.5">
                {TIME_PRESETS.map((p) => {
                  const presetOut = p.nextDay ? nextDay : values.date
                  const active =
                    values.inTime === p.inTime && values.outTime === p.outTime && values.outDate === presetOut
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setValues((v) => ({
                          ...v,
                          inTime: p.inTime,
                          outTime: p.outTime,
                          outDate: p.nextDay ? shiftDate(v.date, 1) : v.date,
                        }))
                      }
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors",
                        active ? "border-primary bg-primary/10 text-primary" : "bg-background hover:bg-muted"
                      )}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5 text-sm font-medium">
                    <IconLogin2 className="size-4 text-muted-foreground" /> In Time
                  </Label>
                  <DateTimePicker
                    date={toDateTime(values.date, values.inTime)}
                    setDate={(d) => {
                      if (!d) return set("inTime", "")
                      changeDate(format(d, "yyyy-MM-dd"))
                      set("inTime", format(d, "HH:mm"))
                    }}
                    attendanceDate={values.date}
                    placeholder="dd/mm/yyyy hh:mm am"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5 text-sm font-medium">
                    <IconLogout2 className="size-4 text-muted-foreground" /> Out Time
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <DateTimePicker
                    date={values.outTime ? toDateTime(values.outDate, values.outTime) : undefined}
                    setDate={(d) => {
                      if (!d) return set("outTime", "")
                      setValues((v) => ({ ...v, outDate: format(d, "yyyy-MM-dd"), outTime: format(d, "HH:mm") }))
                    }}
                    attendanceDate={values.date}
                    placeholder="dd/mm/yyyy hh:mm am"
                  />
                  <p className="text-xs text-muted-foreground">
                    For a night shift, pick the next day ({prettyDate(nextDay, "dd MMM")}).
                  </p>
                </div>
              </div>

              {duration && (
                <p className="text-xs text-muted-foreground tabular-nums">
                  {prettyDate(values.date, "dd MMM")} {values.inTime} → {prettyDate(values.outDate, "dd MMM")}{" "}
                  {values.outTime} · Total {duration}
                </p>
              )}
            </div>
          )}

          {/* Reason */}
          <div className="space-y-2">
            <Label htmlFor="me-reason" className="text-sm font-medium">Reason</Label>
            <Input
              id="me-reason"
              placeholder="Why is this entry manual?"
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
                    values.remarks === r ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted"
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {overwriteCount > 0 && (
            <div className="flex gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              <IconAlertTriangle className="size-4 shrink-0" />
              <span>
                {overwriteCount} of the selected {overwriteCount === 1 ? "employee already has" : "employees already have"} attendance
                for this day. It will be replaced.
              </span>
            </div>
          )}
          {!isRosterDate && (
            <p className="text-xs text-muted-foreground">
              Any attendance already saved for {prettyDate(values.date)} will be replaced.
            </p>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}
        </form>

        <DialogFooter className="px-6 py-4 border-t bg-muted/20">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" form="record-attendance-form" disabled={isSaving || !!error || employees.length === 0}>
            {isSaving ? <IconLoader2 className="size-4 animate-spin" /> : <IconCheck className="size-4" />}
            {isSaving ? "Saving…" : `Save for ${employees.length}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
