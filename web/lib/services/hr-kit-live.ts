/**
 * Live implementation of `hrKitApi` — calls the HR / Attendance / Payroll endpoints and
 * maps them to the kit types. Endpoint reference: backend/docs/hr-ops-api.md.
 *
 * Errors are thrown (axios / unwrapApiData), so callers show a toast and the
 * `useKitData` hook leaves the previous data in place.
 */

import { format } from "date-fns"
import api from "../api"
import { getActiveCompanyHeaderValue } from "@/lib/active-company-storage"
import { platformApiUrl, unwrapResponse } from "./api-helpers"
import {
  designationBnFor,
  type BonusRow,
  type DayCode,
  type EarlyDeductionInput,
  type ExtraOtEntry,
  type FinalSettlementRow,
  type HrKitQuery,
  type KitEmployee,
  type LateEarlyRecord,
  type LeftLetterKind,
  type LeftLetterRow,
  type MaternityBillRow,
  type MonthlyAttendanceRow,
  type MonthlyAttendanceSheet,
  type OtRow,
  type RosterAssignment,
  type SalaryPayment,
  type SalaryRow,
  type TransferRecord,
} from "./hr-kit"

// ---------------------------------------------------------------------------
// Backend DTOs (camelCase JSON)
// ---------------------------------------------------------------------------

interface LetterProfileDto {
  employeeId: string
  employeeCode: string
  cardNo: number
  name: string
  nameBn?: string | null
  fatherNameBn?: string | null
  motherNameBn?: string | null
  gender?: string | null
  dateOfBirth?: string | null
  phone?: string | null
  joinDate: string
  department?: string | null
  section?: string | null
  designation?: string | null
  grade?: string | null
  presentAddress?: string | null
  permanentAddress?: string | null
  salary?: { gross: number } | null
}

interface EmployeeListItemDto {
  id: string
  punchNumber: number
  employeeID: string
  fullName: string
  gender?: string | null
  joinDate: string
  phone?: string | null
  designationName?: string | null
  departmentName?: string | null
}

/** Attendance `EmployeeRefDto`. */
interface AttEmployeeRef {
  employeeId: string
  employeeCode: string
  cardNo: number
  name: string
  department: string
  section: string
  designation: string
  line: string
}

