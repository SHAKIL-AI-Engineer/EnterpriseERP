/**
 * HR / Attendance / Payroll document service.
 *
 * `hrKitApi` calls the real endpoints (see backend/docs/hr-ops-api.md) and maps
 * them to the kit types below; the pages only depend on these types.
 * Set NEXT_PUBLIC_HR_KIT_SAMPLE=1 to use the deterministic sample data instead
 * (handy for demos without a backend).
 *
 * Bangla values are stored in Bijoy (SutonnyMJ) encoding, as the rest of the
 * app expects. Literals are written in Unicode for readability and converted
 * once with `toBanglaBijoy`.
 */

import { addDays, eachDayOfInterval, endOfMonth, format, getDay, parseISO, startOfMonth } from "date-fns"
import { toBanglaBijoy } from "@/lib/bangla"
import { hrKitLive } from "./hr-kit-live"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface HrKitQuery {
  companyId?: string
  fromDate: string
  toDate: string
  departmentId?: string
  sectionId?: string
  designationId?: string
  searchTerm?: string
}

export interface KitEmployee {
  entityId: string
  employeeId: string
  cardNo: number
  nameEn: string
  /** Bijoy encoded. */
  nameBn: string
  /** Bijoy encoded. */
  fatherNameBn: string
  /** Bijoy encoded. */
  motherNameBn: string
  designation: string
  /** Bijoy encoded. */
  designationBn: string
  department: string
  section: string
  line: string
  grade: string
  gender: "Male" | "Female"
  shift: string
  joiningDate: string
  dateOfBirth: string
  phone: string
  /** Bijoy encoded. */
  addressBn: string
  grossSalary: number
  bankAccount: string
}

export interface SalaryBreakup {
  basic: number
  houseRent: number
  medical: number
  transport: number
  food: number
  gross: number
}

/** M = missing punch, NJ = before joining, SP = after separation, "" = no record for the day. */
export type DayCode = "P" | "L" | "A" | "W" | "H" | "LV" | "E" | "M" | "NJ" | "SP" | ""

export interface MonthlyAttendanceRow {
  employee: KitEmployee
  days: { date: string; code: DayCode; inTime?: string; outTime?: string }[]
  present: number
  late: number
  absent: number
  leave: number
  weekend: number
  holiday: number
  otHours: number
  /** HR joining date (yyyy-MM-dd). */
  joinDate?: string
  /** Last working day of an approved or completed separation. */
  separationDate?: string
  employmentStatus?: string
  /** First and last day employed in this month: the days salary is paid for. */
  employedFrom?: string
  employedTo?: string
  employedDays?: number
  missingPunch?: number
}

export interface MonthlyAttendanceSheet {
  rows: MonthlyAttendanceRow[]
  /** Employees whose joining date is in the month. */
  joined: number
  /** Employees whose last working day is in the month. */
  separated: number
}

export interface LateEarlyRecord {
  id: string
  employee: KitEmployee
  date: string
  shiftStart: string
  shiftEnd: string
  inTime: string
  outTime: string
  lateMinutes: number
  earlyMinutes: number
  reason?: string
  /** Accepted as a gate pass (not deducted). */
  approved?: boolean
}

export interface TransferRecord {
  id: string
  employee: KitEmployee
  date: string
  fromDepartment: string
  toDepartment: string
  fromSection: string
  toSection: string
  fromLine: string
  toLine: string
  fromDesignation: string
  toDesignation: string
  /** The widest change in the move; Other is a grade or supervisor change only. */
  type: "Transfer" | "Section Change" | "Line Change" | "Designation Change" | "Other"
  remarks: string
}

export interface SalaryRow {
  employee: KitEmployee
  breakup: SalaryBreakup
  workDays: number
  presentDays: number
  absentDays: number
  leaveDays: number
  absentDeduction: number
  otHours: number
  otRate: number
  otAmount: number
  attendanceBonus: number
  advance: number
  stamp: number
  earlyMinutes: number
  earlyDeduction: number
  netPayable: number
  /** Net before any early deduction (what the early-deduction preview subtracts from). */
  netBeforeEarly?: number
}

export interface OtRow {
  employee: KitEmployee
  date?: string
  inTime?: string
  outTime?: string
  regularOt: number
  extraOt: number
  otRate: number
  amount: number
}

export interface MaternityBillRow {
  id: string
  employee: KitEmployee
  applicationDate: string
  expectedDelivery: string
  leaveFrom: string
  leaveTo: string
  avgDailyWage: number
  firstInstallment: number
  secondInstallment: number
  status: "Pending" | "First Paid" | "Fully Paid"
}

