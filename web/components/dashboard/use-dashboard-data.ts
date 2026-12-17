"use client"

import * as React from "react"
import { useCompanyContext } from "@/components/providers/company-context"
import {
  getAttendanceDashboard,
  getPayrollDashboard,
  getWorkforceDashboard,
  type AttendanceDay,
  type PayrollMonth,
  type WorkforceDashboard,
} from "@/lib/services/dashboard"
import { getHttpErrorMessage } from "@/lib/api-response"
import { attendanceWindow } from "@/components/dashboard/dashboard-kit"

type Source<T> = { data: T | null; error: string | null }

export type DashboardData = {
  companyId: string | null
  companyName: string
  loading: boolean
  workforce: Source<WorkforceDashboard>
  attendance: Source<AttendanceDay[]>
  payroll: Source<PayrollMonth[]>
  /** True when the salary request was refused for lack of permission. */
  payrollForbidden: boolean
  loadedAt: Date | null
  reload: () => void
}

const empty = { data: null, error: null }
const statusOf = (e: unknown) => (e as { response?: { status?: number } })?.response?.status

/**
 * Loads the three dashboard feeds for the company chosen in the header. Each feed counts only
 * employees who are active today. A feed that fails leaves the others on screen.
 */
export function useDashboardData({ payroll: wantPayroll = true }: { payroll?: boolean } = {}): DashboardData {
  const { activeCompanyId, companies, loading: companiesLoading } = useCompanyContext()
  const [state, setState] = React.useState<Omit<DashboardData, "reload" | "companyId" | "companyName">>({
    loading: true,
    workforce: empty,
    attendance: empty,
    payroll: empty,
    payrollForbidden: false,
    loadedAt: null,
  })
  const [nonce, setNonce] = React.useState(0)

  React.useEffect(() => {
    if (companiesLoading) return
    if (!activeCompanyId) {
      setState((s) => ({ ...s, loading: false }))
      return
    }
    let cancelled = false
    setState((s) => ({ ...s, loading: true }))
    const today = new Date()
    const { from, to } = attendanceWindow(today)
    void Promise.allSettled([
      getWorkforceDashboard(activeCompanyId),
      getAttendanceDashboard(activeCompanyId, from, to),
      wantPayroll ? getPayrollDashboard(activeCompanyId, today.getFullYear(), today.getMonth() + 1, 12) : Promise.resolve([] as PayrollMonth[]),
    ]).then(([w, a, p]) => {
      if (cancelled) return
      const pick = <T,>(r: PromiseSettledResult<T>, fallback: string): Source<T> =>
        r.status === "fulfilled" ? { data: r.value, error: null } : { data: null, error: getHttpErrorMessage(r.reason, fallback) }
      setState({
        loading: false,
        workforce: pick(w, "Could not load workforce figures."),
        attendance: pick(a, "Could not load attendance figures."),
        payroll: pick(p, "Could not load salary figures."),
        payrollForbidden: p.status === "rejected" && statusOf(p.reason) === 403,
        loadedAt: new Date(),
      })
    })
    return () => {
      cancelled = true
    }
  }, [activeCompanyId, companiesLoading, nonce, wantPayroll])

  const company = companies.find((c) => c.entityId === activeCompanyId)
  return {
    ...state,
    companyId: activeCompanyId,
    companyName: company?.companyNameEn || "",
    reload: () => setNonce((n) => n + 1),
  }
}
