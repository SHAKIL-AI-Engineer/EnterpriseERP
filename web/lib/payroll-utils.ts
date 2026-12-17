import { companyService, type Company } from "@/lib/services/company";
import { payrollService } from "@/lib/services/payroll";
import type {
  SalarySheetRowDto,
  EmployeePayrollDto,
  DailySalarySheetRowDto,
  BankSheetRowDto,
} from "@/lib/services/payroll-types";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function monthName(month: number): string {
  return MONTH_NAMES[month - 1] ?? String(month);
}

export async function resolveCompanyGuid(companyId: number | string | undefined): Promise<string | undefined> {
  if (!companyId || companyId === "all") return undefined;
  const companies = await companyService.getAll();
  const numeric = typeof companyId === "number" ? companyId : parseInt(String(companyId), 10);
  const company = companies.find((c) => c.id === numeric);
  return company?.entityId;
}

export function companyGuidFromSelection(
  companies: Company[],
  selectedCompanyId: string,
): string | undefined {
  if (selectedCompanyId === "all") return undefined;
  return companies.find((c) => String(c.id) === selectedCompanyId)?.entityId;
}

/** Stable key for legacy UI rows that still reference periodId. */
export function payrollMonthKey(companyGuid: string, year: number, month: number): string {
  return `${companyGuid}:${year}:${month}`;
}

export function parsePayrollMonthKey(key: string): { companyId: string; year: number; month: number } | null {
  // Route params keep ':' URL-encoded (%3A), e.g. /payroll/payslip/<company>%3A2026%3A10/<employee>.
  let decoded = key;
  try {
    decoded = decodeURIComponent(key);
  } catch {
    // Malformed escape: fall through with the raw key.
  }
  const parts = decoded.split(":");
  if (parts.length !== 3) return null;
  const year = parseInt(parts[1], 10);
  const month = parseInt(parts[2], 10);
  if (!parts[0] || Number.isNaN(year) || Number.isNaN(month)) return null;
  return { companyId: parts[0], year, month };
}

/** Legacy table shape used by existing payroll pages. */
export interface MonthlySalarySheet {
  id: string;
  periodId: string;
  employeeId: string;
  employeeGuid: string;
  companyId?: number;
  employeeName: string;
  department: string;
  designation: string;
  year: number;
  month: number;
  monthName: string;
  grossSalary: number;
  basicSalary: number;
  houseRent: number;
  medicalAllowance: number;
  foodAllowance: number;
  conveyance: number;
  totalDays: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  holidays: number;
  weekendDays: number;
  otHours: number;
  otRate: number;
  otAmount: number;
  attendanceBonus: number;
  otherAllowances: number;
  totalEarning: number;
  absentDeduction: number;
  totalDeduction: number;
  netPayable: number;
  status: string;
  companyName?: string;
  joinedDate?: string;
  bankAccountNo?: string;
  bankName?: string;
  section?: string;
  line?: string;
  workingDays?: number;
  lateDays?: number;
  tiffinBill?: number;
  nightBill?: number;
  festivalBonus?: number;
  leaveEncashment?: number;
  lateDeduction?: number;
  advanceDeduction?: number;
  loanDeduction?: number;
  taxDeduction?: number;
  providentFund?: number;
  otherDeduction?: number;
  holidayBill?: number;
  /** Amounts paid for the days employed; differ from the monthly rates for joiners and leavers. */
  earned?: { basic: number; houseRent: number; medical: number; food: number; conveyance: number };
  /** Calendar days in the month. */
  periodDays?: number;
  /** Calendar days employed in the month (paid days). */
  paidDays?: number;
  employmentStart?: string;
  employmentEnd?: string;
}

