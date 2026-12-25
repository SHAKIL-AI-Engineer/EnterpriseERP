using PayrollService.Domain.Enums;

namespace PayrollService.Contracts;

public sealed record SalaryStructureDto(Guid Id, Guid CompanyId, string StructureCode, string StructureName, Guid? GradeId, bool IsActive, IReadOnlyList<SalaryStructureComponentDto> Components);

public sealed record SalaryStructureComponentDto(
    Guid Id,
    Guid CompanyId,
    Guid SalaryStructureId,
    string ComponentCode,
    string ComponentName,
    string ComponentType,
    string CalculationType,
    decimal Amount,
    decimal Percentage,
    string? BasedOnComponentCode,
    bool IsTaxable,
    bool IsActive);

public sealed record CreateSalaryStructureRequest(Guid CompanyId, string StructureCode, string StructureName, Guid? GradeId, IReadOnlyList<CreateSalaryStructureComponentRequest> Components);

public sealed record CreateSalaryStructureComponentRequest(
    Guid CompanyId,
    string ComponentCode,
    string ComponentName,
    string ComponentType,
    string CalculationType,
    decimal Amount,
    decimal Percentage,
    string? BasedOnComponentCode,
    bool IsTaxable);

public sealed record EmployeeSalaryDto(
    Guid Id,
    Guid CompanyId,
    Guid EmployeeId,
    Guid? SalaryStructureId,
    string SalaryCalculationType,
    decimal GrossSalary,
    decimal BasicSalary,
    decimal HouseRent,
    decimal MedicalAllowance,
    decimal ConveyanceAllowance,
    decimal FoodAllowance,
    DateOnly EffectiveFrom,
    DateOnly? EffectiveTo,
    bool IsCurrent);

public sealed record EmployeeSalaryRequest(
    Guid CompanyId,
    Guid EmployeeId,
    Guid? SalaryStructureId,
    decimal GrossSalary,
    decimal BasicSalary,
    decimal HouseRent,
    decimal MedicalAllowance,
    decimal ConveyanceAllowance,
    decimal FoodAllowance,
    DateOnly EffectiveFrom,
    Guid? CreatedBy,
    string SalaryCalculationType = "Monthly");

public sealed record SalaryIncrementDto(Guid Id, Guid CompanyId, Guid EmployeeId, decimal OldGrossSalary, decimal NewGrossSalary, decimal IncrementAmount, decimal IncrementPercentage, DateOnly EffectiveFrom, string Status,
    decimal OldBasicSalary = 0, decimal NewBasicSalary = 0, string? Reason = null,
    DateTime? RequestedAt = null, DateTime? ApprovedAt = null);

public sealed record SalaryIncrementRequest(
    Guid CompanyId,
    Guid EmployeeId,
    decimal OldGrossSalary,
    decimal NewGrossSalary,
    decimal OldBasicSalary,
    decimal NewBasicSalary,
    DateOnly EffectiveFrom,
    string Reason,
    Guid RequestedBy);

public sealed record ProcessPayrollRequest(
    Guid CompanyId,
    int YearNo,
    int MonthNo,
    Guid? ProcessedBy,
    bool ForceReprocess = false);

public sealed record PayrollPolicyTemplateDto(
    Guid Id,
    string PolicyCode,
    string PolicyName,
    int Version,
    string ComplianceMode,
    string OtBase,
    decimal OtDivisor,
    decimal OtMultiplier,
    string AbsentBase,
    string AbsentDayDivisor,
    string MonthDayCalculationType,
    bool RequireAttendanceApproval,
    string Summary,
    string Status = "Active",
    string? Description = null,
    decimal FixedMedical = 0,
    decimal FixedFood = 0,
    decimal FixedConveyance = 0,
    decimal BasicDivisor = 1.5m,
    int? FixedAbsentDays = null,
    int? FixedMonthDays = null,
    bool AllowAbsentDeduction = true,
    bool AllowLateDeduction = false,
    bool AllowOvertime = true,
    bool AllowTiffinBill = false,
    bool AllowNightBill = false,
    bool AllowAttendanceBonus = false,
    bool AllowEarnLeaveEncashment = false,
    bool AllowFestivalBonus = false,
    decimal AttendanceBonusAmount = 0,
    decimal AllowedLateDaysForBonus = 0,
    decimal TiffinRatePerDay = 0,
    decimal NightBillRatePerDay = 0,
    int AssignedCompanyCount = 0,
    DateTime? CreatedAt = null,
    DateTime? UpdatedAt = null,
    decimal HolidayBillRatePerDay = 0,
    string NightBillPayMode = "Daily",
    string HolidayBillPayMode = "Daily",
    IReadOnlyList<DesignationRateDto>? DesignationRates = null);

