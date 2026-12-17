import { companyService, type Company } from "@/lib/services/company"
import { employeeService } from "@/lib/services/employee"
import { payrollService } from "@/lib/services/payroll"
import type { SalaryIncrementDto } from "@/lib/services/payroll-types"

/** A salary increment with the employee and company it belongs to. */
export interface IncrementRow extends SalaryIncrementDto {
    employeeCode: string
    employeeName: string
    departmentName?: string
    designationName?: string
    employeeStatus?: string
    joinDate?: string
    companyName?: string
    /** Percentage, computed when the API did not store one. */
    percent: number
}

export const INCREMENT_STATUSES = ["Pending", "Approved", "Rejected"] as const

export const incrementStatusTone = (status?: string) => {
    switch (status?.toLowerCase()) {
        case "approved":
            return "green" as const
        case "pending":
            return "amber" as const
        case "rejected":
            return "red" as const
        default:
            return "muted" as const
    }
}

export const isApproved = (row: { status?: string }) => row.status?.toLowerCase() === "approved"

const percentOf = (row: SalaryIncrementDto) =>
    row.incrementPercentage ||
    (row.oldGrossSalary > 0 ? (row.incrementAmount / row.oldGrossSalary) * 100 : 0)

async function employeesById(ids: string[]) {
    const unique = Array.from(new Set(ids.filter(Boolean)))
    const chunks: string[][] = []
    for (let i = 0; i < unique.length; i += 200) chunks.push(unique.slice(i, i + 200))
    const results = await Promise.all(
        chunks.map((chunk) => employeeService.getEmployeesByEntityIds(chunk).catch(() => [])),
    )
    return new Map(results.flat().map((e) => [String(e.entityId).toLowerCase(), e]))
}

/**
 * Loads increments for one company (by GUID) or, when none is given, for every
 * company, and joins in employee name, ID, department and designation.
 */
export async function loadIncrementRows(params: {
    companyGuid?: string
    employeeGuid?: string
    companies?: Company[]
}): Promise<IncrementRow[]> {
    const companies = params.companies ?? (await companyService.getAll())
    const targets = params.companyGuid
        ? companies.filter((c) => c.entityId?.toLowerCase() === params.companyGuid!.toLowerCase())
        : companies.filter((c) => c.entityId)
    const guids = targets.length ? targets.map((c) => c.entityId) : params.companyGuid ? [params.companyGuid] : []

    const perCompany = await Promise.all(
        guids.map((companyId) =>
            payrollService
                .getSalaryIncrements({ companyId, employeeId: params.employeeGuid })
                .catch(() => [] as SalaryIncrementDto[]),
        ),
    )
    const raw = perCompany.flat()
    const employees = await employeesById(raw.map((r) => r.employeeId))
    const companyName = new Map(companies.map((c) => [c.entityId?.toLowerCase(), c.companyNameEn]))

    return raw
        .map((r) => {
            const e = employees.get(r.employeeId.toLowerCase())
            return {
                ...r,
                employeeCode: e?.employeeId ?? "—",
                employeeName: e?.fullNameEn ?? "Unknown employee",
                departmentName: e?.departmentName,
                designationName: e?.designationName,
                employeeStatus: e?.status,
                joinDate: e?.joinDate || undefined,
                companyName: companyName.get(r.companyId.toLowerCase()),
                percent: percentOf(r),
            }
        })
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
}

export const incrementDetailsHref = (row: { employeeId: string; companyId: string }) =>
    `/management/payroll/increment-sheet/${row.employeeId}?company=${row.companyId}`
