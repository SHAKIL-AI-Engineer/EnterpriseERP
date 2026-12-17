"use client"

import * as React from "react"
import { format, parseISO } from "date-fns"
import { IconCircleCheck, IconLoader2, IconRotate } from "@tabler/icons-react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getActiveCompanyHeaderValue } from "@/lib/active-company-storage"
import { isReadOnlyMode } from "@/lib/access-mode"
import { attendanceApi, type MonthApprovalStatus } from "@/lib/services/attendance-api"

type PendingAction = "approve" | "revoke" | null

const n = (value: number) => value.toLocaleString()

function errorMessage(e: unknown) {
  const data = (e as { response?: { data?: { message?: string } } })?.response?.data
  return data?.message || (e instanceof Error ? e.message : "Request failed")
}

/**
 * Month approval for payroll: shows how many of the month's daily attendance records are approved,
 * and lets the user approve the whole month (or withdraw approval) after a confirmation.
 */
export function MonthApprovalActions({ companyId, month }: { companyId?: string; month: string }) {
  const company = companyId || getActiveCompanyHeaderValue(true) || undefined
  const [year, monthNo] = month.split("-").map(Number)
  const monthLabel = format(parseISO(`${month}-01`), "MMMM yyyy")

  const [status, setStatus] = React.useState<MonthApprovalStatus | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [confirm, setConfirm] = React.useState<PendingAction>(null)
  const [readOnly, setReadOnly] = React.useState(false)

  const load = React.useCallback(async () => {
    if (!company || !year || !monthNo) {
      setStatus(null)
      return
    }
    setLoading(true)
    try {
      setStatus(await attendanceApi.getMonthApproval(company, year, monthNo))
    } catch {
      setStatus(null)
    } finally {
      setLoading(false)
    }
  }, [company, year, monthNo])

  React.useEffect(() => {
    setReadOnly(isReadOnlyMode())
    void load()
  }, [load])

  async function run(action: Exclude<PendingAction, null>) {
    if (!company) return
    setSaving(true)
    try {
      const result =
        action === "approve"
          ? await attendanceApi.approveMonth(company, year, monthNo)
          : await attendanceApi.revokeMonthApproval(company, year, monthNo)
      setStatus(result.status)
      toast.success(
        action === "approve"
          ? `${monthLabel}: ${n(result.changed)} records approved. Payroll can now be processed.`
          : `${monthLabel}: approval withdrawn from ${n(result.changed)} records.`,
      )
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
      setConfirm(null)
    }
  }

  if (!company) return null

  const canApprove = !!status && status.pending > 0
  const canRevoke = !!status && status.approved > status.payrollLocked

  return (
    <div className="flex flex-wrap items-center gap-2">
      {loading && !status ? (
        <Badge variant="outline" className="gap-1">
          <IconLoader2 className="size-3 animate-spin" /> Checking approval
        </Badge>
      ) : status && status.total === 0 ? (
        <Badge variant="outline">No processed attendance</Badge>
      ) : status?.isFullyApproved ? (
        <Badge variant="success" className="gap-1">
          <IconCircleCheck className="size-3" /> Approved for payroll
        </Badge>
      ) : status ? (
        <Badge variant="warning">
          Approved {n(status.approved)} / {n(status.total)}
        </Badge>
      ) : null}

      {!readOnly && canRevoke && (
        <Button variant="outline" size="sm" disabled={saving} onClick={() => setConfirm("revoke")}>
          <IconRotate className="size-4" /> Withdraw approval
        </Button>
      )}
      {!readOnly && canApprove && (
        <Button size="sm" disabled={saving} onClick={() => setConfirm("approve")}>
          <IconCircleCheck className="size-4" /> Approve month
        </Button>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && !saving && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === "approve" ? `Approve ${monthLabel} attendance?` : `Withdraw ${monthLabel} approval?`}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              {confirm === "approve" ? (
                <div className="space-y-2">
                  <p>
                    {n(status?.pending ?? 0)} daily records will be approved, so payroll can use this month&apos;s
                    attendance.
                  </p>
                  <p>
                    Approved days are locked: Daily Process will skip them. Finish corrections and reprocessing
                    first. You can withdraw approval later until payroll locks the month.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <p>
                    Approval will be removed from {n((status?.approved ?? 0) - (status?.payrollLocked ?? 0))} records so
                    they can be corrected and reprocessed.
                  </p>
                  {!!status?.payrollLocked && (
                    <p>{n(status.payrollLocked)} payroll-locked records stay approved.</p>
                  )}
                  <p>Payroll for this month will be blocked until the month is approved again.</p>
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={(e) => {
                e.preventDefault()
                if (confirm) void run(confirm)
              }}
            >
              {saving && <IconLoader2 className="size-4 animate-spin" />}
              {confirm === "approve" ? "Approve month" : "Withdraw approval"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