/// <summary>Rates for one designation. A null field uses the policy's default rate.</summary>
public sealed record DesignationRateDto(
    string Designation,
    decimal? AttendanceBonus = null,
    decimal? NightBillRate = null,
    decimal? HolidayBillRate = null);

/// <summary>Create or edit a payroll policy. PolicyCode is fixed once created; ExpectedVersion guards concurrent edits.</summary>
public sealed record UpsertPayrollPolicyTemplateRequest(
    string PolicyCode,
    string PolicyName,
    string? Description,
    string ComplianceMode,
    decimal FixedMedical,
    decimal FixedFood,
    decimal FixedConveyance,
    decimal BasicDivisor,
    string MonthDayCalculationType,
    int? FixedMonthDays,
    string OtBase,
    decimal OtDivisor,
    decimal OtMultiplier,
    string AbsentBase,
    string AbsentDayDivisor,
    int? FixedAbsentDays,
    bool RequireAttendanceApproval,
    bool AllowAbsentDeduction,
    bool AllowLateDeduction,
    bool AllowOvertime,
    bool AllowTiffinBill,
    bool AllowNightBill,
    bool AllowAttendanceBonus,
    bool AllowEarnLeaveEncashment,
    bool AllowFestivalBonus,
    decimal AttendanceBonusAmount,
    decimal AllowedLateDaysForBonus,
    decimal TiffinRatePerDay,
    decimal NightBillRatePerDay,
    int? ExpectedVersion = null,
    decimal HolidayBillRatePerDay = 150,
    /// <summary>Daily (default) or Salary.</summary>
    string NightBillPayMode = "Daily",
    /// <summary>Daily (default) or Salary.</summary>
    string HolidayBillPayMode = "Daily",
    IReadOnlyList<DesignationRateDto>? DesignationRates = null);

public sealed record SetPayrollPolicyStatusRequest(string Status);

public sealed record AllowanceScaleDto(
    Guid Id,
    Guid? CompanyId,
    string Code,
    string Name,
    DateOnly EffectiveFrom,
    DateOnly? EffectiveTo,
    decimal MedicalAllowance,
    decimal ConveyanceAllowance,
    decimal FoodAllowance,
    decimal TotalAllowance,
    decimal BasicDivisor,
    string Status,
    string? Notes,
    int Version,
    DateTime CreatedAt,
    DateTime? UpdatedAt);

public sealed record UpsertAllowanceScaleRequest(
    Guid? CompanyId,
    string Code,
    string Name,
    DateOnly EffectiveFrom,
    decimal MedicalAllowance,
    decimal ConveyanceAllowance,
    decimal FoodAllowance,
    decimal BasicDivisor = 1.5m,
    string? Notes = null,
    int? ExpectedVersion = null);

public sealed record AllowanceScaleHistoryDto(
    Guid Id,
    int Version,
    string Action,
    string? Summary,
    Guid? ChangedBy,
    DateTime ChangedAt,
    string SnapshotJson);

/// <summary>The allowances in force on a date and, when a gross is given, its breakup.</summary>
public sealed record AllowanceBreakupDto(
    string Source,
    Guid? ScaleId,
    string? ScaleCode,
    string? ScaleName,
    DateOnly? EffectiveFrom,
    DateOnly? EffectiveTo,
    decimal MedicalAllowance,
    decimal ConveyanceAllowance,
    decimal FoodAllowance,
    decimal TotalAllowance,
    decimal BasicDivisor,
    decimal GrossSalary,
    decimal BasicSalary,
    decimal HouseRent);

public sealed record PayrollPolicyHistoryDto(
    Guid Id,
    int Version,
    string Action,
    Guid? ChangedBy,
    DateTime ChangedAt,
    string SnapshotJson);

public sealed record PolicyPreviewRequest(
    UpsertPayrollPolicyTemplateRequest Policy,
    decimal GrossSalary,
    decimal OvertimeHours,
    decimal AbsentDays,
    decimal LateDays,
    int YearNo,
    int MonthNo,
    decimal? FixedOvertimeRate = null);

