using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application;

public interface IPayrollDbContext
{
    IQueryable<SalaryStructure> SalaryStructures { get; }
    IQueryable<SalaryStructureComponent> SalaryStructureComponents { get; }
    IQueryable<EmployeeSalary> EmployeeSalaries { get; }
    IQueryable<SalaryIncrementRequestEntity> SalaryIncrementRequests { get; }
    IQueryable<PayrollRun> PayrollRuns { get; }
    IQueryable<EmployeePayroll> EmployeePayrolls { get; }
    IQueryable<PayrollEarning> PayrollEarnings { get; }
    IQueryable<PayrollDeduction> PayrollDeductions { get; }
    IQueryable<SalaryAdvance> SalaryAdvances { get; }
    IQueryable<SalaryAdvanceInstallment> SalaryAdvanceInstallments { get; }
    IQueryable<AllowanceBill> AllowanceBills { get; }
    IQueryable<FinalSettlement> FinalSettlements { get; }
    IQueryable<PayrollDeductionEntry> PayrollDeductionEntries { get; }
    IQueryable<Punishment> Punishments { get; }
    IQueryable<PayrollPolicyTemplate> PayrollPolicyTemplates { get; }
    IQueryable<CompanyPayrollPolicyAssignment> CompanyPayrollPolicyAssignments { get; }
    IQueryable<PayrollPolicyTemplateHistory> PayrollPolicyTemplateHistory { get; }
    IQueryable<PayrollAllowanceScale> PayrollAllowanceScales { get; }
    IQueryable<PayrollAllowanceScaleHistory> PayrollAllowanceScaleHistory { get; }
    IQueryable<PayrollAuditLog> PayrollAuditLogs { get; }
    IQueryable<SalaryPayment> SalaryPayments { get; }
    IQueryable<MaternityBill> MaternityBills { get; }

    void Add<TEntity>(TEntity entity) where TEntity : class;
    void Remove<TEntity>(TEntity entity) where TEntity : class;
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}

public interface IRedisCacheService
{
    Task<T?> GetAsync<T>(string key, CancellationToken cancellationToken = default);
    Task SetAsync<T>(string key, T value, TimeSpan expiration, CancellationToken cancellationToken = default);
    Task RemoveAsync(string key, CancellationToken cancellationToken = default);
}

public interface IIntegrationEventPublisher
{
    Task PublishAsync<TEvent>(TEvent integrationEvent, CancellationToken cancellationToken = default) where TEvent : IntegrationEvent;
}

public interface IEmployeeServiceClient
{
    Task<IReadOnlyList<EmployeeSnapshot>> GetActiveEmployeesAsync(Guid companyId, CancellationToken cancellationToken = default);
    Task<EmployeeSnapshot?> GetEmployeeByIdAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default);
    Task<DateOnly?> GetEmployeeJoinDateAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default);
    /// <summary>
    /// Every employee whose employment overlaps [periodStart, periodEnd], whatever their current status
    /// (see <see cref="EmploymentPeriod"/>). Use for anything tied to a salary period.
    /// </summary>
    Task<IReadOnlyList<EmployeeSnapshot>> GetEmployeesEmployedBetweenAsync(
        Guid companyId, DateOnly periodStart, DateOnly periodEnd, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<EmployeeSnapshot>> GetResignedEmployeesAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default);
    Task<EmployeeSalary?> TryResolveHrSalaryAsync(
        Guid companyId,
        Guid employeeId,
        DateOnly periodStart,
        DateOnly periodEnd,
        CancellationToken cancellationToken = default);
}