/** Payroll `PayEmployeeDto`. */
interface PayEmployeeRef {
  employeeId: string
  employeeCode: string
  name: string
  department: string
  section: string
  designation: string
  line: string
  joinDate?: string | null
  bankAccountNo?: string | null
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function companyOf(companyId?: string): string | undefined {
  return companyId || getActiveCompanyHeaderValue(true) || undefined
}

function requireCompany(companyId?: string): string {
  const id = companyOf(companyId)
  if (!id) throw new Error("Select a company first")
  return id
}

function ymOf(month: string): { year: number; month: number } {
  const [y, m] = month.split("-").map(Number)
  return { year: y, month: m }
}

const day = (value?: string | null) => (value ? value.slice(0, 10) : "")

function blankEmployee(): KitEmployee {
  return {
    entityId: "",
    employeeId: "",
    cardNo: 0,
    nameEn: "",
    nameBn: "",
    fatherNameBn: "",
    motherNameBn: "",
    designation: "",
    designationBn: "",
    department: "",
    section: "",
    line: "",
    grade: "",
    gender: "Male",
    shift: "General",
    joiningDate: "",
    dateOfBirth: "",
    phone: "",
    addressBn: "",
    grossSalary: 0,
    bankAccount: "",
  }
}

function fromProfile(p: LetterProfileDto): KitEmployee {
  const designation = p.designation ?? ""
  return {
    ...blankEmployee(),
    entityId: p.employeeId,
    employeeId: p.employeeCode,
    cardNo: p.cardNo,
    nameEn: p.name,
    nameBn: p.nameBn ?? "",
    fatherNameBn: p.fatherNameBn ?? "",
    motherNameBn: p.motherNameBn ?? "",
    designation,
    designationBn: designationBnFor(designation),
    department: p.department ?? "",
    section: p.section ?? "",
    grade: p.grade ?? "",
    gender: p.gender?.toLowerCase().startsWith("f") ? "Female" : "Male",
    joiningDate: day(p.joinDate),
    dateOfBirth: day(p.dateOfBirth),
    phone: p.phone ?? "",
    addressBn: p.permanentAddress ?? p.presentAddress ?? "",
    grossSalary: p.salary?.gross ?? 0,
  }
}

function fromListItem(e: EmployeeListItemDto): KitEmployee {
  const designation = e.designationName ?? ""
  return {
    ...blankEmployee(),
    entityId: e.id,
    employeeId: e.employeeID,
    cardNo: e.punchNumber,
    nameEn: e.fullName,
    designation,
    designationBn: designationBnFor(designation),
    department: e.departmentName ?? "",
    gender: e.gender?.toLowerCase().startsWith("f") ? "Female" : "Male",
    joiningDate: day(e.joinDate),
    phone: e.phone ?? "",
  }
}

function fromAtt(r: AttEmployeeRef): KitEmployee {
  return {
    ...blankEmployee(),
    entityId: r.employeeId,
    employeeId: r.employeeCode,
    cardNo: r.cardNo,
    nameEn: r.name,
    designation: r.designation,
    designationBn: designationBnFor(r.designation),
    department: r.department,
    section: r.section,
    line: r.line,
  }
}

function fromPay(r: PayEmployeeRef): KitEmployee {
  return {
    ...blankEmployee(),
    entityId: r.employeeId,
    employeeId: r.employeeCode,
    nameEn: r.name,
    designation: r.designation,
    designationBn: designationBnFor(r.designation),
    department: r.department,
    section: r.section,
    line: r.line,
    joiningDate: day(r.joinDate),
    bankAccount: r.bankAccountNo ?? "",
  }
}

async function letterProfiles(companyId: string | undefined, ids: string[]): Promise<Map<string, KitEmployee>> {
  const unique = [...new Set(ids.filter(Boolean))]
  const map = new Map<string, KitEmployee>()
  for (let i = 0; i < unique.length; i += 500) {
    const res = await api.post<unknown>(platformApiUrl("/api/v1/hr/letters/profiles"), {
      companyId: companyOf(companyId),
      employeeIds: unique.slice(i, i + 500),
    })
    for (const p of unwrapResponse<LetterProfileDto[]>(res)) map.set(p.employeeId, fromProfile(p))
  }
  return map
}

/** Replace thin employee refs with full letter profiles (Bangla names, salary, address). */
async function enrich<T extends { employee: KitEmployee }>(companyId: string | undefined, rows: T[]): Promise<T[]> {
  if (!rows.length) return rows
  const profiles = await letterProfiles(companyId, rows.map((r) => r.employee.entityId))
  return rows.map((r) => {
    const full = profiles.get(r.employee.entityId)
    return full ? { ...r, employee: { ...full, line: full.line || r.employee.line, section: full.section || r.employee.section } } : r
  })
}

function attendanceParams(q: Partial<HrKitQuery>) {
  return {
    companyId: companyOf(q.companyId),
    fromDate: q.fromDate,
    toDate: q.toDate,
    departmentId: q.departmentId || undefined,
    sectionId: q.sectionId || undefined,
    designationId: q.designationId || undefined,
    searchTerm: q.searchTerm?.trim() || undefined,
  }
}

const matches = (e: KitEmployee, term?: string) => {
  const t = term?.trim().toLowerCase()
  return !t || e.employeeId.toLowerCase().includes(t) || e.nameEn.toLowerCase().includes(t) || String(e.cardNo) === t
}

const toMethod = (m: EarlyDeductionInput["method"]) =>
  ({ "basic-minute": "BasicPerMinute", "gross-minute": "GrossPerMinute", "fixed-minute": "FixedPerMinute", "half-day": "HalfDayPer4Hours" })[m]

// ---------------------------------------------------------------------------
// Live API (same shape as the sample object in hr-kit.ts)
// ---------------------------------------------------------------------------

/** GET /api/v1/attendance/monthly-sheet, with the month's joiner and separation counts. */
async function loadMonthlySheet(month: string, q?: Partial<HrKitQuery>): Promise<MonthlyAttendanceSheet> {
  const { year, month: m } = ymOf(month)
  const res = await api.get<unknown>(platformApiUrl("/api/v1/attendance/monthly-sheet"), {
    params: { ...attendanceParams(q ?? {}), fromDate: undefined, toDate: undefined, year, month: m },
  })
  const data = unwrapResponse<{
    rows: {
      employee: AttEmployeeRef
      days: { date: string; code: string; inTime?: string | null; outTime?: string | null }[]
      present: number
      late: number
      absent: number
      leave: number
      weekend: number
      holiday: number
      otHours: number
      joinDate?: string | null
      separationDate?: string | null
      employmentStatus?: string | null
      employedFrom?: string | null
      employedTo?: string | null
      employedDays?: number
      missingPunch?: number
    }[]
    joined?: number
    separated?: number
  }>(res)
  const rows = data.rows.map((r) => ({
    employee: fromAtt(r.employee),
    days: r.days.map((d) => ({ date: d.date, code: d.code as DayCode, inTime: d.inTime ?? undefined, outTime: d.outTime ?? undefined })),
    present: r.present,
    late: r.late,
    absent: r.absent,
    leave: r.leave,
    weekend: r.weekend,
    holiday: r.holiday,
    otHours: r.otHours,
    joinDate: r.joinDate ?? undefined,
    separationDate: r.separationDate ?? undefined,
    employmentStatus: r.employmentStatus ?? undefined,
    employedFrom: r.employedFrom ?? undefined,
    employedTo: r.employedTo ?? undefined,
    employedDays: r.employedDays,
    missingPunch: r.missingPunch,
  }))
  return { rows, joined: data.joined ?? 0, separated: data.separated ?? 0 }
}

export const hrKitLive = {
  /** GET /api/v1/hr/employees + POST /api/v1/hr/letters/profiles (Bangla fields and salary). */
  searchEmployees: async (q?: Partial<HrKitQuery>): Promise<KitEmployee[]> => {
    const companyId = companyOf(q?.companyId)
    const res = await api.get<unknown>(platformApiUrl("/api/v1/hr/employees"), {
      params: {
        companyId,
        search: q?.searchTerm?.trim() || undefined,
        departmentId: q?.departmentId || undefined,
        sectionId: q?.sectionId || undefined,
        designationId: q?.designationId || undefined,
        status: "Active",
        page: 1,
        pageSize: 100,
      },
    })
    const list = unwrapResponse<EmployeeListItemDto[]>(res).map(fromListItem)
    if (!list.length) return list
    const profiles = await letterProfiles(companyId, list.map((e) => e.entityId))
    return list.map((e) => profiles.get(e.entityId) ?? e)
  },

  /** GET /api/v1/attendance/monthly-sheet */
  getMonthlyAttendance: async (month: string, q?: Partial<HrKitQuery>): Promise<MonthlyAttendanceRow[]> =>
    (await loadMonthlySheet(month, q)).rows,

  /** GET /api/v1/attendance/monthly-sheet, with the month's joiner and separation counts. */
  getMonthlyAttendanceSheet: (month: string, q?: Partial<HrKitQuery>) => loadMonthlySheet(month, q),

  /** GET /api/v1/attendance/late-early */
  getLateEarly: async (q: HrKitQuery): Promise<LateEarlyRecord[]> => {
    const res = await api.get<unknown>(platformApiUrl("/api/v1/attendance/late-early"), { params: attendanceParams(q) })
    const data = unwrapResponse<{
      records: {
        attendanceId: string
        employee: AttEmployeeRef
        date: string
        shiftName?: string | null
        inTime?: string | null
        outTime?: string | null
        lateMinutes: number
        earlyMinutes: number
        remarks?: string | null
        isApproved: boolean
        approvalReason?: string | null
      }[]
    }>(res)
    return data.records.map((r) => ({
      id: r.attendanceId,
      employee: fromAtt(r.employee),
      date: r.date,
      shiftStart: r.shiftName ?? "",
      shiftEnd: r.shiftName ?? "",
      inTime: r.inTime ?? "",
      outTime: r.outTime ?? "",
      lateMinutes: r.lateMinutes,
      earlyMinutes: r.earlyMinutes,
      reason: r.approvalReason ?? r.remarks ?? undefined,
      approved: r.isApproved,
    }))
  },

  /** GET /api/v1/hr/employees/transfers */
  getTransfers: async (q: HrKitQuery): Promise<TransferRecord[]> => {
    const res = await api.get<unknown>(platformApiUrl("/api/v1/hr/employees/transfers"), {
      params: {
        companyId: companyOf(q.companyId),
        fromDate: q.fromDate,
        toDate: q.toDate,
        departmentId: q.departmentId || undefined,
        sectionId: q.sectionId || undefined,
        designationId: q.designationId || undefined,
        getAll: true,
      },
    })
    const rows = unwrapResponse<
      {
        id: string
        employeeEntityId: string
        employeeCode: string
        fullName: string
        fromDepartmentName?: string | null
        toDepartmentName?: string | null
        fromSectionName?: string | null
        toSectionName?: string | null
        fromWorkLocation?: string | null
        toWorkLocation?: string | null
        fromDesignationName?: string | null
        toDesignationName?: string | null
        effectiveDate: string
        reason?: string | null
      }[]
    >(res)
    const typeOf = (t: (typeof rows)[number]): TransferRecord["type"] => {
      const changed = (from?: string | null, to?: string | null) => (from ?? "") !== (to ?? "")
      if (changed(t.fromDepartmentName, t.toDepartmentName)) return "Transfer"
      if (changed(t.fromSectionName, t.toSectionName)) return "Section Change"
      if (changed(t.fromWorkLocation, t.toWorkLocation)) return "Line Change"
      if (changed(t.fromDesignationName, t.toDesignationName)) return "Designation Change"
      return "Other"
    }
    const mapped: TransferRecord[] = rows.map((t) => ({
      id: t.id,
      employee: { ...blankEmployee(), entityId: t.employeeEntityId, employeeId: t.employeeCode, nameEn: t.fullName },
      date: day(t.effectiveDate),
      fromDepartment: t.fromDepartmentName ?? "",
      toDepartment: t.toDepartmentName ?? "",
      fromSection: t.fromSectionName ?? "",
      toSection: t.toSectionName ?? "",
      fromLine: t.fromWorkLocation ?? "",
      toLine: t.toWorkLocation ?? "",
      fromDesignation: t.fromDesignationName ?? "",
      toDesignation: t.toDesignationName ?? "",
      type: typeOf(t),
      remarks: t.reason ?? "",
    }))
    // Card numbers only: read-only accounts cannot load profiles, and the report must still show.
    const full = await enrich(q.companyId, mapped).catch(() => mapped)
    return full.filter((r) => matches(r.employee, q.searchTerm))
  },

  /** GET /api/v1/payroll/salary-sheet/detailed (rows with early deduction by rule) */
  getSalaryRows: async (month: string, q?: Partial<HrKitQuery>, opts?: { earlyDeductionPerMinute?: number }): Promise<SalaryRow[]> => {
    const { year, month: m } = ymOf(month)
    const res = await api.get<unknown>(platformApiUrl("/api/v1/payroll/salary-sheet/detailed"), {
      params: {
        companyId: requireCompany(q?.companyId),
        year,
        month: m,
        search: q?.searchTerm?.trim() || undefined,
        ...(opts?.earlyDeductionPerMinute ? { method: "FixedPerMinute", ratePerMinute: opts.earlyDeductionPerMinute } : {}),
      },
    })
    const data = unwrapResponse<{
      rows: {
        employee: PayEmployeeRef
        gross: number
        basic: number
        houseRent: number
        medical: number
        conveyance: number
        food: number
        workingDays: number
        presentDays: number
        absentDays: number
        leaveDays: number
        absentDeduction: number
        otHours: number
        otRate: number
        otAmount: number
        attendanceBonus: number
        advanceDeduction: number
        stamp: number
        earlyMinutes: number
        earlyDeduction: number
        appliedEarlyDeduction?: number | null
        netBeforeEarlyDeduction: number
        netPayable: number
      }[]
    }>(res)
    return data.rows.map((r) => ({
      employee: { ...fromPay(r.employee), grossSalary: r.gross },
      breakup: { basic: r.basic, houseRent: r.houseRent, medical: r.medical, transport: r.conveyance, food: r.food, gross: r.gross },
      workDays: r.workingDays,
      presentDays: r.presentDays,
      absentDays: r.absentDays,
      leaveDays: r.leaveDays,
      absentDeduction: r.absentDeduction,
      otHours: r.otHours,
      otRate: r.otRate,
      otAmount: r.otAmount,
      attendanceBonus: r.attendanceBonus,
      advance: r.advanceDeduction,
      stamp: r.stamp,
      earlyMinutes: r.earlyMinutes,
      earlyDeduction: opts?.earlyDeductionPerMinute ? r.earlyDeduction : (r.appliedEarlyDeduction ?? 0),
      netPayable: opts?.earlyDeductionPerMinute ? r.netBeforeEarlyDeduction - r.earlyDeduction : r.netPayable,
      netBeforeEarly: r.netBeforeEarlyDeduction,
    }))
  },

  /** GET /api/v1/attendance/ot-sheet (perDay) or /monthly-ot-sheet */
  getOtRows: async (q: HrKitQuery, perDay: boolean): Promise<OtRow[]> => {
    const path = perDay ? "/api/v1/attendance/ot-sheet" : "/api/v1/attendance/monthly-ot-sheet"
    const res = await api.get<unknown>(platformApiUrl(path), { params: attendanceParams(q) })
    const rows = unwrapResponse<
      {
        employee: AttEmployeeRef
        date?: string | null
        inTime?: string | null
        outTime?: string | null
        regularOtHours: number
        extraOtHours: number
        otRate?: number | null
        amount?: number | null
      }[]
    >(res)
    return rows.map((r) => ({
      employee: fromAtt(r.employee),
      date: r.date ?? undefined,
      inTime: r.inTime ?? undefined,
      outTime: r.outTime ?? undefined,
      regularOt: r.regularOtHours,
      extraOt: r.extraOtHours,
      otRate: r.otRate ?? 0,
      amount: r.amount ?? 0,
    }))
  },

  /** GET /api/v1/payroll/maternity-bills */
  getMaternityBills: async (q?: Partial<HrKitQuery>): Promise<MaternityBillRow[]> => {
    const res = await api.get<unknown>(platformApiUrl("/api/v1/payroll/maternity-bills"), {
      params: { companyId: requireCompany(q?.companyId), search: q?.searchTerm?.trim() || undefined },
    })
    const rows = unwrapResponse<MaternityDto[]>(res).map(fromMaternity)
    return enrich(q?.companyId, rows)
  },

  /** GET /api/v1/attendance/absence-letters */
  getLeftLetters: async (q?: Partial<HrKitQuery>): Promise<LeftLetterRow[]> => {
    const res = await api.get<unknown>(platformApiUrl("/api/v1/attendance/absence-letters"), {
      params: { ...attendanceParams(q ?? {}), fromDate: undefined, toDate: undefined, asOf: q?.toDate },
    })
    const rows = unwrapResponse<
      {
        employee: AttEmployeeRef
        lastPresentDate: string
        absentDays: number
        firstLetter?: string | null
        secondLetter?: string | null
        finalLetter?: string | null
        stage: LeftLetterRow["stage"]
      }[]
    >(res)
    const mapped: LeftLetterRow[] = rows.map((r) => ({
      id: `${r.employee.employeeId}|${r.lastPresentDate}`,
      employee: fromAtt(r.employee),
      lastPresentDate: r.lastPresentDate,
      absentDays: r.absentDays,
      firstLetter: r.firstLetter ?? undefined,
      secondLetter: r.secondLetter ?? undefined,
      thirdLetter: r.finalLetter ?? undefined,
      stage: r.stage,
    }))
    return enrich(q?.companyId, mapped)
  },

  /** GET /api/v1/payroll/bonuses/preview */
  getBonusRows: async (bonusType: string, q?: Partial<HrKitQuery>, asOf = format(new Date(), "yyyy-MM-dd")): Promise<BonusRow[]> => {
    const res = await api.get<unknown>(platformApiUrl("/api/v1/payroll/bonuses/preview"), {
      params: { companyId: requireCompany(q?.companyId), bonusType, asOf, search: q?.searchTerm?.trim() || undefined },
    })
    const data = unwrapResponse<{
      rows: { employee: PayEmployeeRef; basic: number; gross: number; serviceMonths: number; percent: number; amount: number; stamp: number; net: number }[]
    }>(res)
    return data.rows.map((r) => ({
      employee: { ...fromPay(r.employee), grossSalary: r.gross },
      basic: r.basic,
      gross: r.gross,
      serviceMonths: r.serviceMonths,
      percent: r.percent,
      amount: r.amount,
      stamp: r.stamp,
      net: r.net,
      bonusType,
    }))
  },

  /** GET /api/v1/payroll/final-settlement-report */
  getFinalSettlements: async (q?: Partial<HrKitQuery>): Promise<FinalSettlementRow[]> => {
    const res = await api.get<unknown>(platformApiUrl("/api/v1/payroll/final-settlement-report"), {
      params: { companyId: requireCompany(q?.companyId), search: q?.searchTerm?.trim() || undefined },
    })
    const data = unwrapResponse<{
      rows: {
        id: string
        employee: PayEmployeeRef
        lastWorkingDate: string
        serviceYears: number
        salaryPayable: number
        earnLeaveAmount: number
        serviceBenefitAmount: number
        gratuityAmount: number
        advanceDeduction: number
        otherDeduction: number
        netPayable: number
        status: string
      }[]
    }>(res)
    const rows: FinalSettlementRow[] = data.rows.map((r) => ({
      id: r.id,
      employee: fromPay(r.employee),
      // The settlement record does not store the separation type yet.
      separationType: "Resignation",
      lastWorkingDate: r.lastWorkingDate,
      serviceYears: r.serviceYears,
      unpaidSalary: r.salaryPayable,
      earnLeaveDays: 0,
      earnLeaveAmount: r.earnLeaveAmount,
      serviceBenefit: r.serviceBenefitAmount + r.gratuityAmount,
      noticePay: 0,
      otAmount: 0,
      deductions: r.advanceDeduction + r.otherDeduction,
      netPayable: r.netPayable,
      status: r.status === "Approved" ? "Approved" : r.status === "Paid" ? "Paid" : "Pending",
    }))
    return enrich(q?.companyId, rows)
  },

  /** GET /api/v1/attendance/extra-ot (last 60 days) */
  getExtraOtEntries: async (companyId?: string): Promise<ExtraOtEntry[]> => {
    const to = new Date()
    const from = new Date(to.getTime() - 60 * 86400000)
    const res = await api.get<unknown>(platformApiUrl("/api/v1/attendance/extra-ot"), {
      params: { companyId: companyOf(companyId), fromDate: format(from, "yyyy-MM-dd"), toDate: format(to, "yyyy-MM-dd") },
    })
    return unwrapResponse<ExtraOtDto[]>(res).map(fromExtraOt)
  },

  /** GET /api/v1/attendance/roster */
  getRoster: async (fromDate: string, days: number, q?: Partial<HrKitQuery>): Promise<RosterAssignment[]> => {
    const res = await api.get<unknown>(platformApiUrl("/api/v1/attendance/roster"), {
      params: { ...attendanceParams(q ?? {}), fromDate, toDate: fromDate, days },
    })
    const data = unwrapResponse<{ cells: { employeeId: string; date: string; shift: string }[] }>(res)
    return data.cells.map((c) => ({ employeeEntityId: c.employeeId, date: c.date, shift: c.shift }))
  },

  /** GET /api/v1/payroll/salary-payments (payment history of the month) */
  getSalaryPayments: async (month: string, companyId?: string): Promise<SalaryPayment[]> => {
    const { year, month: m } = ymOf(month)
    const res = await api.get<unknown>(platformApiUrl("/api/v1/payroll/salary-payments"), {
      params: { companyId: requireCompany(companyId), year, month: m },
    })
    const data = unwrapResponse<{ payments: SalaryPaymentDto[] }>(res)
    return data.payments.map((p) => fromPayment(p, month))
  },

  /** POST /api/v1/attendance/extra-ot */
  createExtraOt: async (input: { employee: KitEmployee; date: string; hours: number; reason: string; companyId?: string }): Promise<ExtraOtEntry> => {
    const res = await api.post<unknown>(platformApiUrl("/api/v1/attendance/extra-ot"), {
      companyId: companyOf(input.companyId),
      employeeId: input.employee.entityId,
      date: input.date,
      hours: input.hours,
      reason: input.reason,
    })
    return { ...fromExtraOt(unwrapResponse<ExtraOtDto>(res)), employee: input.employee }
  },

  /** DELETE /api/v1/attendance/extra-ot/{id} */
  deleteExtraOt: async (id: string, companyId?: string): Promise<void> => {
    const res = await api.delete<unknown>(platformApiUrl(`/api/v1/attendance/extra-ot/${encodeURIComponent(id)}`), {
      params: { companyId: companyOf(companyId) },
    })
    unwrapResponse<boolean>(res)
  },

  /** PUT /api/v1/attendance/roster */
  saveRoster: async (companyId: string | undefined, cells: RosterAssignment[]): Promise<{ created: number; updated: number }> => {
    const res = await api.put<unknown>(platformApiUrl("/api/v1/attendance/roster"), {
      companyId: companyOf(companyId),
      cells: cells.map((c) => ({ employeeId: c.employeeEntityId, date: c.date, shift: c.shift })),
    })
    return unwrapResponse<{ created: number; updated: number }>(res)
  },

  /** POST /api/v1/attendance/early-departures/approve */
  approveEarlyDepartures: async (companyId: string | undefined, ids: string[]): Promise<{ approved: number; skipped: number }> => {
    const res = await api.post<unknown>(platformApiUrl("/api/v1/attendance/early-departures/approve"), {
      companyId: companyOf(companyId),
      attendanceIds: ids,
      reason: "Gate pass",
    })
    return unwrapResponse<{ approved: number; skipped: number }>(res)
  },

  /** POST /api/v1/attendance/absence-letters — returns the issue date. */
  issueLeftLetter: async (row: LeftLetterRow, kind: LeftLetterKind, companyId?: string): Promise<string> => {
    const stage = kind === "first" ? 1 : kind === "second" ? 2 : 3
    const res = await api.post<unknown>(platformApiUrl("/api/v1/attendance/absence-letters"), {
      companyId: companyOf(companyId),
      employeeId: row.employee.entityId,
      lastPresentDate: row.lastPresentDate,
      stage,
    })
    return unwrapResponse<{ issuedOn: string }>(res).issuedOn
  },

  /** PATCH /api/v1/payroll/maternity-bills/{id}/pay (pays the next installment) */
  payMaternityInstallment: async (row: MaternityBillRow, companyId?: string): Promise<MaternityBillRow> => {
    const res = await api.patch<unknown>(
      platformApiUrl(`/api/v1/payroll/maternity-bills/${encodeURIComponent(row.id)}/pay`),
      { installment: row.status === "Pending" ? 1 : 2, paidOn: format(new Date(), "yyyy-MM-dd") },
      { params: { companyId: requireCompany(companyId) } },
    )
    return { ...fromMaternity(unwrapResponse<MaternityDto>(res)), employee: row.employee }
  },

  /** POST /api/v1/payroll/maternity-bills */
  createMaternityBill: async (input: { employee: KitEmployee; applicationDate: string; expectedDelivery: string; companyId?: string }): Promise<MaternityBillRow> => {
    const res = await api.post<unknown>(platformApiUrl("/api/v1/payroll/maternity-bills"), {
      companyId: requireCompany(input.companyId),
      employeeId: input.employee.entityId,
      applicationDate: input.applicationDate,
      expectedDelivery: input.expectedDelivery,
    })
    return { ...fromMaternity(unwrapResponse<MaternityDto>(res)), employee: input.employee }
  },

  /** POST /api/v1/payroll/salary-payments */
  recordSalaryPayment: async (input: {
    employee: KitEmployee
    month: string
    amount: number
    method: SalaryPayment["method"]
    reference: string
    paidOn: string
    companyId?: string
  }): Promise<SalaryPayment> => {
    const { year, month } = ymOf(input.month)
    const res = await api.post<unknown>(platformApiUrl("/api/v1/payroll/salary-payments"), {
      companyId: requireCompany(input.companyId),
      yearNo: year,
      monthNo: month,
      method: input.method,
      reference: input.reference || null,
      paidOn: input.paidOn,
      items: [{ employeeId: input.employee.entityId, amount: input.amount }],
    })
    const [saved] = unwrapResponse<SalaryPaymentDto[]>(res)
    return { ...fromPayment(saved, input.month), employee: input.employee }
  },

  /** POST /api/v1/payroll/early-deduction/apply */
  applyEarlyDeduction: async (input: EarlyDeductionInput): Promise<{ created: number; updated: number; removed: number; totalAmount: number }> => {
    const { year, month } = ymOf(input.month)
    const res = await api.post<unknown>(platformApiUrl("/api/v1/payroll/early-deduction/apply"), {
      companyId: requireCompany(input.companyId),
      yearNo: year,
      monthNo: month,
      method: toMethod(input.method),
      graceMinutes: input.graceMinutes,
      ratePerMinute: input.method === "fixed-minute" ? input.ratePerMinute : 0,
      employeeIds: null,
    })
    return unwrapResponse<{ created: number; updated: number; removed: number; totalAmount: number }>(res)
  },
}

// ---------------------------------------------------------------------------
// Shared mappers
// ---------------------------------------------------------------------------

interface ExtraOtDto {
  id: string
  employee: AttEmployeeRef
  date: string
  hours: number
  reason: string
  approvedBy?: string | null
  createdAt: string
}

function fromExtraOt(x: ExtraOtDto): ExtraOtEntry {
  return {
    id: x.id,
    employee: fromAtt(x.employee),
    date: x.date,
    hours: x.hours,
    reason: x.reason,
    approvedBy: x.approvedBy ?? "",
    createdAt: x.createdAt ? format(new Date(x.createdAt), "yyyy-MM-dd'T'HH:mm") : "",
  }
}

interface MaternityDto {
  id: string
  employee: PayEmployeeRef
  applicationDate: string
  expectedDelivery: string
  leaveFrom: string
  leaveTo: string
  avgDailyWage: number
  firstInstallment: number
  secondInstallment: number
  status: string
}

function fromMaternity(m: MaternityDto): MaternityBillRow {
  return {
    id: m.id,
    employee: fromPay(m.employee),
    applicationDate: m.applicationDate,
    expectedDelivery: m.expectedDelivery,
    leaveFrom: m.leaveFrom,
    leaveTo: m.leaveTo,
    avgDailyWage: m.avgDailyWage,
    firstInstallment: m.firstInstallment,
    secondInstallment: m.secondInstallment,
    status: m.status === "Fully Paid" ? "Fully Paid" : m.status === "First Paid" ? "First Paid" : "Pending",
  }
}

interface SalaryPaymentDto {
  id: string
  employeeId: string
  employeeCode: string
  name: string
  amount: number
  method: string
  reference?: string | null
  paidOn: string
}

function fromPayment(p: SalaryPaymentDto, month: string): SalaryPayment {
  return {
    id: p.id,
    employee: { ...blankEmployee(), entityId: p.employeeId, employeeId: p.employeeCode, nameEn: p.name },
    month,
    amount: p.amount,
    method: p.method === "Bank" ? "Bank" : p.method === "Mobile Banking" ? "Mobile Banking" : "Cash",
    reference: p.reference ?? "",
    paidOn: p.paidOn,
  }
}