public sealed record PolicyPreviewResultDto(
    decimal GrossSalary,
    decimal BasicSalary,
    decimal HouseRent,
    decimal MedicalAllowance,
    decimal FoodAllowance,
    decimal ConveyanceAllowance,
    decimal TotalDays,
    decimal PerDaySalary,
    decimal PayableSalary,
    decimal OvertimeRate,
    decimal OvertimeAmount,
    decimal AbsentDeduction,
    decimal LateDeduction,
    decimal AttendanceBonus,
    decimal TotalEarnings,
    decimal TotalDeduction,
    decimal NetSalary);

public sealed record CompanyPayrollPolicyAssignmentDto(
    Guid Id,
    Guid CompanyId,
    Guid PolicyTemplateId,
    string PolicyCode,
    string PolicyName,
    int PolicyVersion,
    decimal? FixedOvertimeRate,
    DateOnly EffectiveFrom,
    bool IsActive,
    DateTime AssignedAt);

public sealed record AssignCompanyPayrollPolicyRequest(
    Guid CompanyId,
    string PolicyCode,
    DateOnly EffectiveFrom,
    Guid? AssignedBy,
    decimal? FixedOvertimeRate = null);

public sealed record CompanyPayrollPolicySummaryDto(
    Guid CompanyId,
    string PolicyCode,
    string PolicyName,
    int Version,
    decimal? FixedOvertimeRate,
    DateOnly? EffectiveFrom,
    CompanyBillRatesDto? BillRates = null);

/// <summary>Night and holiday bill rates the company's policy pays. Designation rates left null use the default.</summary>
public sealed record CompanyBillRatesDto(
    decimal NightRate,
    decimal HolidayRate,
    string NightPayMode,
    string HolidayPayMode,
    IReadOnlyList<DesignationBillRateDto> Designations);

public sealed record DesignationBillRateDto(string Designation, decimal? NightRate, decimal? HolidayRate);

public sealed record PolicyTestCalculateRequest(
    decimal GrossSalary,
    decimal OvertimeHours,
    decimal AbsentDays,
    int YearNo,
    int MonthNo,
    decimal? FixedOvertimeRate = null);

public sealed record PolicyTestCalculateResultDto(
    decimal BasicSalary,
    decimal HouseRent,
    decimal MedicalAllowance,
    decimal FoodAllowance,
    decimal ConveyanceAllowance,
    decimal OvertimeRate,
    decimal OvertimeAmount,
    decimal AbsentDeduction,
    decimal NetSalary);

public sealed record EmployeePayrollDto(
    Guid Id,
    Guid CompanyId,
    int YearNo,
    int MonthNo,
    Guid PayrollRunId,
    Guid EmployeeId,
    string ProcessingMode,
    string SalaryCalculationType,
    string? OvertimeCalculationType,
    decimal GrossSalary,
    decimal BasicSalary,
    decimal TotalDays,
    decimal WorkingDays,
    decimal PresentDays,
    decimal AbsentDays,
    decimal LeaveDays,
    decimal LeaveWithoutPayDays,
    decimal LateDays,
    decimal OvertimeHours,
    decimal OvertimeRate,
    decimal OvertimeAmount,
    decimal TiffinBillAmount,
    decimal NightBillAmount,
    decimal AttendanceBonusAmount,
    decimal FestivalBonusAmount,
    decimal EarnLeaveEncashmentAmount,
    decimal TotalEarnings,
    decimal TotalDeduction,
    decimal NetSalary,
    string Status,
    IReadOnlyList<PayrollEarningDto> Earnings,
    IReadOnlyList<PayrollDeductionDto> Deductions);

public sealed record PayrollEarningDto(string EarningCode, string EarningName, decimal Amount, bool IsManual, string? Remarks);

public sealed record PayrollDeductionDto(string DeductionCode, string DeductionName, decimal Amount, bool IsManual, string? Remarks);

