/** PayrollService API DTOs (camelCase JSON). */

export type SalaryProcessingMode = "FullCompliance" | "NonCompliance" | "MultiSalaryOt";

export interface SalarySheetRowDto {
  employeeId: string;
  employeeCode?: string | null;
  employeeName?: string | null;
  departmentName?: string | null;
  designationName?: string | null;
  grossSalary: number;
  basicSalary: number;
  totalDays: number;
  presentDays: number;
  absentDays: number;
  overtimeHours: number;
  overtimeAmount: number;
  totalEarnings: number;
  totalDeduction: number;
  netSalary: number;
  status: string;
  // Full breakdown (optional: older backends omit them).
  sectionName?: string | null;
  lineName?: string | null;
  joinDate?: string | null;
  bankName?: string | null;
  bankAccountNo?: string | null;
  houseRent?: number;
  medicalAllowance?: number;
  foodAllowance?: number;
  conveyanceAllowance?: number;
  workingDays?: number;
  leaveDays?: number;
  lateDays?: number;
  holidayPresentDays?: number;
  weeklyOffPresentDays?: number;
  overtimeRate?: number;
  tiffinBillAmount?: number;
  nightBillAmount?: number;
  holidayBillAmount?: number;
  /** Paid for the days employed (payslip earnings lines); null for months without lines. */
  earnedBasic?: number | null;
  earnedHouseRent?: number | null;
  earnedMedical?: number | null;
  earnedFood?: number | null;
  earnedConveyance?: number | null;
  periodCalendarDays?: number;
  payableCalendarDays?: number | null;
  employmentStartDate?: string | null;
  employmentEndDate?: string | null;
  attendanceBonusAmount?: number;
  festivalBonusAmount?: number;
  earnLeaveEncashmentAmount?: number;
  absentDeduction?: number;
  lateDeduction?: number;
  advanceDeduction?: number;
  loanDeduction?: number;
  taxDeduction?: number;
  providentFundDeduction?: number;
  otherDeduction?: number;
}

export interface PayrollSummaryDto {
  companyId: string;
  yearNo: number;
  monthNo: number;
  totalEmployees: number;
  grossSalary: number;
  totalEarnings: number;
  totalDeduction: number;
  netSalary: number;
  status: string;
}

export interface SummaryGroupDto {
  name: string;
  totalGrossSalary: number;
  totalOTAmount: number;
  totalDeductions: number;
  totalNetPayable: number;
  employeeCount: number;
}

export interface PayrollSummaryBreakdownDto {
  summary: PayrollSummaryDto;
  departmentSummaries: SummaryGroupDto[];
  sectionSummaries: SummaryGroupDto[];
  lineSummaries: SummaryGroupDto[];
  groupSummaries: SummaryGroupDto[];
}

export interface EmployeePayrollDto {
  id: string;
  companyId: string;
  yearNo: number;
  monthNo: number;
  payrollRunId: string;
  employeeId: string;
  processingMode: string;
  salaryCalculationType: string;
  overtimeCalculationType?: string | null;
  grossSalary: number;
  basicSalary: number;
  totalDays: number;
  workingDays: number;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  leaveWithoutPayDays: number;
  lateDays: number;
  overtimeHours: number;
  overtimeRate: number;
  overtimeAmount: number;
  tiffinBillAmount: number;
  nightBillAmount: number;
  attendanceBonusAmount: number;
  festivalBonusAmount: number;
  earnLeaveEncashmentAmount: number;
  totalEarnings: number;
  totalDeduction: number;
  netSalary: number;
  status: string;
  earnings: PayrollEarningDto[];
  deductions: PayrollDeductionDto[];
}

export interface PayrollEarningDto {
  earningCode: string;
  earningName: string;
  amount: number;
  isManual: boolean;
  remarks?: string | null;
}

export interface PayrollDeductionDto {
  deductionCode: string;
  deductionName: string;
  amount: number;
  isManual: boolean;
  remarks?: string | null;
}

export interface PayslipDto {
  payroll: EmployeePayrollDto;
  periodSummary: PayrollSummaryDto;
}

export interface BankSheetRowDto {
  employeeId: string;
  bankAccountNo: string;
  bankName: string;
  netSalary: number;
}

export interface SalaryStructureDto {
  id: string;
  companyId: string;
  structureCode: string;
  structureName: string;
  gradeId?: string | null;
  isActive: boolean;
  components: SalaryStructureComponentDto[];
}