export function mapSalarySheetRow(
  row: SalarySheetRowDto,
  periodId: string,
  year: number,
  month: number,
): MonthlySalarySheet {
  return {
    id: row.employeeId,
    periodId,
    employeeGuid: row.employeeId,
    employeeId: row.employeeCode ?? row.employeeId,
    employeeName: row.employeeName ?? "",
    department: row.departmentName ?? "",
    designation: row.designationName ?? "",
    year,
    month,
    monthName: monthName(month),
    grossSalary: row.grossSalary,
    basicSalary: row.basicSalary,
    houseRent: row.houseRent ?? 0,
    medicalAllowance: row.medicalAllowance ?? 0,
    foodAllowance: row.foodAllowance ?? 0,
    conveyance: row.conveyanceAllowance ?? 0,
    totalDays: row.totalDays,
    presentDays: row.presentDays,
    absentDays: row.absentDays,
    leaveDays: row.leaveDays ?? 0,
    holidays: row.holidayPresentDays ?? 0,
    weekendDays: row.weeklyOffPresentDays ?? 0,
    otHours: row.overtimeHours,
    otRate: row.overtimeRate ?? 0,
    otAmount: row.overtimeAmount,
    attendanceBonus: row.attendanceBonusAmount ?? 0,
    otherAllowances: 0,
    totalEarning: row.totalEarnings,
    absentDeduction: row.absentDeduction ?? 0,
    totalDeduction: row.totalDeduction,
    netPayable: row.netSalary,
    status: row.status,
    joinedDate: row.joinDate ?? undefined,
    bankAccountNo: row.bankAccountNo ?? undefined,
    bankName: row.bankName ?? undefined,
    section: row.sectionName ?? undefined,
    line: row.lineName ?? undefined,
    workingDays: row.workingDays,
    lateDays: row.lateDays,
    tiffinBill: row.tiffinBillAmount,
    nightBill: row.nightBillAmount,
    festivalBonus: row.festivalBonusAmount,
    leaveEncashment: row.earnLeaveEncashmentAmount,
    lateDeduction: row.lateDeduction,
    advanceDeduction: row.advanceDeduction,
    loanDeduction: row.loanDeduction,
    taxDeduction: row.taxDeduction,
    providentFund: row.providentFundDeduction,
    otherDeduction: row.otherDeduction,
    holidayBill: row.holidayBillAmount ?? 0,
    earned:
      row.earnedBasic == null
        ? undefined
        : {
            basic: row.earnedBasic ?? 0,
            houseRent: row.earnedHouseRent ?? 0,
            medical: row.earnedMedical ?? 0,
            food: row.earnedFood ?? 0,
            conveyance: row.earnedConveyance ?? 0,
          },
    periodDays: row.periodCalendarDays || undefined,
    paidDays: row.payableCalendarDays ?? undefined,
    employmentStart: row.employmentStartDate ?? undefined,
    employmentEnd: row.employmentEndDate ?? undefined,
  };
}

export function mapEmployeePayrollRow(
  row: EmployeePayrollDto,
  periodId: string,
  year: number,
  month: number,
  employeeMeta?: { code?: string; name?: string; department?: string; designation?: string },
): MonthlySalarySheet {
  return {
    id: row.id,
    periodId,
    employeeGuid: row.employeeId,
    employeeId: employeeMeta?.code ?? row.employeeId,
    employeeName: employeeMeta?.name ?? "",
    department: employeeMeta?.department ?? "",
    designation: employeeMeta?.designation ?? "",
    year,
    month,
    monthName: monthName(month),
    grossSalary: row.grossSalary,
    basicSalary: row.basicSalary,
    houseRent: 0,
    medicalAllowance: 0,
    foodAllowance: 0,
    conveyance: 0,
    totalDays: row.totalDays,
    presentDays: row.presentDays,
    absentDays: row.absentDays,
    leaveDays: row.leaveDays,
    holidays: 0,
    weekendDays: 0,
    otHours: row.overtimeHours,
    otRate: row.overtimeRate,
    otAmount: row.overtimeAmount,
    attendanceBonus: row.attendanceBonusAmount,
    otherAllowances: row.tiffinBillAmount + row.nightBillAmount,
    totalEarning: row.totalEarnings,
    absentDeduction: 0,
    totalDeduction: row.totalDeduction,
    netPayable: row.netSalary,
    status: row.status,
  };
}

export interface DailySalarySheet {
  id: string;
  employeeId: string;
  companyId: number;
  employeeName: string;
  department: string;
  designation: string;
  date: string;
  grossSalary: number;
  perDaySalary: number;
  attendanceStatus: string;
  otHours: number;
  otAmount: number;
  totalEarning: number;
  deduction: number;
  netPayable: number;
}

export function mapDailyRow(row: DailySalarySheetRowDto): DailySalarySheet {
  return {
    id: row.employeeId,
    employeeId: row.employeeCode ?? row.employeeId,
    companyId: 0,
    employeeName: row.employeeName ?? "",
    department: row.departmentName ?? "",
    designation: row.designationName ?? "",
    date: row.date,
    grossSalary: row.grossSalary,
    perDaySalary: row.perDaySalary,
    attendanceStatus: row.attendanceStatus,
    otHours: row.otHours,
    otAmount: row.otAmount,
    totalEarning: row.totalEarning,
    deduction: row.deduction,
    netPayable: row.netPayable,
  };
}

export interface BankSheet {
  id: string;
  employeeId: string;
  employeeName?: string;
  companyId: number;
  bankName: string;
  bankAccountNo: string;
  bankBranchName: string;
  netPayable: number;
  status: string;
  department: string;
}

export function mapBankSheetRow(row: BankSheetRowDto, employeeName?: string): BankSheet {
  return {
    id: row.employeeId,
    employeeId: row.employeeId,
    employeeName,
    companyId: 0,
    bankName: row.bankName,
    bankAccountNo: row.bankAccountNo,
    bankBranchName: "",
    netPayable: row.netSalary,
    status: "Processed",
    department: "",
  };
}
