"use client"

import * as React from "react"
import { leaveService, type BackendLeaveBalance } from "@/lib/services/leave"
import { enrichApplication, type LeaveApplicationView } from "@/lib/services/leave-helpers"
import { employeeService } from "@/lib/services/employee"
import { companyService, type Company } from "@/lib/services/company"
import type { HrEmployeeDetails } from "@/lib/services/hr-types"

/** Extra applicant details for the details page and the printed form (all optional: HR may not have them). */
export interface LeaveApplicant {
    nameBn?: string
    section?: string
    joinDate?: string
    phone?: string
    presentAddress?: string
}

export interface LeaveApplicationBundle {
    application: LeaveApplicationView
    applicant: LeaveApplicant
    company: Company | null
    balances: BackendLeaveBalance[]
}

function toApplicant(d: HrEmployeeDetails | null): LeaveApplicant {
    if (!d) return {}
    const present = d.addresses?.find((a) => a.addressType === "Present")
    const address = [present?.addressLine, present?.upazila, present?.district].filter(Boolean).join(", ")
    return {
        nameBn: d.banglaName ?? undefined,
        section: d.currentJobInfo?.sectionName ?? undefined,
        joinDate: d.joinDate || undefined,
        phone: d.phone ?? undefined,
        presentAddress: address || undefined,
    }
}

/** Loads a leave application with its applicant, company and the leave balances of the year it starts in. */
export async function loadLeaveApplicationBundle(id: string): Promise<LeaveApplicationBundle> {
    const app = await leaveService.getLeaveApplicationById(id)
    const application = await enrichApplication(app, app.companyId)
    const year = new Date(application.startDate).getFullYear()

    const [details, company, balances] = await Promise.all([
        employeeService.getEmployeeDetails(app.employeeId).catch(() => null),
        companyService.getById(app.companyId).catch(() => null),
        leaveService.getEmployeeBalances(app.employeeId, { companyId: app.companyId, year }).catch(() => []),
    ])

    return { application, applicant: toApplicant(details), company, balances }
}

export function useLeaveApplicationBundle(id: string) {
    const [bundle, setBundle] = React.useState<LeaveApplicationBundle | null>(null)
    const [isLoading, setIsLoading] = React.useState(true)
    const [error, setError] = React.useState<string | null>(null)

    const reload = React.useCallback(async () => {
        setIsLoading(true)
        setError(null)
        try {
            setBundle(await loadLeaveApplicationBundle(id))
        } catch {
            setError("Failed to load leave application")
        } finally {
            setIsLoading(false)
        }
    }, [id])

    React.useEffect(() => {
        void reload()
    }, [reload])

    return { bundle, isLoading, error, reload }
}

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"]

/** Western digits to Bangla digits ("12/05/2026" → "১২/০৫/২০২৬"). */
export function toBanglaDigits(value: string | number): string {
    return String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)])
}

/** Bangla name of a leave type, by code or by English name; falls back to the given name. */
export function leaveTypeNameBn(code?: string | null, name?: string | null): string {
    const key = `${code ?? ""} ${name ?? ""}`.toLowerCase()
    if (/\bcl\b|casual/.test(key)) return "নৈমিত্তিক ছুটি"
    if (/\bsl\b|sick|medical/.test(key)) return "অসুস্থতাজনিত ছুটি"
    if (/\bel\b|earned|annual/.test(key)) return "অর্জিত ছুটি"
    if (/\bml\b|maternity/.test(key)) return "মাতৃত্বকালীন ছুটি"
    if (/paternity/.test(key)) return "পিতৃত্বকালীন ছুটি"
    if (/lwp|without pay|unpaid/.test(key)) return "বিনা বেতনে ছুটি"
    if (/festival/.test(key)) return "উৎসব ছুটি"
    if (/compensat|\bcpl\b/.test(key)) return "ক্ষতিপূরণ ছুটি"
    return name || code || "ছুটি"
}

const STATUS_BN: Record<string, string> = {
    Pending: "অপেক্ষমাণ",
    Approved: "অনুমোদিত",
    Rejected: "নামঞ্জুর",
    Cancelled: "বাতিল",
}

export function leaveStatusBn(status: string): string {
    return STATUS_BN[status] ?? status
}