export interface SalaryStructureComponentDto {
  id: string;
  companyId: string;
  salaryStructureId: string;
  componentCode: string;
  componentName: string;
  componentType: string;
  calculationType: string;
  amount: number;
  percentage: number;
  basedOnComponentCode?: string | null;
  isTaxable: boolean;
  isActive: boolean;
}

export interface EmployeeSalaryDto {
  id: string;
  companyId: string;
  employeeId: string;
  salaryStructureId?: string | null;
  salaryCalculationType: string;
  grossSalary: number;
  basicSalary: number;
  houseRent: number;
  medicalAllowance: number;
  conveyanceAllowance: number;
  foodAllowance: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
  isCurrent: boolean;
}

export interface SalaryAdvanceDto {
  id: string;
  companyId: string;
  employeeId: string;
  advanceNo: string;
  advanceAmount: number;
  paidAmount: number;
  balanceAmount: number;
  advanceDate: string;
  installmentAmount: number;
  status: string;
  deductionStartYear?: number;
  deductionStartMonth?: number;
  remarks?: string | null;
  reviewRemarks?: string | null;
  approvedAt?: string | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  departmentName?: string | null;
  sectionName?: string | null;
  designationName?: string | null;
  installmentCount?: number;
  installmentsPaid?: number;
  nextDueYear?: number | null;
  nextDueMonth?: number | null;
  lastDueYear?: number | null;
  lastDueMonth?: number | null;
}

export interface SalaryAdvanceListQuery {
  companyId: string;
  /** Pending, Active (approved or running), Closed, Rejected */
  status?: string | null;
  /** Year / month the advance was given. */
  year?: number | null;
  month?: number | null;
  openOnly?: boolean;
  employee?: PayrollEmployeeFilter | null;
}

export interface SalaryAdvanceListDto {
  items: SalaryAdvanceDto[];
  pending: number;
  active: number;
  closed: number;
  rejected: number;
  totalAdvanced: number;
  totalRepaid: number;
  totalBalance: number;
  dueThisMonth: number;
}

export interface SalaryAdvanceInstallmentDto {
  id: string;
  yearNo: number;
  monthNo: number;
  installmentAmount: number;
  paidAmount: number;
  /** Planned (not approved yet), Pending, Deducted */
  status: string;
  isLocked: boolean;
}

export interface SalaryAdvanceRequest {
  companyId: string;
  employeeId: string;
  advanceNo?: string;
  advanceAmount: number;
  advanceDate: string;
  deductionStartMonth: number;
  deductionStartYear: number;
  installmentAmount: number;
  remarks?: string | null;
}

export interface SalaryAdvanceSummaryDto {
  totalCount: number;
  totalAmount: number;
  totalBalance: number;
  approvedCount: number;
  pendingCount: number;
}

export interface SalaryIncrementDto {
  id: string;
  companyId: string;
  employeeId: string;
  oldGrossSalary: number;
  newGrossSalary: number;
  incrementAmount: number;
  incrementPercentage: number;
  effectiveFrom: string;
  status: string;
  oldBasicSalary?: number;
  newBasicSalary?: number;
  reason?: string | null;
  requestedAt?: string | null;
  approvedAt?: string | null;
}

export interface AllowanceBillDto {
  id: string;
  companyId: string;
  employeeId: string;
  allowanceType: string;
  billDate: string;
  quantity: number;
  rate: number;
  amount: number;
  status: string;
  remarks?: string | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  departmentName?: string | null;
  sectionName?: string | null;
  designationName?: string | null;
  reviewRemarks?: string | null;
  /** The bill's salary month is approved or paid. */
  isLocked?: boolean;
}

export interface DeductionDto {
  id: string;
  companyId: string;
  employeeId: string;
  deductionType: string;
  /** For OT and Absent: calculated at salary processing (0 until then). */
  amount: number;
  yearNo: number;
  monthNo: number;
  status: string;
  remarks?: string | null;
  /** OT: hours. Absent: days. */
  quantity?: number | null;
  /** Rate used at the last salary processing. */
  rate?: number | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  departmentName?: string | null;
  sectionName?: string | null;
  designationName?: string | null;
  isLocked?: boolean;
  createdAt?: string | null;
}

/** employeeIds: only these employees (department/section/designation/line filters resolved through HR). */
export interface PayrollEmployeeFilter {
  employeeIds?: string[] | null;
  search?: string | null;
}

export interface BulkReviewResult {
  done: number;
  skipped: number;
  messages: string[];
}