export interface LeftLetterRow {
  id: string
  employee: KitEmployee
  lastPresentDate: string
  absentDays: number
  firstLetter?: string
  secondLetter?: string
  thirdLetter?: string
  stage: "Not sent" | "1st letter" | "2nd letter" | "Final (left)"
}

export type LeftLetterKind = "first" | "second" | "final"

export interface BonusRow {
  employee: KitEmployee
  basic: number
  gross: number
  serviceMonths: number
  percent: number
  amount: number
  stamp: number
  net: number
  bonusType: string
}

export interface FinalSettlementRow {
  id: string
  employee: KitEmployee
  separationType: "Resignation" | "Termination" | "Left" | "Retirement"
  lastWorkingDate: string
  serviceYears: number
  unpaidSalary: number
  earnLeaveDays: number
  earnLeaveAmount: number
  serviceBenefit: number
  noticePay: number
  otAmount: number
  deductions: number
  netPayable: number
  status: "Pending" | "Approved" | "Paid"
}

export interface ExtraOtEntry {
  id: string
  employee: KitEmployee
  date: string
  hours: number
  reason: string
  approvedBy: string
  createdAt: string
}

export interface RosterAssignment {
  employeeEntityId: string
  date: string
  shift: string
}

export interface SalaryPayment {
  id: string
  employee: KitEmployee
  month: string
  amount: number
  method: "Cash" | "Bank" | "Mobile Banking"
  reference: string
  paidOn: string
}

// ---------------------------------------------------------------------------
// Deterministic sample generator
// ---------------------------------------------------------------------------

function rng(seed: number) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h) || 1
}

const NAMES: [string, string, "Male" | "Female"][] = [
  ["Md. Rahim Uddin", "মোঃ রহিম উদ্দিন", "Male"],
  ["Mst. Rokeya Begum", "মোসাঃ রোকেয়া বেগম", "Female"],
  ["Md. Karim Hossain", "মোঃ করিম হোসেন", "Male"],
  ["Shahnaz Akter", "শাহনাজ আক্তার", "Female"],
  ["Md. Jamal Mia", "মোঃ জামাল মিয়া", "Male"],
  ["Nasima Khatun", "নাসিমা খাতুন", "Female"],
  ["Abdul Alim", "আব্দুল আলিম", "Male"],
  ["Rina Parvin", "রিনা পারভীন", "Female"],
  ["Md. Sohel Rana", "মোঃ সোহেল রানা", "Male"],
  ["Laily Begum", "লাইলী বেগম", "Female"],
  ["Md. Habibur Rahman", "মোঃ হাবিবুর রহমান", "Male"],
  ["Shirin Sultana", "শিরিন সুলতানা", "Female"],
  ["Md. Mizanur Rahman", "মোঃ মিজানুর রহমান", "Male"],
  ["Morjina Akter", "মর্জিনা আক্তার", "Female"],
  ["Md. Shafiqul Islam", "মোঃ শফিকুল ইসলাম", "Male"],
  ["Hasina Begum", "হাসিনা বেগম", "Female"],
  ["Md. Alamgir Kabir", "মোঃ আলমগীর কবির", "Male"],
  ["Ayesha Siddika", "আয়েশা সিদ্দিকা", "Female"],
  ["Md. Rubel Hossain", "মোঃ রুবেল হোসেন", "Male"],
  ["Jesmin Nahar", "জেসমিন নাহার", "Female"],
  ["Md. Anisur Rahman", "মোঃ আনিসুর রহমান", "Male"],
  ["Sumi Akter", "সুমি আক্তার", "Female"],
  ["Md. Nazrul Islam", "মোঃ নজরুল ইসলাম", "Male"],
  ["Parul Begum", "পারুল বেগম", "Female"],
  ["Md. Masud Rana", "মোঃ মাসুদ রানা", "Male"],
  ["Kulsum Akter", "কুলসুম আক্তার", "Female"],
  ["Md. Faruk Ahmed", "মোঃ ফারুক আহমেদ", "Male"],
  ["Rehana Parvin", "রেহানা পারভীন", "Female"],
  ["Md. Selim Reza", "মোঃ সেলিম রেজা", "Male"],
  ["Tania Akter", "তানিয়া আক্তার", "Female"],
  ["Md. Kamrul Hasan", "মোঃ কামরুল হাসান", "Male"],
  ["Beauty Akter", "বিউটি আক্তার", "Female"],
  ["Md. Shahidul Islam", "মোঃ শহিদুল ইসলাম", "Male"],
  ["Rupali Rani", "রুপালী রানী", "Female"],
  ["Md. Ibrahim Khalil", "মোঃ ইব্রাহিম খলিল", "Male"],
  ["Fatema Begum", "ফাতেমা বেগম", "Female"],
]