public sealed record SalarySheetRowDto(
    Guid EmployeeId,
    string? EmployeeCode,
    string? EmployeeName,
    string? DepartmentName,
    string? DesignationName,
    decimal GrossSalary,
    decimal BasicSalary,
    decimal TotalDays,
    decimal PresentDays,
    decimal AbsentDays,
    decimal OvertimeHours,
    decimal OvertimeAmount,
    decimal TotalEarnings,
    decimal TotalDeduction,
    decimal NetSalary,
    string Status,
    // Full breakdown for payslips (optional so older callers and exports keep compiling).
    string? SectionName = null,
    string? LineName = null,
    DateOnly? JoinDate = null,
    string? BankName = null,
    string? BankAccountNo = null,
    decimal HouseRent = 0,
    decimal MedicalAllowance = 0,
    decimal FoodAllowance = 0,
    decimal ConveyanceAllowance = 0,
    decimal WorkingDays = 0,
    decimal LeaveDays = 0,
    decimal LateDays = 0,
    decimal HolidayPresentDays = 0,
    decimal WeeklyOffPresentDays = 0,
    decimal OvertimeRate = 0,
    decimal TiffinBillAmount = 0,
    decimal NightBillAmount = 0,
    decimal AttendanceBonusAmount = 0,
    decimal FestivalBonusAmount = 0,
    decimal EarnLeaveEncashmentAmount = 0,
    decimal AbsentDeduction = 0,
    decimal LateDeduction = 0,
    decimal AdvanceDeduction = 0,
    decimal LoanDeduction = 0,
    decimal TaxDeduction = 0,
    decimal ProvidentFundDeduction = 0,
    decimal OtherDeduction = 0,
    decimal HolidayBillAmount = 0,
    // What was actually paid for the days employed (the payslip's earnings lines). Null when the payslip has no
    // lines (older imported months): then the monthly rates above are also the paid amounts.
    decimal? EarnedBasic = null,
    decimal? EarnedHouseRent = null,
    decimal? EarnedMedical = null,
    decimal? EarnedFood = null,
    decimal? EarnedConveyance = null,
    /// <summary>Calendar days in the salary month.</summary>
    int PeriodCalendarDays = 0,
    /// <summary>Calendar days employed in the month (joiners and leavers: fewer than PeriodCalendarDays).</summary>
    int? PayableCalendarDays = null,
    DateOnly? EmploymentStartDate = null,
    DateOnly? EmploymentEndDate = null);

public sealed record PayrollSummaryDto(
    Guid CompanyId,
    int YearNo,
    int MonthNo,
    int TotalEmployees,
    decimal GrossSalary,
    decimal TotalEarnings,
    decimal TotalDeduction,
    decimal NetSalary,
    string Status);

public sealed record SummaryGroupDto(
    string Name,
    decimal TotalGrossSalary,
    decimal TotalOTAmount,
    decimal TotalDeductions,
    decimal TotalNetPayable,
    int EmployeeCount);

public sealed record PayrollSummaryBreakdownDto(
    PayrollSummaryDto Summary,
    IReadOnlyList<SummaryGroupDto> DepartmentSummaries,
    IReadOnlyList<SummaryGroupDto> SectionSummaries,
    IReadOnlyList<SummaryGroupDto> LineSummaries,
    IReadOnlyList<SummaryGroupDto> GroupSummaries);

public sealed record BankSheetRowDto(Guid EmployeeId, string BankAccountNo, string BankName, decimal NetSalary);

public sealed record PayslipDto(EmployeePayrollDto Payroll, PayrollSummaryDto PeriodSummary);

public sealed record SalaryAdvanceDto(Guid Id, Guid CompanyId, Guid EmployeeId, string AdvanceNo, decimal AdvanceAmount, decimal PaidAmount, decimal BalanceAmount, DateOnly AdvanceDate, decimal InstallmentAmount, string Status,
    int DeductionStartYear = 0, int DeductionStartMonth = 0, string? Remarks = null, string? ReviewRemarks = null, DateTime? ApprovedAt = null,
    string? EmployeeCode = null, string? EmployeeName = null, string? DepartmentName = null, string? SectionName = null, string? DesignationName = null,
    int InstallmentCount = 0, int InstallmentsPaid = 0, int? NextDueYear = null, int? NextDueMonth = null, int? LastDueYear = null, int? LastDueMonth = null);

public sealed record SalaryAdvanceRequest(
    Guid CompanyId,
    Guid EmployeeId,
    string AdvanceNo,
    decimal AdvanceAmount,
    DateOnly AdvanceDate,
    int DeductionStartMonth,
    int DeductionStartYear,
    decimal InstallmentAmount,
    Guid? RequestedBy,
    string? Remarks = null);

public sealed record SalaryAdvanceBalanceDto(Guid EmployeeId, decimal ApprovedBalance, decimal RunningBalance, decimal TotalBalance);