export interface AllowanceBillListDto {
  items: AllowanceBillDto[];
  pending: number;
  approved: number;
  rejected: number;
  approvedAmount: number;
  pendingAmount: number;
}

export interface DeductionSummaryDto {
  deductionType: string;
  count: number;
  amount: number;
  quantity: number;
}

export interface DeductionListDto {
  items: DeductionDto[];
  summary: DeductionSummaryDto[];
}

export interface PunishmentDto {
  id: string;
  companyId: string;
  employeeId: string;
  punishmentNo: string;
  incidentDate: string;
  punishmentType: string;
  reason: string;
  details?: string | null;
  fineAmount: number;
  deductYear?: number | null;
  deductMonth?: number | null;
  suspensionFrom?: string | null;
  suspensionTo?: string | null;
  status: string;
  createdAt: string;
  reviewedAt?: string | null;
  reviewRemarks?: string | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  departmentName?: string | null;
  sectionName?: string | null;
  designationName?: string | null;
  isLocked?: boolean;
}

export interface PunishmentRequest {
  companyId: string;
  employeeId: string;
  incidentDate: string;
  punishmentType: string;
  reason: string;
  details?: string | null;
  fineAmount: number;
  deductYear?: number | null;
  deductMonth?: number | null;
  suspensionFrom?: string | null;
  suspensionTo?: string | null;
}

export interface PunishmentListDto {
  items: PunishmentDto[];
  pending: number;
  approved: number;
  rejected: number;
  approvedFines: number;
}

export interface FinalSettlementDto {
  id: string;
  companyId: string;
  employeeId: string;
  settlementDate: string;
  lastWorkingDate: string;
  netPayable: number;
  status: string;
}