const FATHERS = ["আব্দুল মজিদ", "মোঃ আব্দুর রশিদ", "মোঃ সিরাজুল ইসলাম", "মোঃ নুরুল হক", "আব্দুল কাদের", "মোঃ আবুল কালাম"]
const MOTHERS = ["রহিমা বেগম", "সুফিয়া খাতুন", "আমেনা বেগম", "জাহানারা বেগম", "মমতাজ বেগম", "হালিমা খাতুন"]
const DISTRICTS = ["গাজীপুর", "ময়মনসিংহ", "টাঙ্গাইল", "জামালপুর", "রংপুর", "কুড়িগ্রাম", "নেত্রকোনা", "শেরপুর"]

export const KIT_DEPARTMENTS = ["Sewing", "Cutting", "Finishing", "Quality", "Admin & HR"] as const

const ROLES: Record<string, { en: string; bn: string; grade: string; gross: [number, number] }[]> = {
  Sewing: [
    { en: "Sewing Operator", bn: "সেলাই অপারেটর", grade: "Grade-4", gross: [12500, 13800] },
    { en: "Jr. Sewing Operator", bn: "জুনিয়র সেলাই অপারেটর", grade: "Grade-5", gross: [12500, 12900] },
    { en: "Line Chief", bn: "লাইন চীফ", grade: "Staff", gross: [22000, 30000] },
  ],
  Cutting: [
    { en: "Cutter Man", bn: "কাটার ম্যান", grade: "Grade-3", gross: [13200, 14500] },
    { en: "Cutting Helper", bn: "কাটিং হেলপার", grade: "Grade-7", gross: [12500, 12500] },
  ],
  Finishing: [
    { en: "Iron Man", bn: "আয়রন ম্যান", grade: "Grade-4", gross: [12800, 13600] },
    { en: "Folding Man", bn: "ফোল্ডিং ম্যান", grade: "Grade-5", gross: [12500, 13100] },
  ],
  Quality: [{ en: "Quality Inspector", bn: "কোয়ালিটি ইন্সপেক্টর", grade: "Grade-3", gross: [13500, 15500] }],
  "Admin & HR": [{ en: "HR Assistant", bn: "এইচ আর সহকারী", grade: "Staff", gross: [18000, 24000] }],
}

const SECTIONS: Record<string, string[]> = {
  Sewing: ["Sewing-A", "Sewing-B"],
  Cutting: ["Cutting"],
  Finishing: ["Finishing"],
  Quality: ["Quality"],
  "Admin & HR": ["HR"],
}

const SHIFTS = ["General (08:00-17:00)", "Day (08:00-20:00)", "Night (20:00-08:00)"]

export const KIT_SHIFTS = ["General", "Day", "Night", "Off"] as const

function buildEmployees(): KitEmployee[] {
  const r = rng(20251)
  return NAMES.map(([en, bn, gender], i) => {
    const dept = KIT_DEPARTMENTS[i % KIT_DEPARTMENTS.length]
    const roles = ROLES[dept]
    const role = roles[Math.floor(r() * roles.length)]
    const gross = Math.round((role.gross[0] + r() * (role.gross[1] - role.gross[0])) / 50) * 50
    const join = addDays(new Date(2016, 0, 1), Math.floor(r() * 3200))
    const dob = addDays(new Date(1985, 0, 1), Math.floor(r() * 5800))
    const sections = SECTIONS[dept]
    return {
      entityId: `emp-${1001 + i}`,
      employeeId: `E${String(1001 + i).padStart(5, "0")}`,
      cardNo: 5100 + i * 7,
      nameEn: en,
      nameBn: toBanglaBijoy(bn),
      fatherNameBn: toBanglaBijoy(FATHERS[i % FATHERS.length]),
      motherNameBn: toBanglaBijoy(MOTHERS[i % MOTHERS.length]),
      designation: role.en,
      designationBn: toBanglaBijoy(role.bn),
      department: dept,
      section: sections[i % sections.length],
      line: dept === "Sewing" ? `Line-${(i % 6) + 1}` : "—",
      grade: role.grade,
      gender,
      shift: SHIFTS[i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0],
      joiningDate: format(join, "yyyy-MM-dd"),
      dateOfBirth: format(dob, "yyyy-MM-dd"),
      phone: `01${7 + (i % 3)}${String(10000000 + Math.floor(r() * 89999999)).slice(0, 8)}`,
      addressBn: toBanglaBijoy(`গ্রামঃ ${["চরপাড়া", "কালিয়াকৈর", "বাঘের বাজার", "মাওনা"][i % 4]}, জেলাঃ ${DISTRICTS[i % DISTRICTS.length]}`),
      grossSalary: gross,
      bankAccount: `20501${String(4400000 + i * 137).padStart(8, "0")}`,
    }
  })
}