public interface IAttendanceServiceClient
{
    /// <param name="from">Count attendance from this day (joined mid-month); null = month start.</param>
    /// <param name="to">Count attendance up to this day (separated mid-month); null = month end.</param>
    Task<AttendanceSummary?> GetApprovedMonthlySummaryAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default, DateOnly? from = null, DateOnly? to = null);
    Task<bool> IsMonthlyAttendanceApprovedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default);

    /// <summary>
    /// Summaries for many employees at once, keyed by employee. Employees with no attendance are absent from the map.
    /// The default asks one employee at a time; the HTTP client overrides it with a single bulk request.
    /// </summary>
    async Task<IReadOnlyDictionary<Guid, AttendanceSummary>> GetApprovedMonthlySummariesAsync(
        Guid companyId, int year, int month, IReadOnlyList<AttendanceWindowRequest> employees, CancellationToken cancellationToken = default)
    {
        var result = new Dictionary<Guid, AttendanceSummary>(employees.Count);
        foreach (var e in employees)
        {
            if (await GetApprovedMonthlySummaryAsync(companyId, e.EmployeeId, year, month, cancellationToken, e.From, e.To) is { } summary)
            {
                result[e.EmployeeId] = summary;
            }
        }

        return result;
    }

    /// <summary>
    /// The month's daily bills (Night, Holiday) per employee, from the attendance bill sheets, for policies that pay
    /// those bills through salary. The default has no bill source and returns nothing; the HTTP client overrides it.
    /// </summary>
    Task<AttendanceBillTotals> GetMonthlyBillTotalsAsync(
        Guid companyId, int year, int month, IReadOnlyList<string> billTypes, CancellationToken cancellationToken = default) =>
        Task.FromResult(new AttendanceBillTotals([], []));
}

/// <summary>One employee's bills of one type for the month.</summary>
public sealed record AttendanceBillTotal(Guid EmployeeId, string BillType, int Days, decimal Amount);

/// <param name="ProcessedTypes">Bill types with at least one processed bill in the month (to warn when a sheet was never processed).</param>
public sealed record AttendanceBillTotals(IReadOnlyList<AttendanceBillTotal> Totals, IReadOnlyList<string> ProcessedTypes);

/// <summary>An employee and the days of the month they were employed (null = month start / end).</summary>
public sealed record AttendanceWindowRequest(Guid EmployeeId, DateOnly? From = null, DateOnly? To = null);

public interface ILeaveServiceClient
{
    Task<decimal> GetApprovedLeaveEncashmentAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default);

    /// <summary>Encashment amounts for many employees, keyed by employee (missing = 0). Default asks one at a time.</summary>
    async Task<IReadOnlyDictionary<Guid, decimal>> GetApprovedLeaveEncashmentsAsync(
        Guid companyId, int year, int month, IReadOnlyList<Guid> employeeIds, CancellationToken cancellationToken = default)
    {
        var result = new Dictionary<Guid, decimal>(employeeIds.Count);
        foreach (var id in employeeIds)
        {
            result[id] = await GetApprovedLeaveEncashmentAsync(companyId, id, year, month, cancellationToken);
        }

        return result;
    }
}

public interface ICompanyServiceClient
{
    Task<CompanySnapshot?> GetCompanyAsync(Guid companyId, CancellationToken cancellationToken = default);
}

public interface INotificationServiceClient
{
    Task SendPayrollApprovalNotificationAsync(Guid companyId, Guid payrollPeriodId, CancellationToken cancellationToken = default);
    Task SendPayslipNotificationAsync(Guid companyId, Guid employeeId, Guid payrollPeriodId, CancellationToken cancellationToken = default);
}

public sealed record EmployeeSnapshot(
    Guid EmployeeId,
    Guid CompanyId,
    DateOnly JoinDate,
    bool IsActive,
    string? BankAccountNo = null,
    string? BankName = null,
    string? EmployeeCode = null,
    string? EmployeeName = null,
    int? DepartmentId = null,
    string? DepartmentName = null,
    int? SectionId = null,
    string? SectionName = null,
    int? DesignationId = null,
    string? DesignationName = null,
    int? LineId = null,
    string? LineName = null,
    bool IsOtEnabled = true,
    /// <summary>Last working date of an approved separation; null while employed.</summary>
    DateOnly? SeparationDate = null,
    /// <summary>HR status at read time (Active, Resigned, ...). Kept for audit; eligibility uses dates.</summary>
    string? Status = null);