public sealed record AllowanceBillDto(Guid Id, Guid CompanyId, Guid EmployeeId, string AllowanceType, DateOnly BillDate, decimal Quantity, decimal Rate, decimal Amount, string Status, string? Remarks,
    string? EmployeeCode = null, string? EmployeeName = null, string? DepartmentName = null, string? SectionName = null, string? DesignationName = null,
    string? ReviewRemarks = null, bool IsLocked = false);

public sealed record AllowanceBillRequest(Guid CompanyId, Guid EmployeeId, string AllowanceType, DateOnly BillDate, decimal Quantity, decimal Rate, decimal Amount, string? Remarks);

public sealed record DeductionDto(Guid Id, Guid CompanyId, Guid EmployeeId, string DeductionType, decimal Amount, int YearNo, int MonthNo, string Status, string? Remarks,
    decimal? Quantity = null, decimal? Rate = null, string? EmployeeCode = null, string? EmployeeName = null, string? DepartmentName = null,
    string? SectionName = null, string? DesignationName = null, bool IsLocked = false, DateTime? CreatedAt = null);

/// <summary>OT and Absent: give Quantity (hours or days); the amount is calculated at salary processing.</summary>
public sealed record CreateDeductionRequest(Guid CompanyId, Guid EmployeeId, string DeductionType, decimal Amount, int YearNo, int MonthNo, string? Remarks, decimal? Quantity = null);

public sealed record FinalSettlementDto(Guid Id, Guid CompanyId, Guid EmployeeId, DateOnly SettlementDate, DateOnly LastWorkingDate, decimal NetPayable, string Status);

public sealed record ApprovalRequest(Guid UserId, string? Remarks);

public sealed record FinalSettlementRequest(
    Guid CompanyId,
    Guid EmployeeId,
    DateOnly SettlementDate,
    DateOnly LastWorkingDate,
    decimal SalaryPayable,
    decimal EarnLeaveAmount,
    decimal ServiceBenefitAmount,
    decimal GratuityAmount,
    decimal AdvanceDeduction,
    decimal OtherDeduction);

public sealed record BatchSalaryAdvanceRequest(
    Guid CompanyId,
    IReadOnlyList<Guid> EmployeeIds,
    decimal AdvanceAmount,
    DateOnly AdvanceDate,
    int DeductionStartMonth,
    int DeductionStartYear,
    decimal InstallmentAmount,
    Guid? RequestedBy,
    string? AdvanceNoPrefix = null,
    string? Remarks = null);

public sealed record BatchDeleteSalaryAdvanceRequest(IReadOnlyList<Guid> Ids);

public sealed record SalaryAdvanceSummaryDto(
    int TotalCount,
    decimal TotalAmount,
    decimal TotalBalance,
    int ApprovedCount,
    int PendingCount);

public sealed record DailySalarySheetRowDto(
    Guid EmployeeId,
    string? EmployeeCode,
    string? EmployeeName,
    string? DepartmentName,
    string? DesignationName,
    DateOnly Date,
    decimal GrossSalary,
    decimal PerDaySalary,
    string AttendanceStatus,
    decimal OtHours,
    decimal OtAmount,
    decimal TotalEarning,
    decimal Deduction,
    decimal NetPayable);

public sealed record ProcessDailyPayrollRequest(Guid CompanyId, DateOnly Date, Guid? ProcessedBy, int? DepartmentId = null);

public sealed record ProcessDailyPayrollResultDto(int ProcessedCount, int SkippedCount, string Message);

public sealed record ProcessFestivalBonusRequest(
    Guid CompanyId,
    int YearNo,
    int MonthNo,
    string BonusType,
    decimal Percentage,
    string BaseOn);

public sealed record FestivalBonusProcessResultDto(int ProcessedCount, int SkippedCount, decimal TotalAmount, string Message);

public sealed record PayrollBonusRowDto(
    Guid Id,
    Guid EmployeeId,
    string? EmployeeName,
    string BonusType,
    decimal Amount,
    int YearNo,
    int MonthNo,
    string Status);

public sealed record CreatePayrollBonusRequest(
    Guid CompanyId,
    Guid EmployeeId,
    int YearNo,
    int MonthNo,
    string BonusType,
    decimal Amount);

public sealed record FestivalBonusBankSheetRowDto(
    Guid EmployeeId,
    string? EmployeeName,
    string? BankAccountNo,
    string? BankName,
    decimal NetPayable);