const EMPLOYEES = buildEmployees()

/** Bangladesh garment wage structure (2023 gazette): medical, transport and food are fixed. */
export function salaryBreakup(gross: number): SalaryBreakup {
  const medical = 750
  const transport = 450
  const food = 1250
  const basic = Math.round((gross - medical - transport - food) / 1.5)
  return { basic, houseRent: gross - medical - transport - food - basic, medical, transport, food, gross }
}

export function otRate(basic: number) {
  // Labour Act: 2 × hourly basic, hourly basic = basic / 208
  return Math.round(((basic / 208) * 2) * 100) / 100
}

function filterEmployees(q?: Partial<HrKitQuery>) {
  const term = q?.searchTerm?.trim().toLowerCase()
  return EMPLOYEES.filter((e) => {
    if (!term) return true
    return (
      e.employeeId.toLowerCase().includes(term) ||
      e.nameEn.toLowerCase().includes(term) ||
      String(e.cardNo).includes(term) ||
      e.department.toLowerCase().includes(term) ||
      e.designation.toLowerCase().includes(term)
    )
  })
}

const delay = <T,>(value: T, ms = 250) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))

function monthDays(month: string) {
  const start = startOfMonth(parseISO(`${month}-01`))
  return eachDayOfInterval({ start, end: endOfMonth(start) })
}

function rangeDays(from: string, to: string) {
  const a = parseISO(from)
  const b = parseISO(to)
  return a <= b ? eachDayOfInterval({ start: a, end: b }) : [a]
}