public sealed record AttendanceSummary(
    Guid CompanyId,
    Guid EmployeeId,
    int YearNo,
    int MonthNo,
    bool IsApproved,
    decimal TotalDays,
    decimal WorkingDays,
    decimal PresentDays,
    decimal AbsentDays,
    decimal LeaveDays,
    decimal LeaveWithoutPayDays,
    decimal LateDays,
    decimal HolidayPresentDays,
    decimal WeeklyOffPresentDays,
    int OvertimeMinutes,
    int OvertimeHours,
    decimal ApprovedTiffinDays,
    decimal ApprovedNightDutyDays,
    decimal MissingPunchDays,
    /// <summary>
    /// Monthly OT hours summed per day with each day capped at the Compliance limit (2 hours).
    /// Null when an older Attendance service did not provide it, so read-time adjustments stay off.
    /// </summary>
    int? ComplianceOvertimeHours = null);

public sealed record CompanySnapshot(Guid CompanyId, string CompanyCode, string CompanyName);

public interface IPolicyResolver
{
    Task<ResolvedPayrollPolicy?> TryResolveAsync(Guid companyId, DateOnly processDate, CancellationToken cancellationToken = default);
    Task<ResolvedPayrollPolicy> ResolveRequiredAsync(Guid companyId, DateOnly processDate, CancellationToken cancellationToken = default);
}

public interface ISalaryStructureCalculator
{
    SalaryStructureResult Calculate(decimal grossSalary, PayrollPolicyTemplate template);
    SalaryStructureResult Calculate(decimal grossSalary, AllowanceAmounts amounts);
}

public interface IOvertimeCalculationService
{
    (decimal RatePerHour, decimal Amount) Calculate(PayrollCalculationSettings settings, EmployeeSalary salary, decimal overtimeHours, decimal fixedRate = 0);
}

public interface IBonusCalculationService
{
    decimal CalculateAttendanceBonus(PayrollCalculationSettings settings, AttendanceSummary attendance, decimal configuredAmount, decimal allowedLateLimit);
    decimal CalculateFestivalBonus(decimal grossSalary, DateOnly joinDate, DateOnly bonusDate);
}

public interface IPayrollCalculationService
{
    PayrollCalculationResult Calculate(
        PayrollCalculationSettings settings,
        EmployeeSalary salary,
        AttendanceSummary attendance,
        PayrollCalculationInputs inputs,
        string? salaryCalculationTypeOverride = null);
}

public interface ISalaryAdvanceService
{
    Task<decimal> GetDeductibleInstallmentAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default);
    Task MarkInstallmentDeductedAsync(Guid companyId, Guid employeeId, int year, int month, Guid employeePayrollId, CancellationToken cancellationToken = default);
}

public interface ISalaryIncrementService
{
    Task ApproveAsync(Guid id, Guid approvedBy, CancellationToken cancellationToken = default);
}

public interface IFinalSettlementService
{
    decimal CalculateNetPayable(FinalSettlement settlement);
}

public sealed record PayrollCalculationInputs(decimal AttendanceBonusAmount = 500, decimal AllowedLateLimit = 0, decimal TiffinRate = 50, decimal NightBillRate = 100, decimal EarnLeaveEncashmentAmount = 0, decimal AdvanceDeduction = 0, decimal LoanDeduction = 0, decimal TaxDeduction = 0, decimal ProvidentFundDeduction = 0, decimal OtherDeduction = 0,
    // Employed for part of the period only (joined/separated mid-month): calendar days employed and in the period.
    int? PayableCalendarDays = null, int? PeriodCalendarDays = null);

public sealed record PayrollCalculationResult(
    decimal TotalDays,
    decimal PerDaySalary,
    decimal PayableSalary,
    decimal AbsentDeduction,
    decimal LateDeduction,
    decimal OvertimeHours,
    decimal OvertimeRate,
    decimal OvertimeAmount,
    decimal TiffinBillAmount,
    decimal NightBillAmount,
    decimal AttendanceBonusAmount,
    decimal EarnLeaveEncashmentAmount,
    decimal TotalEarnings,
    decimal TotalDeduction,
    decimal NetSalary);