export interface DailySalarySheetRowDto {
  employeeId: string;
  employeeCode?: string | null;
  employeeName?: string | null;
  departmentName?: string | null;
  designationName?: string | null;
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

export interface PayrollBonusRowDto {
  id: string;
  employeeId: string;
  employeeName?: string | null;
  bonusType: string;
  amount: number;
  yearNo: number;
  monthNo: number;
  status: string;
}

export interface PayrollApprovalRequest {
  userId: string;
  remarks?: string | null;
}

export interface PayrollProcessRequest {
  companyId: string;
  yearNo: number;
  monthNo: number;
  processedBy?: string | null;
  forceReprocess?: boolean;
}

export interface PayrollPolicyTemplateDto {
  id: string;
  policyCode: string;
  policyName: string;
  version: number;
  complianceMode: string;
  otBase: string;
  otDivisor: number;
  otMultiplier: number;
  absentBase: string;
  absentDayDivisor: string;
  monthDayCalculationType: string;
  requireAttendanceApproval: boolean;
  summary: string;
  status: "Active" | "Inactive" | string;
  description?: string | null;
  fixedMedical: number;
  fixedFood: number;
  fixedConveyance: number;
  basicDivisor: number;
  fixedAbsentDays?: number | null;
  fixedMonthDays?: number | null;
  allowAbsentDeduction: boolean;
  allowLateDeduction: boolean;
  allowOvertime: boolean;
  allowTiffinBill: boolean;
  allowNightBill: boolean;
  allowAttendanceBonus: boolean;
  allowEarnLeaveEncashment: boolean;
  allowFestivalBonus: boolean;
  attendanceBonusAmount: number;
  allowedLateDaysForBonus: number;
  tiffinRatePerDay: number;
  nightBillRatePerDay: number;
  assignedCompanyCount: number;
  createdAt?: string | null;
  updatedAt?: string | null;
  holidayBillRatePerDay?: number;
  nightBillPayMode?: BillPayMode;
  holidayBillPayMode?: BillPayMode;
  designationRates?: DesignationRateDto[] | null;
}

/** Daily: paid from the attendance bill sheet. Salary: the month's bills are added to salary. */
export type BillPayMode = "Daily" | "Salary";

/** Rates for one designation; null uses the policy default. */
export interface DesignationRateDto {
  designation: string;
  attendanceBonus?: number | null;
  nightBillRate?: number | null;
  holidayBillRate?: number | null;
}

export interface UpsertPayrollPolicyTemplateRequest {
  policyCode: string;
  policyName: string;
  description?: string | null;
  complianceMode: string;
  fixedMedical: number;
  fixedFood: number;
  fixedConveyance: number;
  basicDivisor: number;
  monthDayCalculationType: string;
  fixedMonthDays?: number | null;
  otBase: string;
  otDivisor: number;
  otMultiplier: number;
  absentBase: string;
  absentDayDivisor: string;
  fixedAbsentDays?: number | null;
  requireAttendanceApproval: boolean;
  allowAbsentDeduction: boolean;
  allowLateDeduction: boolean;
  allowOvertime: boolean;
  allowTiffinBill: boolean;
  allowNightBill: boolean;
  allowAttendanceBonus: boolean;
  allowEarnLeaveEncashment: boolean;
  allowFestivalBonus: boolean;
  attendanceBonusAmount: number;
  allowedLateDaysForBonus: number;
  tiffinRatePerDay: number;
  nightBillRatePerDay: number;
  expectedVersion?: number | null;
  holidayBillRatePerDay: number;
  nightBillPayMode: BillPayMode;
  holidayBillPayMode: BillPayMode;
  designationRates: DesignationRateDto[];
}

export interface PayrollPolicyHistoryDto {
  id: string;
  version: number;
  action: string;
  changedBy?: string | null;
  changedAt: string;
  snapshotJson: string;
}

export interface PolicyPreviewRequest {
  policy: UpsertPayrollPolicyTemplateRequest;
  grossSalary: number;
  overtimeHours: number;
  absentDays: number;
  lateDays: number;
  yearNo: number;
  monthNo: number;
  fixedOvertimeRate?: number | null;
}

export interface PolicyPreviewResultDto {
  grossSalary: number;
  basicSalary: number;
  houseRent: number;
  medicalAllowance: number;
  foodAllowance: number;
  conveyanceAllowance: number;
  totalDays: number;
  perDaySalary: number;
  payableSalary: number;
  overtimeRate: number;
  overtimeAmount: number;
  absentDeduction: number;
  lateDeduction: number;
  attendanceBonus: number;
  totalEarnings: number;
  totalDeduction: number;
  netSalary: number;
}

export interface CompanyPayrollPolicyAssignmentDto {
  id: string;
  companyId: string;
  policyTemplateId: string;
  policyCode: string;
  policyName: string;
  policyVersion: number;
  fixedOvertimeRate?: number | null;
  effectiveFrom: string;
  isActive: boolean;
  assignedAt: string;
}

export interface CompanyPayrollPolicySummaryDto {
  companyId: string;
  policyCode: string;
  policyName: string;
  version: number;
  fixedOvertimeRate?: number | null;
  effectiveFrom?: string | null;
  billRates?: CompanyBillRatesDto | null;
}

/** Night and holiday bill rates the company's policy pays. A null designation rate uses the default. */
export interface CompanyBillRatesDto {
  nightRate: number;
  holidayRate: number;
  nightPayMode: BillPayMode;
  holidayPayMode: BillPayMode;
  designations: { designation: string; nightRate?: number | null; holidayRate?: number | null }[];
}

export interface AssignCompanyPayrollPolicyRequest {
  companyId: string;
  policyCode: string;
  effectiveFrom: string;
  assignedBy?: string | null;
  fixedOvertimeRate?: number | null;
}

/** Dated fixed allowances that split gross salary. effectiveTo is the "salary in last" date (null = running). */
export interface AllowanceScaleDto {
  id: string;
  companyId: string | null;
  code: string;
  name: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  medicalAllowance: number;
  conveyanceAllowance: number;
  foodAllowance: number;
  totalAllowance: number;
  basicDivisor: number;
  status: string;
  notes?: string | null;
  version: number;
  createdAt: string;
  updatedAt?: string | null;
}

export interface UpsertAllowanceScaleRequest {
  companyId: string | null;
  code: string;
  name: string;
  effectiveFrom: string;
  medicalAllowance: number;
  conveyanceAllowance: number;
  foodAllowance: number;
  basicDivisor: number;
  notes?: string | null;
  expectedVersion?: number;
}

export interface AllowanceScaleHistoryDto {
  id: string;
  version: number;
  action: string;
  summary?: string | null;
  changedBy?: string | null;
  changedAt: string;
  snapshotJson: string;
}

export interface AllowanceBreakupDto {
  source: "AllowanceScale" | "Policy" | string;
  scaleId?: string | null;
  scaleCode?: string | null;
  scaleName?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  medicalAllowance: number;
  conveyanceAllowance: number;
  foodAllowance: number;
  totalAllowance: number;
  basicDivisor: number;
  grossSalary: number;
  basicSalary: number;
  houseRent: number;
}