function hm(minutes: number) {
  const h = Math.floor(minutes / 60) % 24
  const m = minutes % 60
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

function monthlyAttendance(month: string, q?: Partial<HrKitQuery>): MonthlyAttendanceRow[] {
  const days = monthDays(month)
  return filterEmployees(q).map((employee) => {
    const r = rng(hash(`${month}-${employee.entityId}`))
    let present = 0, late = 0, absent = 0, leave = 0, weekend = 0, holiday = 0, otHours = 0
    const cells = days.map((d) => {
      const date = format(d, "yyyy-MM-dd")
      if (getDay(d) === 5) {
        weekend++
        return { date, code: "W" as DayCode }
      }
      if (d.getDate() === 16) {
        holiday++
        return { date, code: "H" as DayCode }
      }
      const x = r()
      if (x < 0.04) {
        absent++
        return { date, code: "A" as DayCode }
      }
      if (x < 0.07) {
        leave++
        return { date, code: "LV" as DayCode }
      }
      const isLate = x > 0.9
      const inMin = 8 * 60 - 12 + Math.floor(r() * 10) + (isLate ? 15 + Math.floor(r() * 25) : 0)
      const ot = r() > 0.35 ? 2 : r() > 0.5 ? 1 : 0
      otHours += ot
      const outMin = 17 * 60 + ot * 60 + Math.floor(r() * 9)
      if (isLate) late++
      else present++
      return { date, code: (isLate ? "L" : "P") as DayCode, inTime: hm(inMin), outTime: hm(outMin) }
    })
    return { employee, days: cells, present, late, absent, leave, weekend, holiday, otHours }
  })
}

// ---------------------------------------------------------------------------
// Public API (stubs)
// ---------------------------------------------------------------------------

const hrKitSample = {
  /** API: GET /api/v1/employees?companyId&search — swap for employeeService.getEmployees. */
  searchEmployees: (q?: Partial<HrKitQuery>) => delay(filterEmployees(q), 150),

  /** API: GET /api/v1/attendance/monthly-sheet?companyId&month */
  getMonthlyAttendance: (month: string, q?: Partial<HrKitQuery>) => delay(monthlyAttendance(month, q)),

  /** API: GET /api/v1/attendance/monthly-sheet (rows plus the month's joiners and separations). */
  getMonthlyAttendanceSheet: (month: string, q?: Partial<HrKitQuery>): Promise<MonthlyAttendanceSheet> => {
    const rows = monthlyAttendance(month, q).map((r) => ({ ...r, joinDate: r.employee.joiningDate, employedDays: r.days.length }))
    return delay({ rows, joined: rows.filter((r) => r.joinDate?.startsWith(month)).length, separated: 0 })
  },

  /** API: GET /api/v1/attendance/late-early?companyId&fromDate&toDate */
  getLateEarly: async (q: HrKitQuery): Promise<LateEarlyRecord[]> => {
    const out: LateEarlyRecord[] = []
    for (const d of rangeDays(q.fromDate, q.toDate)) {
      if (getDay(d) === 5) continue
      const date = format(d, "yyyy-MM-dd")
      for (const employee of filterEmployees(q)) {
        const r = rng(hash(`${date}-${employee.entityId}-le`))
        const x = r()
        if (x > 0.32) continue
        const late = x < 0.2 ? 5 + Math.floor(r() * 50) : 0
        const early = x >= 0.14 ? 10 + Math.floor(r() * 80) : 0
        if (!late && !early) continue
        out.push({
          id: `${date}-${employee.entityId}`,
          employee,
          date,
          shiftStart: "08:00",
          shiftEnd: "17:00",
          inTime: hm(8 * 60 + late),
          outTime: hm(17 * 60 - early),
          lateMinutes: late,
          earlyMinutes: early,
          reason: early ? ["Sick", "Family emergency", "Gate pass", ""][Math.floor(r() * 4)] : undefined,
        })
      }
    }
    return delay(out)
  },

  /** API: GET /api/v1/hr/transfers?companyId&fromDate&toDate (transferService.list could back this) */
  getTransfers: async (q: HrKitQuery): Promise<TransferRecord[]> => {
    const days = rangeDays(q.fromDate, q.toDate)
    const list = filterEmployees(q).filter((_, i) => i % 4 === 1)
    return delay(
      list.map((employee, i) => {
        const r = rng(hash(`${employee.entityId}-tr`))
        const to = KIT_DEPARTMENTS[(KIT_DEPARTMENTS.indexOf(employee.department as (typeof KIT_DEPARTMENTS)[number]) + 1) % KIT_DEPARTMENTS.length]
        const type = (["Transfer", "Line Change", "Designation Change"] as const)[i % 3]
        return {
          id: `tr-${employee.entityId}`,
          employee,
          date: format(days[Math.floor(r() * days.length)], "yyyy-MM-dd"),
          fromDepartment: employee.department,
          toDepartment: type === "Transfer" ? to : employee.department,
          fromSection: employee.section,
          toSection: type === "Transfer" ? SECTIONS[to][0] : employee.section,
          fromLine: employee.line,
          toLine: type === "Line Change" ? `Line-${(i % 6) + 2}` : employee.line,
          fromDesignation: employee.designation,
          toDesignation: type === "Designation Change" ? `Senior ${employee.designation}` : employee.designation,
          type,
          remarks: ["Production requirement", "Skill matching", "Employee request", ""][i % 4],
        }
      }),
    )
  },

  /** API: GET /api/v1/payroll/salary-sheet?companyId&month (payrollService.getMonthlySheet when wired) */
  getSalaryRows: async (month: string, q?: Partial<HrKitQuery>, opts?: { earlyDeductionPerMinute?: number }): Promise<SalaryRow[]> => {
    const attendance = monthlyAttendance(month, q)
    return delay(
      attendance.map((a) => {
        const breakup = salaryBreakup(a.employee.grossSalary)
        const r = rng(hash(`${month}-${a.employee.entityId}-sal`))
        const totalDays = a.days.length
        const absentDeduction = Math.round((breakup.basic / totalDays) * a.absent)
        const rate = otRate(breakup.basic)
        const otAmount = Math.round(a.otHours * rate)
        const attendanceBonus = a.absent === 0 && a.late <= 2 ? 700 : 0
        const advance = r() > 0.85 ? 1000 * (1 + Math.floor(r() * 3)) : 0
        const stamp = 10
        const earlyMinutes = r() > 0.7 ? Math.floor(r() * 180) : 0
        const earlyDeduction = opts?.earlyDeductionPerMinute ? Math.round(earlyMinutes * opts.earlyDeductionPerMinute) : 0
        const netPayable = breakup.gross - absentDeduction + otAmount + attendanceBonus - advance - stamp - earlyDeduction
        return {
          employee: a.employee,
          breakup,
          workDays: totalDays - a.weekend - a.holiday,
          presentDays: a.present + a.late,
          absentDays: a.absent,
          leaveDays: a.leave,
          absentDeduction,
          otHours: a.otHours,
          otRate: rate,
          otAmount,
          attendanceBonus,
          advance,
          stamp,
          earlyMinutes,
          earlyDeduction,
          netPayable,
        }
      }),
    )
  },

  /** API: GET /api/v1/attendance/ot-sheet?companyId&fromDate&toDate */
  getOtRows: async (q: HrKitQuery, perDay: boolean): Promise<OtRow[]> => {
    const out: OtRow[] = []
    const days = rangeDays(q.fromDate, q.toDate).filter((d) => getDay(d) !== 5)
    for (const employee of filterEmployees(q)) {
      const rate = otRate(salaryBreakup(employee.grossSalary).basic)
      let sumReg = 0, sumExtra = 0
      for (const d of days) {
        const r = rng(hash(`${format(d, "yyyy-MM-dd")}-${employee.entityId}-ot`))
        const reg = r() > 0.35 ? 2 : r() > 0.5 ? 1 : 0
        const extra = r() > 0.85 ? 1 + Math.floor(r() * 3) : 0
        if (perDay && (reg || extra)) {
          out.push({
            employee,
            date: format(d, "yyyy-MM-dd"),
            inTime: hm(7 * 60 + 52 + Math.floor(r() * 8)),
            outTime: hm(17 * 60 + (reg + extra) * 60 + Math.floor(r() * 9)),
            regularOt: reg,
            extraOt: extra,
            otRate: rate,
            amount: Math.round((reg + extra) * rate),
          })
        }
        sumReg += reg
        sumExtra += extra
      }
      if (!perDay) out.push({ employee, regularOt: sumReg, extraOt: sumExtra, otRate: rate, amount: Math.round((sumReg + sumExtra) * rate) })
    }
    return delay(out)
  },

  /** API: GET /api/v1/payroll/maternity-bills?companyId */
  getMaternityBills: async (q?: Partial<HrKitQuery>): Promise<MaternityBillRow[]> => {
    const list = filterEmployees(q).filter((e) => e.gender === "Female").slice(0, 7)
    return delay(
      list.map((employee, i) => {
        const app = addDays(new Date(2026, 6, 1), i * 19)
        const delivery = addDays(app, 70)
        const leaveFrom = addDays(delivery, -56)
        const leaveTo = addDays(delivery, 55)
        // Labour Act §48: average daily wage of the last 3 months × 112 days, paid in two installments.
        const avgDailyWage = Math.round(((employee.grossSalary + 1800) * 3) / 78)
        const half = avgDailyWage * 56
        const status = (["Pending", "First Paid", "Fully Paid"] as const)[i % 3]
        return {
          id: `mat-${employee.entityId}`,
          employee,
          applicationDate: format(app, "yyyy-MM-dd"),
          expectedDelivery: format(delivery, "yyyy-MM-dd"),
          leaveFrom: format(leaveFrom, "yyyy-MM-dd"),
          leaveTo: format(leaveTo, "yyyy-MM-dd"),
          avgDailyWage,
          firstInstallment: half,
          secondInstallment: half,
          status,
        }
      }),
    )
  },

  /** API: GET /api/v1/hr/left-letters?companyId */
  getLeftLetters: async (q?: Partial<HrKitQuery>): Promise<LeftLetterRow[]> => {
    const list = filterEmployees(q).filter((_, i) => i % 5 === 3)
    return delay(
      list.map((employee, i) => {
        const last = addDays(new Date(2026, 10, 1), i * 3)
        const absentDays = 10 + i * 4
        const stage = (["Not sent", "1st letter", "2nd letter", "Final (left)"] as const)[i % 4]
        return {
          id: `left-${employee.entityId}`,
          employee,
          lastPresentDate: format(last, "yyyy-MM-dd"),
          absentDays,
          firstLetter: i % 4 >= 1 ? format(addDays(last, 11), "yyyy-MM-dd") : undefined,
          secondLetter: i % 4 >= 2 ? format(addDays(last, 22), "yyyy-MM-dd") : undefined,
          thirdLetter: i % 4 >= 3 ? format(addDays(last, 33), "yyyy-MM-dd") : undefined,
          stage,
        }
      }),
    )
  },

  /** API: GET /api/v1/payroll/bonus?companyId&type */
  getBonusRows: async (bonusType: string, q?: Partial<HrKitQuery>, asOf = "2026-12-01"): Promise<BonusRow[]> => {
    const ref = parseISO(asOf)
    return delay(
      filterEmployees(q).map((employee) => {
        const b = salaryBreakup(employee.grossSalary)
        const join = parseISO(employee.joiningDate)
        const serviceMonths = Math.max(0, (ref.getFullYear() - join.getFullYear()) * 12 + ref.getMonth() - join.getMonth())
        const percent = serviceMonths >= 12 ? 100 : serviceMonths >= 6 ? 50 : 0
        const amount = Math.round((b.basic * percent) / 100)
        const stamp = amount > 0 ? 10 : 0
        return { employee, basic: b.basic, gross: b.gross, serviceMonths, percent, amount, stamp, net: amount - stamp, bonusType }
      }),
    )
  },

  /** API: GET /api/v1/final-settlements/report?companyId (payrollService.getFinalSettlements has the summary) */
  getFinalSettlements: async (q?: Partial<HrKitQuery>): Promise<FinalSettlementRow[]> => {
    const list = filterEmployees(q).filter((_, i) => i % 6 === 2)
    return delay(
      list.map((employee, i) => {
        const b = salaryBreakup(employee.grossSalary)
        const last = addDays(new Date(2026, 9, 10), i * 9)
        const serviceYears = Math.max(0, Math.floor((last.getTime() - parseISO(employee.joiningDate).getTime()) / (365.25 * 86400000)))
        const separationType = (["Resignation", "Termination", "Left", "Retirement"] as const)[i % 4]
        const perDayGross = Math.round(b.gross / 30)
        const unpaidSalary = perDayGross * (last.getDate())
        const earnLeaveDays = 4 + (i % 9)
        const earnLeaveAmount = earnLeaveDays * perDayGross
        const serviceBenefit = separationType === "Left" ? 0 : Math.round((b.basic / 30) * (serviceYears >= 10 ? 30 : 14) * serviceYears)
        const noticePay = separationType === "Termination" ? b.basic * 4 : 0
        const otAmount = 600 + i * 120
        const deductions = separationType === "Left" ? b.basic : 0
        const netPayable = unpaidSalary + earnLeaveAmount + serviceBenefit + noticePay + otAmount - deductions
        return {
          id: `fs-${employee.entityId}`,
          employee,
          separationType,
          lastWorkingDate: format(last, "yyyy-MM-dd"),
          serviceYears,
          unpaidSalary,
          earnLeaveDays,
          earnLeaveAmount,
          serviceBenefit,
          noticePay,
          otAmount,
          deductions,
          netPayable,
          status: (["Pending", "Approved", "Paid"] as const)[i % 3],
        }
      }),
    )
  },

  /** API: GET /api/v1/attendance/extra-ot?companyId&fromDate&toDate */
  getExtraOtEntries: async (companyId?: string): Promise<ExtraOtEntry[]> => {
    void companyId
    const today = new Date()
    return delay(
      EMPLOYEES.slice(0, 6).map((employee, i) => ({
        id: `xot-${i}`,
        employee,
        date: format(addDays(today, -i - 1), "yyyy-MM-dd"),
        hours: 1 + (i % 3),
        reason: ["Shipment urgency", "Re-work", "Sample making"][i % 3],
        approvedBy: "Production Manager",
        createdAt: format(addDays(today, -i - 1), "yyyy-MM-dd'T'HH:mm"),
      })),
    )
  },

  /** API: GET /api/v1/attendance/roster?companyId&fromDate&toDate (legacy rosterService.getRosters) */
  getRoster: async (fromDate: string, days: number, q?: Partial<HrKitQuery>): Promise<RosterAssignment[]> => {
    const out: RosterAssignment[] = []
    const start = parseISO(fromDate)
    filterEmployees(q).forEach((employee, idx) => {
      for (let i = 0; i < days; i++) {
        const d = addDays(start, i)
        const shift = getDay(d) === 5 ? "Off" : idx % 7 === 0 ? "Night" : idx % 3 === 0 ? "Day" : "General"
        out.push({ employeeEntityId: employee.entityId, date: format(d, "yyyy-MM-dd"), shift })
      }
    })
    return delay(out)
  },

  /** API: GET /api/v1/payroll/salary-payments?companyId&month */
  getSalaryPayments: async (month: string, companyId?: string): Promise<SalaryPayment[]> => {
    void companyId
    return delay(
      EMPLOYEES.slice(0, 9).map((employee, i) => ({
        id: `pay-${month}-${i}`,
        employee,
        month,
        amount: employee.grossSalary - 10,
        method: (["Cash", "Bank", "Mobile Banking"] as const)[i % 3],
        reference: i % 3 === 0 ? "" : `TRX${8800120 + i * 31}`,
        paidOn: format(addDays(parseISO(`${month}-01`), 37 + (i % 3)), "yyyy-MM-dd"),
      })),
    )
  },

  createExtraOt: async (input: { employee: KitEmployee; date: string; hours: number; reason: string; companyId?: string }): Promise<ExtraOtEntry> =>
    delay({ employee: input.employee, date: input.date, hours: input.hours, reason: input.reason, id: `xot-${hash(JSON.stringify(input))}`, approvedBy: "Current user", createdAt: format(new Date(), "yyyy-MM-dd'T'HH:mm") }, 300),
  deleteExtraOt: async (id: string, companyId?: string): Promise<void> => {
    void id
    void companyId
    await delay(null, 200)
  },
  saveRoster: async (companyId: string | undefined, cells: RosterAssignment[]): Promise<{ created: number; updated: number }> => {
    void companyId
    return delay({ created: cells.length, updated: 0 }, 300)
  },
  approveEarlyDepartures: async (companyId: string | undefined, ids: string[]): Promise<{ approved: number; skipped: number }> => {
    void companyId
    return delay({ approved: ids.length, skipped: 0 }, 300)
  },
  issueLeftLetter: async (row: LeftLetterRow, kind: LeftLetterKind, companyId?: string): Promise<string> => {
    void row
    void kind
    void companyId
    return delay(format(new Date(), "yyyy-MM-dd"), 200)
  },
  payMaternityInstallment: async (row: MaternityBillRow, companyId?: string): Promise<MaternityBillRow> => {
    void companyId
    return delay({ ...row, status: row.status === "Pending" ? "First Paid" : "Fully Paid" } as MaternityBillRow, 200)
  },
  createMaternityBill: async (input: { employee: KitEmployee; applicationDate: string; expectedDelivery: string; companyId?: string }): Promise<MaternityBillRow> => {
    const delivery = parseISO(input.expectedDelivery)
    const avgDailyWage = Math.round(input.employee.grossSalary / 30)
    return delay({
      id: `mat-${hash(JSON.stringify(input))}`,
      employee: input.employee,
      applicationDate: input.applicationDate,
      expectedDelivery: input.expectedDelivery,
      leaveFrom: format(addDays(delivery, -56), "yyyy-MM-dd"),
      leaveTo: format(addDays(delivery, 55), "yyyy-MM-dd"),
      avgDailyWage,
      firstInstallment: avgDailyWage * 56,
      secondInstallment: avgDailyWage * 56,
      status: "Pending" as const,
    }, 300)
  },
  recordSalaryPayment: async (input: { employee: KitEmployee; month: string; amount: number; method: SalaryPayment["method"]; reference: string; paidOn: string; companyId?: string }): Promise<SalaryPayment> => {
    const { companyId, ...rest } = input
    void companyId
    return delay({ ...rest, id: `pay-${hash(JSON.stringify(rest))}` }, 300)
  },
  applyEarlyDeduction: async (input: EarlyDeductionInput): Promise<{ created: number; updated: number; removed: number; totalAmount: number }> => {
    void input
    return delay({ created: 0, updated: 0, removed: 0, totalAmount: 0 }, 300)
  },
}

export interface EarlyDeductionInput {
  companyId?: string
  month: string
  method: "basic-minute" | "gross-minute" | "fixed-minute" | "half-day"
  graceMinutes: number
  ratePerMinute: number
}

export const HR_KIT_SAMPLE_MODE = process.env.NEXT_PUBLIC_HR_KIT_SAMPLE === "1"

/** Designation (English) → Bangla, Bijoy encoded. Used for letters until HR stores Bangla designations. */
export function designationBnFor(designation: string): string {
  for (const list of Object.values(ROLES)) {
    const hit = list.find((r) => r.en.toLowerCase() === designation.trim().toLowerCase())
    if (hit) return toBanglaBijoy(hit.bn)
  }
  return ""
}

export const hrKitApi: typeof hrKitSample = HR_KIT_SAMPLE_MODE ? hrKitSample : hrKitLive
