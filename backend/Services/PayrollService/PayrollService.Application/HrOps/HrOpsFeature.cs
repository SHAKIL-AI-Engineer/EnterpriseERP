using MediatR;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;
using Erp.BuildingBlocks.SharedKernel;

namespace PayrollService.Application.HrOps;

// =============================================================================
// Contracts
// =============================================================================

/// <summary>Monthly early-out minutes per employee, supplied by AttendanceService.</summary>
public sealed record EarlyMinutesSnapshot(Guid EmployeeId, int EarlyMinutes, int ApprovedMinutes, int DeductibleMinutes);

public interface IAttendanceEarlyMinutesClient
{
    Task<IReadOnlyList<EarlyMinutesSnapshot>> GetEarlyMinutesAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default);
}

public sealed record PayEmployeeDto(
    Guid EmployeeId,
    string EmployeeCode,
    string Name,
    string Department,
    string Section,
    string Designation,
    string Line,
    DateOnly? JoinDate,
    string? BankAccountNo);

public sealed record SalarySheetRowDto(
    PayEmployeeDto Employee,
    decimal Gross,
    decimal Basic,
    decimal HouseRent,
    decimal Medical,
    decimal Conveyance,
    decimal Food,
    decimal WorkingDays,
    decimal PresentDays,
    decimal AbsentDays,
    decimal LeaveDays,
    decimal AbsentDeduction,
    decimal OtHours,
    decimal OtRate,
    decimal OtAmount,
    decimal AttendanceBonus,
    decimal AdvanceDeduction,
    decimal Stamp,
    decimal OtherDeduction,
    int EarlyMinutes,
    /// <summary>Early deduction by the rule in the request (preview).</summary>
    decimal EarlyDeduction,
    /// <summary>Early deduction already saved for the month (POST early-deduction/apply), if any.</summary>
    decimal? AppliedEarlyDeduction,
    /// <summary>Net after stamp, before any early deduction.</summary>
    decimal NetBeforeEarlyDeduction,
    /// <summary>Net after stamp and the saved early deduction.</summary>
    decimal NetPayable,
    string Status);

public sealed record SalarySheetTotalsDto(int Employees, decimal Gross, decimal OtAmount, decimal Deductions, decimal EarlyDeduction, decimal NetPayable);

public sealed record SalarySheetDto(int Year, int Month, bool Processed, EarlyDeductionRuleDto Rule, IReadOnlyList<SalarySheetRowDto> Rows, SalarySheetTotalsDto Totals);

public sealed record TopSheetRowDto(
    string Department,
    int Employees,
    decimal Gross,
    decimal Basic,
    decimal OtHours,
    decimal OtAmount,
    decimal AttendanceBonus,
    decimal Deductions,
    decimal NetPayable);

public sealed record TopSheetDto(int Year, int Month, IReadOnlyList<TopSheetRowDto> Rows, TopSheetRowDto Total);

/// <summary>
/// Early-departure deduction rule. GraceMinutes per month are not charged. Methods:
/// "BasicPerMinute" = basic ÷ 30 ÷ 480 per minute; "GrossPerMinute" = gross ÷ 30 ÷ 480 per minute;
/// "FixedPerMinute" = RatePerMinute ৳; "HalfDayPer4Hours" = half a day's basic for every full 240 minutes.
/// </summary>
public sealed record EarlyDeductionRuleDto(string Method = "BasicPerMinute", int GraceMinutes = 0, decimal RatePerMinute = 0);

public sealed record EarlyDeductionRowDto(
    PayEmployeeDto Employee,
    decimal Basic,
    int EarlyMinutes,
    int ApprovedMinutes,
    int ChargeableMinutes,
    decimal RatePerMinute,
    decimal Amount,
    decimal? AppliedAmount);

public sealed record EarlyDeductionPreviewDto(int Year, int Month, EarlyDeductionRuleDto Rule, bool PayrollLocked, IReadOnlyList<EarlyDeductionRowDto> Rows, decimal TotalAmount);

public sealed record ApplyEarlyDeductionRequest(
    Guid CompanyId,
    int YearNo,
    int MonthNo,
    string Method,
    int GraceMinutes,
    decimal RatePerMinute,
    IReadOnlyList<Guid>? EmployeeIds);

public sealed record ApplyEarlyDeductionResultDto(int Created, int Updated, int Removed, decimal TotalAmount);

public sealed record SalaryPaymentDto(Guid Id, Guid EmployeeId, string EmployeeCode, string Name, int YearNo, int MonthNo, decimal Amount, string Method, string? Reference, DateOnly PaidOn);

public sealed record SalaryPaymentStatusRowDto(PayEmployeeDto Employee, decimal NetPayable, decimal Paid, decimal Due, string Status);

public sealed record SalaryPaymentsDto(int Year, int Month, IReadOnlyList<SalaryPaymentStatusRowDto> Rows, IReadOnlyList<SalaryPaymentDto> Payments);

public sealed record SalaryPaymentItem(Guid EmployeeId, decimal? Amount);

public sealed record CreateSalaryPaymentsRequest(
    Guid CompanyId,
    int YearNo,
    int MonthNo,
    string Method,
    string? Reference,
    DateOnly PaidOn,
    IReadOnlyList<SalaryPaymentItem> Items);

public sealed record BonusPreviewRowDto(
    PayEmployeeDto Employee,
    decimal Basic,
    decimal Gross,
    int ServiceMonths,
    decimal Percent,
    decimal Amount,
    decimal Stamp,
    decimal Net);

public sealed record BonusPreviewDto(string BonusType, DateOnly AsOf, string BaseOn, decimal Percentage, IReadOnlyList<BonusPreviewRowDto> Rows, decimal TotalAmount);

public sealed record MaternityBillDto(
    Guid Id,
    PayEmployeeDto Employee,
    DateOnly ApplicationDate,
    DateOnly ExpectedDelivery,
    DateOnly LeaveFrom,
    DateOnly LeaveTo,
    int BenefitDays,
    decimal AvgDailyWage,
    decimal FirstInstallment,
    decimal SecondInstallment,
    DateOnly? FirstPaidOn,
    DateOnly? SecondPaidOn,
    string Status,
    string? Remarks);

public sealed record CreateMaternityBillRequest(Guid CompanyId, Guid EmployeeId, DateOnly ApplicationDate, DateOnly ExpectedDelivery, string? Remarks);

public sealed record PayMaternityInstallmentRequest(int Installment, DateOnly PaidOn);

public sealed record FinalSettlementReportRowDto(
    Guid Id,
    PayEmployeeDto Employee,
    DateOnly SettlementDate,
    DateOnly LastWorkingDate,
    int ServiceYears,
    decimal SalaryPayable,
    decimal EarnLeaveAmount,
    decimal ServiceBenefitAmount,
    decimal GratuityAmount,
    decimal AdvanceDeduction,
    decimal OtherDeduction,
    decimal NetPayable,
    string Status);

public sealed record FinalSettlementReportDto(IReadOnlyList<FinalSettlementReportRowDto> Rows, decimal TotalNetPayable);

// =============================================================================
// Shared helpers
// =============================================================================

internal static class HrOps
{
    /// <summary>Revenue stamp (৳) deducted from a salary or bonus that is paid.</summary>
    public const decimal Stamp = 10m;
    public const string EarlyDeductionType = "EarlyDeparture";
    public static readonly string[] PaymentMethods = ["Cash", "Bank", "Mobile Banking"];
    private static readonly string[] LockedStatuses = ["Approved", "Locked", "Paid", "Disbursed"];

    public static void ValidateMonth(int year, int month)
    {
        if (year is < 2000 or > 2200 || month is < 1 or > 12)
            throw new BusinessRuleException("INVALID_MONTH", "Provide a valid year and month (1–12).");
    }

    public static bool IsLocked(IPayrollDbContext db, Guid companyId, int year, int month) =>
        db.EmployeePayrolls.Any(x => x.CompanyId == companyId && x.YearNo == year && x.MonthNo == month && LockedStatuses.Contains(x.Status));

    public static PayEmployeeDto ToDto(Guid id, EmployeeSnapshot? s) =>
        new(id, s?.EmployeeCode ?? string.Empty, s?.EmployeeName ?? string.Empty, s?.DepartmentName ?? string.Empty,
            s?.SectionName ?? string.Empty, s?.DesignationName ?? string.Empty, s?.LineName ?? string.Empty,
            s?.JoinDate, s?.BankAccountNo);

    /// <summary>Active employees plus any requested ids that are no longer active (e.g. resigned).</summary>
    public static async Task<Dictionary<Guid, EmployeeSnapshot>> LoadEmployeesAsync(
        IEmployeeServiceClient employees, Guid companyId, IEnumerable<Guid> ids, CancellationToken ct)
    {
        var map = (await employees.GetActiveEmployeesAsync(companyId, ct))
            .GroupBy(e => e.EmployeeId)
            .ToDictionary(g => g.Key, g => g.First());
        foreach (var id in ids.Distinct().Where(id => !map.ContainsKey(id)))
        {
            var s = await employees.GetEmployeeByIdAsync(companyId, id, ct);
            if (s is not null) map[id] = s;
        }
        return map;
    }

    public static bool Matches(EmployeeSnapshot? s, string? department, string? search)
    {
        if (!string.IsNullOrWhiteSpace(department) &&
            !string.Equals(s?.DepartmentName, department, StringComparison.OrdinalIgnoreCase))
            return false;
        if (string.IsNullOrWhiteSpace(search)) return true;
        var t = search.Trim();
        return (s?.EmployeeCode?.Contains(t, StringComparison.OrdinalIgnoreCase) ?? false)
            || (s?.EmployeeName?.Contains(t, StringComparison.OrdinalIgnoreCase) ?? false);
    }

    public static int ServiceMonths(DateOnly join, DateOnly asOf)
    {
        var months = (asOf.Year - join.Year) * 12 + asOf.Month - join.Month;
        if (asOf.Day < join.Day) months--;
        return Math.Max(0, months);
    }

    public static readonly string[] EarlyMethods = ["BasicPerMinute", "GrossPerMinute", "FixedPerMinute", "HalfDayPer4Hours"];

    public static EarlyDeductionRuleDto NormalizeRule(string? method, int grace, decimal rate)
    {
        var m = string.IsNullOrWhiteSpace(method)
            ? "BasicPerMinute"
            : EarlyMethods.FirstOrDefault(x => string.Equals(x, method.Trim(), StringComparison.OrdinalIgnoreCase))
              ?? throw new BusinessRuleException("INVALID_METHOD", "Method must be BasicPerMinute, GrossPerMinute, FixedPerMinute or HalfDayPer4Hours.");
        if (grace is < 0 or > 600)
            throw new BusinessRuleException("INVALID_GRACE", "Grace minutes must be between 0 and 600.");
        if (m == "FixedPerMinute" && rate is <= 0 or > 100)
            throw new BusinessRuleException("INVALID_RATE", "Fixed rate per minute must be more than 0 and at most ৳100.");
        return new EarlyDeductionRuleDto(m, grace, m == "FixedPerMinute" ? rate : 0);
    }

    public static (int Chargeable, decimal Rate, decimal Amount) EarlyDeduction(EarlyDeductionRuleDto rule, decimal basic, decimal gross, int deductibleMinutes)
    {
        var chargeable = Math.Max(0, deductibleMinutes - rule.GraceMinutes);
        if (chargeable == 0) return (0, 0, 0);
        static decimal Round(decimal v) => Math.Round(v, 0, MidpointRounding.AwayFromZero);
        switch (rule.Method)
        {
            case "HalfDayPer4Hours":
                var halfDay = Round(basic / 30m / 2m);
                return (chargeable, halfDay, (chargeable / 240) * halfDay);
            case "FixedPerMinute":
                return (chargeable, rule.RatePerMinute, Round(chargeable * rule.RatePerMinute));
            case "GrossPerMinute":
                var g = gross / 30m / 480m;
                return (chargeable, Math.Round(g, 4), Round(g * chargeable));
            default:
                var b = basic / 30m / 480m;
                return (chargeable, Math.Round(b, 4), Round(b * chargeable));
        }
    }
}

// =============================================================================
// Salary sheet rows (feeds Salary Top Sheet and Salary Process with Early Deduction)
// =============================================================================

public sealed record GetSalarySheetQuery(Guid CompanyId, int YearNo, int MonthNo, EarlyDeductionRuleDto Rule, string? Department, string? Search, bool IsCompliance = false)
    : IRequest<ApiResponse<SalarySheetDto>>;

public sealed record GetTopSheetQuery(Guid CompanyId, int YearNo, int MonthNo, bool IsCompliance = false) : IRequest<ApiResponse<TopSheetDto>>;

public sealed record GetEarlyDeductionPreviewQuery(Guid CompanyId, int YearNo, int MonthNo, EarlyDeductionRuleDto Rule, string? Department, string? Search)
    : IRequest<ApiResponse<EarlyDeductionPreviewDto>>;

public sealed record ApplyEarlyDeductionCommand(ApplyEarlyDeductionRequest Request) : IRequest<ApiResponse<ApplyEarlyDeductionResultDto>>;

public sealed class SalarySheetHandlers(
    IPayrollDbContext db,
    IEmployeeServiceClient employees,
    IAttendanceEarlyMinutesClient attendance,
    IAttendanceServiceClient? attendanceServiceClient = null) :
    IRequestHandler<GetSalarySheetQuery, ApiResponse<SalarySheetDto>>,
    IRequestHandler<GetTopSheetQuery, ApiResponse<TopSheetDto>>,
    IRequestHandler<GetEarlyDeductionPreviewQuery, ApiResponse<EarlyDeductionPreviewDto>>,
    IRequestHandler<ApplyEarlyDeductionCommand, ApiResponse<ApplyEarlyDeductionResultDto>>
{
    public async Task<ApiResponse<SalarySheetDto>> Handle(GetSalarySheetQuery q, CancellationToken ct)
    {
        HrOps.ValidateMonth(q.YearNo, q.MonthNo);
        var payrolls = db.EmployeePayrolls
            .Where(x => x.CompanyId == q.CompanyId && x.YearNo == q.YearNo && x.MonthNo == q.MonthNo)
            .ToList();
        var map = await HrOps.LoadEmployeesAsync(employees, q.CompanyId, payrolls.Select(p => p.EmployeeId), ct);
        var early = (await attendance.GetEarlyMinutesAsync(q.CompanyId, q.YearNo, q.MonthNo, ct)).ToDictionary(x => x.EmployeeId);
        var applied = AppliedEarlyEntries(q.CompanyId, q.YearNo, q.MonthNo);
        var adjustments = await ResolveAdjustmentsAsync(q.IsCompliance, q.CompanyId, q.YearNo, q.MonthNo, payrolls, map, ct);

        var rows = payrolls
            .Where(p => HrOps.Matches(map.GetValueOrDefault(p.EmployeeId), q.Department, q.Search))
            .Select(p =>
            {
                var minutes = early.TryGetValue(p.EmployeeId, out var e) ? e.DeductibleMinutes : 0;
                var (_, _, earlyAmount) = HrOps.EarlyDeduction(q.Rule, p.BasicSalary, p.GrossSalary, minutes);
                // A saved early deduction sits inside OtherDeduction only if salary was processed after it was saved.
                decimal? appliedEarly = applied.TryGetValue(p.EmployeeId, out var a) ? a.Amount : null;
                var included = appliedEarly is not null && p.CreatedAt >= a.SavedAt ? appliedEarly.Value : 0;
                var other = Math.Max(0, p.OtherDeduction - included);
                // Compliance sees OT capped at 2 h/day like the Job Card, with net lowered by the OT difference.
                var adj = adjustments.GetValueOrDefault(p.EmployeeId);
                var netSalary = adj?.NetSalary ?? p.NetSalary;
                var stamp = netSalary > 0 ? HrOps.Stamp : 0;
                var before = Math.Max(0, netSalary + included - stamp);
                return new SalarySheetRowDto(
                    HrOps.ToDto(p.EmployeeId, map.GetValueOrDefault(p.EmployeeId)),
                    p.GrossSalary, p.BasicSalary, p.HouseRent, p.MedicalAllowance, p.ConveyanceAllowance, p.FoodAllowance,
                    p.WorkingDays, p.PresentDays, p.AbsentDays, p.LeaveDays, p.AbsentDeduction,
                    adj?.OvertimeHours ?? p.OvertimeHours, p.OvertimeRate, adj?.OvertimeAmount ?? p.OvertimeAmount,
                    p.AttendanceBonusAmount,
                    p.AdvanceDeduction, stamp, other + p.LateDeduction + p.LoanDeduction + p.TaxDeduction + p.ProvidentFundDeduction,
                    minutes, earlyAmount, appliedEarly, before, Math.Max(0, before - (appliedEarly ?? 0)), p.Status);
            })
            .OrderBy(r => r.Employee.Department).ThenBy(r => r.Employee.EmployeeCode, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var totals = new SalarySheetTotalsDto(
            rows.Count, rows.Sum(r => r.Gross), rows.Sum(r => r.OtAmount),
            rows.Sum(r => r.AbsentDeduction + r.AdvanceDeduction + r.Stamp + r.OtherDeduction),
            rows.Sum(r => r.AppliedEarlyDeduction ?? 0), rows.Sum(r => r.NetPayable));
        return ApiResponse<SalarySheetDto>.Ok(new SalarySheetDto(q.YearNo, q.MonthNo, payrolls.Count > 0, q.Rule, rows, totals));
    }

    public async Task<ApiResponse<TopSheetDto>> Handle(GetTopSheetQuery q, CancellationToken ct)
    {
        HrOps.ValidateMonth(q.YearNo, q.MonthNo);
        var payrolls = db.EmployeePayrolls
            .Where(x => x.CompanyId == q.CompanyId && x.YearNo == q.YearNo && x.MonthNo == q.MonthNo)
            .ToList();
        var map = await HrOps.LoadEmployeesAsync(employees, q.CompanyId, payrolls.Select(p => p.EmployeeId), ct);
        var adjustments = await ResolveAdjustmentsAsync(q.IsCompliance, q.CompanyId, q.YearNo, q.MonthNo, payrolls, map, ct);

        TopSheetRowDto Sum(string name, IEnumerable<EmployeePayroll> items)
        {
            var list = items.ToList();
            decimal OtHours(EmployeePayroll x) =>
                adjustments.TryGetValue(x.EmployeeId, out var a) ? a.OvertimeHours : x.OvertimeHours;
            decimal OtAmount(EmployeePayroll x) =>
                adjustments.TryGetValue(x.EmployeeId, out var a) ? a.OvertimeAmount : x.OvertimeAmount;
            decimal Net(EmployeePayroll x) =>
                adjustments.TryGetValue(x.EmployeeId, out var a) ? a.NetSalary : x.NetSalary;
            return new TopSheetRowDto(name, list.Count,
                list.Sum(x => x.GrossSalary), list.Sum(x => x.BasicSalary), list.Sum(OtHours),
                list.Sum(OtAmount), list.Sum(x => x.AttendanceBonusAmount), list.Sum(x => x.TotalDeduction),
                list.Sum(Net));
        }

        var rows = payrolls
            .GroupBy(p => map.GetValueOrDefault(p.EmployeeId)?.DepartmentName is { Length: > 0 } d ? d : "Unassigned")
            .OrderBy(g => g.Key)
            .Select(g => Sum(g.Key, g))
            .ToList();
        return ApiResponse<TopSheetDto>.Ok(new TopSheetDto(q.YearNo, q.MonthNo, rows, Sum("Total", payrolls)));
    }

    public async Task<ApiResponse<EarlyDeductionPreviewDto>> Handle(GetEarlyDeductionPreviewQuery q, CancellationToken ct)
    {
        HrOps.ValidateMonth(q.YearNo, q.MonthNo);
        var rows = await BuildEarlyRowsAsync(q.CompanyId, q.YearNo, q.MonthNo, q.Rule, ct);
        var filtered = rows
            .Where(r => HrOps.Matches(r.Snapshot, q.Department, q.Search))
            .Select(r => r.Row)
            .ToList();
        return ApiResponse<EarlyDeductionPreviewDto>.Ok(new EarlyDeductionPreviewDto(
            q.YearNo, q.MonthNo, q.Rule, HrOps.IsLocked(db, q.CompanyId, q.YearNo, q.MonthNo), filtered, filtered.Sum(r => r.Amount)));
    }

    public async Task<ApiResponse<ApplyEarlyDeductionResultDto>> Handle(ApplyEarlyDeductionCommand command, CancellationToken ct)
    {
        var r = command.Request;
        HrOps.ValidateMonth(r.YearNo, r.MonthNo);
        var rule = HrOps.NormalizeRule(r.Method, r.GraceMinutes, r.RatePerMinute);
        if (HrOps.IsLocked(db, r.CompanyId, r.YearNo, r.MonthNo))
            throw new BusinessRuleException("PAYROLL_LOCKED", "Payroll for this month is already approved; early deduction cannot change.");

        var only = r.EmployeeIds is { Count: > 0 } ? r.EmployeeIds.ToHashSet() : null;
        var rows = (await BuildEarlyRowsAsync(r.CompanyId, r.YearNo, r.MonthNo, rule, ct))
            .Where(x => only is null || only.Contains(x.Row.Employee.EmployeeId))
            .ToList();
        var existing = db.PayrollDeductionEntries
            .Where(x => x.CompanyId == r.CompanyId && x.YearNo == r.YearNo && x.MonthNo == r.MonthNo && x.DeductionType == HrOps.EarlyDeductionType)
            .ToList()
            .GroupBy(x => x.EmployeeId)
            .ToDictionary(g => g.Key, g => g.First());

        int created = 0, updated = 0, removed = 0;
        foreach (var (row, _) in rows)
        {
            var id = row.Employee.EmployeeId;
            existing.TryGetValue(id, out var entry);
            if (row.Amount <= 0)
            {
                if (entry is not null) { db.Remove(entry); removed++; }
                continue;
            }
            var remarks = $"{row.ChargeableMinutes} min × ৳{row.RatePerMinute:0.####} ({rule.Method}, grace {rule.GraceMinutes} min)";
            if (entry is null)
            {
                db.Add(new PayrollDeductionEntry
                {
                    CompanyId = r.CompanyId,
                    EmployeeId = id,
                    DeductionType = HrOps.EarlyDeductionType,
                    Amount = row.Amount,
                    YearNo = r.YearNo,
                    MonthNo = r.MonthNo,
                    Status = "Approved",
                    Remarks = remarks,
                });
                created++;
            }
            else
            {
                entry.Amount = row.Amount;
                entry.Status = "Approved";
                entry.Remarks = remarks;
                // CreatedAt marks when the amount was last set; the salary sheet compares it with the processed row.
                entry.CreatedAt = BusinessTime.Now;
                updated++;
            }
        }
        await db.SaveChangesAsync(ct);
        var total = rows.Sum(x => x.Row.Amount);
        return ApiResponse<ApplyEarlyDeductionResultDto>.Ok(
            new ApplyEarlyDeductionResultDto(created, updated, removed, total),
            "Early deduction saved. Re-process salary for the month to include it.");
    }

    private async Task<IReadOnlyDictionary<Guid, PayrollComplianceAdjustment>> ResolveAdjustmentsAsync(
        bool isCompliance,
        Guid companyId,
        int year,
        int month,
        IReadOnlyList<EmployeePayroll> payrolls,
        IReadOnlyDictionary<Guid, EmployeeSnapshot> map,
        CancellationToken ct)
    {
        if (!isCompliance || attendanceServiceClient is null)
        {
            return new Dictionary<Guid, PayrollComplianceAdjustment>();
        }

        return await ComplianceOvertimeAdjustment.ResolveAsync(
            attendanceServiceClient, companyId, year, month, payrolls, map, ct);
    }

    private Dictionary<Guid, (decimal Amount, DateTime SavedAt)> AppliedEarlyEntries(Guid companyId, int year, int month) =>
        db.PayrollDeductionEntries
            .Where(x => x.CompanyId == companyId && x.YearNo == year && x.MonthNo == month
                        && x.DeductionType == HrOps.EarlyDeductionType && x.Status == "Approved")
            .ToList()
            .GroupBy(x => x.EmployeeId)
            .ToDictionary(g => g.Key, g => (g.Sum(x => x.Amount), g.Max(x => x.CreatedAt)));

    private Dictionary<Guid, decimal> AppliedEarly(Guid companyId, int year, int month) =>
        db.PayrollDeductionEntries
            .Where(x => x.CompanyId == companyId && x.YearNo == year && x.MonthNo == month
                        && x.DeductionType == HrOps.EarlyDeductionType && x.Status == "Approved")
            .ToList()
            .GroupBy(x => x.EmployeeId)
            .ToDictionary(g => g.Key, g => g.Sum(x => x.Amount));

    private async Task<List<(EarlyDeductionRowDto Row, EmployeeSnapshot? Snapshot)>> BuildEarlyRowsAsync(
        Guid companyId, int year, int month, EarlyDeductionRuleDto rule, CancellationToken ct)
    {
        var early = await attendance.GetEarlyMinutesAsync(companyId, year, month, ct);
        var ids = early.Select(e => e.EmployeeId).ToList();
        var map = await HrOps.LoadEmployeesAsync(employees, companyId, ids, ct);
        var basics = db.EmployeeSalaries
            .Where(s => s.CompanyId == companyId && s.IsCurrent && ids.Contains(s.EmployeeId))
            .ToList()
            .GroupBy(s => s.EmployeeId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(s => s.EffectiveFrom).First());
        // Fall back to the processed sheet when no salary row exists in payroll yet.
        var processed = db.EmployeePayrolls
            .Where(p => p.CompanyId == companyId && p.YearNo == year && p.MonthNo == month && ids.Contains(p.EmployeeId))
            .ToList()
            .GroupBy(p => p.EmployeeId)
            .ToDictionary(g => g.Key, g => g.First());
        var applied = AppliedEarly(companyId, year, month);

        return early
            .Select(e =>
            {
                decimal basic, gross;
                if (basics.TryGetValue(e.EmployeeId, out var sal)) (basic, gross) = (sal.BasicSalary, sal.GrossSalary);
                else if (processed.TryGetValue(e.EmployeeId, out var pr)) (basic, gross) = (pr.BasicSalary, pr.GrossSalary);
                else (basic, gross) = (0, 0);
                var (chargeable, rate, amount) = HrOps.EarlyDeduction(rule, basic, gross, e.DeductibleMinutes);
                var s = map.GetValueOrDefault(e.EmployeeId);
                decimal? already = applied.TryGetValue(e.EmployeeId, out var a) ? a : null;
                return (new EarlyDeductionRowDto(HrOps.ToDto(e.EmployeeId, s), basic, e.EarlyMinutes, e.ApprovedMinutes,
                    chargeable, rate, amount, already), s);
            })
            .OrderByDescending(x => x.Item1.Amount)
            .ToList();
    }
}

// =============================================================================
// Salary payments
// =============================================================================

public sealed record GetSalaryPaymentsQuery(Guid CompanyId, int YearNo, int MonthNo, string? Department, string? Search) : IRequest<ApiResponse<SalaryPaymentsDto>>;

public sealed record CreateSalaryPaymentsCommand(CreateSalaryPaymentsRequest Request, Guid? PaidBy) : IRequest<ApiResponse<IReadOnlyList<SalaryPaymentDto>>>;

public sealed record VoidSalaryPaymentCommand(Guid CompanyId, Guid Id) : IRequest<ApiResponse<bool>>;

public sealed class SalaryPaymentHandlers(IPayrollDbContext db, IEmployeeServiceClient employees) :
    IRequestHandler<GetSalaryPaymentsQuery, ApiResponse<SalaryPaymentsDto>>,
    IRequestHandler<CreateSalaryPaymentsCommand, ApiResponse<IReadOnlyList<SalaryPaymentDto>>>,
    IRequestHandler<VoidSalaryPaymentCommand, ApiResponse<bool>>
{
    public async Task<ApiResponse<SalaryPaymentsDto>> Handle(GetSalaryPaymentsQuery q, CancellationToken ct)
    {
        HrOps.ValidateMonth(q.YearNo, q.MonthNo);
        var payrolls = db.EmployeePayrolls
            .Where(x => x.CompanyId == q.CompanyId && x.YearNo == q.YearNo && x.MonthNo == q.MonthNo)
            .ToList();
        var payments = db.SalaryPayments
            .Where(x => x.CompanyId == q.CompanyId && x.YearNo == q.YearNo && x.MonthNo == q.MonthNo)
            .ToList();
        var map = await HrOps.LoadEmployeesAsync(employees, q.CompanyId, payrolls.Select(p => p.EmployeeId).Concat(payments.Select(p => p.EmployeeId)), ct);
        var paidBy = payments.GroupBy(p => p.EmployeeId).ToDictionary(g => g.Key, g => g.Sum(p => p.Amount));

        var rows = payrolls
            .Where(p => HrOps.Matches(map.GetValueOrDefault(p.EmployeeId), q.Department, q.Search))
            .Select(p =>
            {
                var net = Payable(p);
                var paid = paidBy.GetValueOrDefault(p.EmployeeId);
                var due = Math.Max(0, net - paid);
                var status = paid <= 0 ? "Unpaid" : due > 0 ? "Partial" : "Paid";
                return new SalaryPaymentStatusRowDto(HrOps.ToDto(p.EmployeeId, map.GetValueOrDefault(p.EmployeeId)), net, paid, due, status);
            })
            .OrderBy(r => r.Employee.EmployeeCode, StringComparer.OrdinalIgnoreCase)
            .ToList();
        var history = payments
            .OrderByDescending(p => p.PaidOn).ThenByDescending(p => p.CreatedAt)
            .Select(p => ToDto(p, map.GetValueOrDefault(p.EmployeeId)))
            .ToList();
        return ApiResponse<SalaryPaymentsDto>.Ok(new SalaryPaymentsDto(q.YearNo, q.MonthNo, rows, history));
    }

    public async Task<ApiResponse<IReadOnlyList<SalaryPaymentDto>>> Handle(CreateSalaryPaymentsCommand command, CancellationToken ct)
    {
        var r = command.Request;
        HrOps.ValidateMonth(r.YearNo, r.MonthNo);
        var method = HrOps.PaymentMethods.FirstOrDefault(m => string.Equals(m, r.Method?.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? throw new BusinessRuleException("INVALID_METHOD", "Method must be Cash, Bank or Mobile Banking.");
        if (method != "Cash" && string.IsNullOrWhiteSpace(r.Reference))
            throw new BusinessRuleException("REFERENCE_REQUIRED", "A transaction reference is required for bank and mobile payments.");
        if (r.Items is not { Count: > 0 })
            throw new BusinessRuleException("NO_EMPLOYEES", "Select at least one employee.");
        if (r.Items.Count > 2000)
            throw new BusinessRuleException("TOO_MANY", "Pay at most 2000 employees at a time.");

        var ids = r.Items.Select(i => i.EmployeeId).Distinct().ToList();
        var payrolls = db.EmployeePayrolls
            .Where(x => x.CompanyId == r.CompanyId && x.YearNo == r.YearNo && x.MonthNo == r.MonthNo && ids.Contains(x.EmployeeId))
            .ToList()
            .GroupBy(x => x.EmployeeId)
            .ToDictionary(g => g.Key, g => g.First());
        var paid = db.SalaryPayments
            .Where(x => x.CompanyId == r.CompanyId && x.YearNo == r.YearNo && x.MonthNo == r.MonthNo && ids.Contains(x.EmployeeId))
            .ToList()
            .GroupBy(x => x.EmployeeId)
            .ToDictionary(g => g.Key, g => g.Sum(x => x.Amount));

        var created = new List<SalaryPayment>();
        foreach (var item in r.Items.GroupBy(i => i.EmployeeId).Select(g => g.Last()))
        {
            if (!payrolls.TryGetValue(item.EmployeeId, out var payroll))
                throw new BusinessRuleException("NOT_PROCESSED", "Salary is not processed for one or more selected employees.");
            var due = Math.Max(0, Payable(payroll) - paid.GetValueOrDefault(item.EmployeeId));
            var amount = item.Amount ?? due;
            if (amount <= 0) continue;
            if (amount > due)
                throw new BusinessRuleException("OVERPAYMENT", $"Amount ৳{amount:0.##} is more than the due ৳{due:0.##}.");
            var payment = new SalaryPayment
            {
                CompanyId = r.CompanyId,
                EmployeeId = item.EmployeeId,
                YearNo = r.YearNo,
                MonthNo = r.MonthNo,
                Amount = amount,
                Method = method,
                Reference = string.IsNullOrWhiteSpace(r.Reference) ? null : r.Reference.Trim(),
                PaidOn = r.PaidOn,
                PaidBy = command.PaidBy,
            };
            db.Add(payment);
            created.Add(payment);
        }
        if (created.Count == 0)
            throw new BusinessRuleException("NOTHING_DUE", "Nothing is due for the selected employees.");
        await db.SaveChangesAsync(ct);

        var map = await HrOps.LoadEmployeesAsync(employees, r.CompanyId, ids, ct);
        return ApiResponse<IReadOnlyList<SalaryPaymentDto>>.Ok(
            created.Select(p => ToDto(p, map.GetValueOrDefault(p.EmployeeId))).ToList(),
            $"{created.Count} payment(s) recorded.");
    }

    public async Task<ApiResponse<bool>> Handle(VoidSalaryPaymentCommand command, CancellationToken ct)
    {
        var payment = db.SalaryPayments.FirstOrDefault(x => x.Id == command.Id && x.CompanyId == command.CompanyId);
        if (payment is null) return ApiResponse<bool>.Fail("Payment not found.", "NOT_FOUND");
        payment.IsVoided = true;
        await db.SaveChangesAsync(ct);
        return ApiResponse<bool>.Ok(true, "Payment voided.");
    }

    /// <summary>What the employee receives: net salary less the revenue stamp.</summary>
    private static decimal Payable(EmployeePayroll p) => Math.Max(0, p.NetSalary - (p.NetSalary > 0 ? HrOps.Stamp : 0));

    private static SalaryPaymentDto ToDto(SalaryPayment p, EmployeeSnapshot? s) =>
        new(p.Id, p.EmployeeId, s?.EmployeeCode ?? string.Empty, s?.EmployeeName ?? string.Empty, p.YearNo, p.MonthNo,
            p.Amount, p.Method, p.Reference, p.PaidOn);
}

// =============================================================================
// Bonus preview (same rule as POST /api/v1/payroll/bonuses/process-festival)
// =============================================================================

public sealed record GetBonusPreviewQuery(Guid CompanyId, string BonusType, DateOnly AsOf, string BaseOn, decimal Percentage, string? Department, string? Search)
    : IRequest<ApiResponse<BonusPreviewDto>>;

public sealed class BonusPreviewHandler(IPayrollDbContext db, IEmployeeServiceClient employees, IBonusCalculationService bonus)
    : IRequestHandler<GetBonusPreviewQuery, ApiResponse<BonusPreviewDto>>
{
    public async Task<ApiResponse<BonusPreviewDto>> Handle(GetBonusPreviewQuery q, CancellationToken ct)
    {
        if (q.Percentage is < 0 or > 200)
            throw new BusinessRuleException("INVALID_PERCENTAGE", "Percentage must be between 0 and 200.");
        var baseOn = string.Equals(q.BaseOn, "Gross", StringComparison.OrdinalIgnoreCase) ? "Gross" : "Basic";
        var active = await employees.GetActiveEmployeesAsync(q.CompanyId, ct);
        var ids = active.Select(e => e.EmployeeId).ToList();
        var salaries = db.EmployeeSalaries
            .Where(s => s.CompanyId == q.CompanyId && s.IsCurrent && ids.Contains(s.EmployeeId))
            .ToList()
            .GroupBy(s => s.EmployeeId)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(s => s.EffectiveFrom).First());
        var bonusDate = new DateOnly(q.AsOf.Year, q.AsOf.Month, 1);

        var rows = active
            .Where(e => HrOps.Matches(e, q.Department, q.Search))
            .Select(e =>
            {
                salaries.TryGetValue(e.EmployeeId, out var s);
                var basic = s?.BasicSalary ?? 0;
                var gross = s?.GrossSalary ?? 0;
                var baseAmount = baseOn == "Basic" ? basic : gross;
                var amount = bonus.CalculateFestivalBonus(baseAmount, e.JoinDate, bonusDate);
                if (q.Percentage > 0)
                    amount = decimal.Round(baseAmount * q.Percentage / 100m, 2, MidpointRounding.AwayFromZero);
                var percent = baseAmount > 0 ? Math.Round(amount / baseAmount * 100m, 2) : 0;
                var stamp = amount > 0 ? HrOps.Stamp : 0;
                return new BonusPreviewRowDto(HrOps.ToDto(e.EmployeeId, e), basic, gross, HrOps.ServiceMonths(e.JoinDate, q.AsOf),
                    percent, amount, stamp, Math.Max(0, amount - stamp));
            })
            .OrderBy(r => r.Employee.EmployeeCode, StringComparer.OrdinalIgnoreCase)
            .ToList();
        return ApiResponse<BonusPreviewDto>.Ok(new BonusPreviewDto(q.BonusType, q.AsOf, baseOn, q.Percentage, rows, rows.Sum(r => r.Amount)));
    }
}

// =============================================================================
// Maternity bills (Labour Act §46–48)
// =============================================================================

public sealed record GetMaternityBillsQuery(Guid CompanyId, string? Status, string? Search) : IRequest<ApiResponse<IReadOnlyList<MaternityBillDto>>>;

public sealed record CreateMaternityBillCommand(CreateMaternityBillRequest Request) : IRequest<ApiResponse<MaternityBillDto>>;

public sealed record PayMaternityInstallmentCommand(Guid CompanyId, Guid Id, PayMaternityInstallmentRequest Request) : IRequest<ApiResponse<MaternityBillDto>>;

public sealed class MaternityBillHandlers(IPayrollDbContext db, IEmployeeServiceClient employees) :
    IRequestHandler<GetMaternityBillsQuery, ApiResponse<IReadOnlyList<MaternityBillDto>>>,
    IRequestHandler<CreateMaternityBillCommand, ApiResponse<MaternityBillDto>>,
    IRequestHandler<PayMaternityInstallmentCommand, ApiResponse<MaternityBillDto>>
{
    private const int BenefitDays = 112;
    private const int DaysBeforeDelivery = 56;

    public async Task<ApiResponse<IReadOnlyList<MaternityBillDto>>> Handle(GetMaternityBillsQuery q, CancellationToken ct)
    {
        var bills = db.MaternityBills.Where(x => x.CompanyId == q.CompanyId).ToList();
        if (!string.IsNullOrWhiteSpace(q.Status))
            bills = bills.Where(b => string.Equals(b.Status, q.Status, StringComparison.OrdinalIgnoreCase)).ToList();
        var map = await HrOps.LoadEmployeesAsync(employees, q.CompanyId, bills.Select(b => b.EmployeeId), ct);
        var rows = bills
            .Where(b => HrOps.Matches(map.GetValueOrDefault(b.EmployeeId), null, q.Search))
            .OrderByDescending(b => b.ApplicationDate)
            .Select(b => ToDto(b, map.GetValueOrDefault(b.EmployeeId)))
            .ToList();
        return ApiResponse<IReadOnlyList<MaternityBillDto>>.Ok(rows);
    }

    public async Task<ApiResponse<MaternityBillDto>> Handle(CreateMaternityBillCommand command, CancellationToken ct)
    {
        var r = command.Request;
        if (r.ExpectedDelivery <= r.ApplicationDate)
            throw new BusinessRuleException("INVALID_DATES", "Expected delivery must be after the application date.");
        var employee = await employees.GetEmployeeByIdAsync(r.CompanyId, r.EmployeeId, ct)
            ?? throw new BusinessRuleException("EMPLOYEE_NOT_FOUND", "Employee not found.");
        // §46: at least 6 months of service before the expected delivery.
        if (employee.JoinDate.AddMonths(6) > r.ExpectedDelivery)
            throw new BusinessRuleException("NOT_ELIGIBLE", "At least 6 months of service before the expected delivery is required.");
        if (db.MaternityBills.Any(x => x.CompanyId == r.CompanyId && x.EmployeeId == r.EmployeeId && x.ExpectedDelivery == r.ExpectedDelivery))
            throw new BusinessRuleException("DUPLICATE", "A maternity bill already exists for this delivery.");

        var avg = AverageDailyWage(r.CompanyId, r.EmployeeId, r.ApplicationDate);
        var half = Math.Round(avg * (BenefitDays / 2), 0, MidpointRounding.AwayFromZero);
        var bill = new MaternityBill
        {
            CompanyId = r.CompanyId,
            EmployeeId = r.EmployeeId,
            ApplicationDate = r.ApplicationDate,
            ExpectedDelivery = r.ExpectedDelivery,
            LeaveFrom = r.ExpectedDelivery.AddDays(-DaysBeforeDelivery),
            LeaveTo = r.ExpectedDelivery.AddDays(BenefitDays - DaysBeforeDelivery - 1),
            BenefitDays = BenefitDays,
            AvgDailyWage = avg,
            FirstInstallment = half,
            SecondInstallment = half,
            Remarks = r.Remarks?.Trim(),
        };
        db.Add(bill);
        await db.SaveChangesAsync(ct);
        return ApiResponse<MaternityBillDto>.Ok(ToDto(bill, employee), "Maternity bill created.");
    }

    public async Task<ApiResponse<MaternityBillDto>> Handle(PayMaternityInstallmentCommand command, CancellationToken ct)
    {
        var bill = db.MaternityBills.FirstOrDefault(x => x.Id == command.Id && x.CompanyId == command.CompanyId)
            ?? throw new BusinessRuleException("NOT_FOUND", "Maternity bill not found.");
        var r = command.Request;
        switch (r.Installment)
        {
            case 1 when bill.FirstPaidOn is null:
                bill.FirstPaidOn = r.PaidOn;
                bill.Status = "First Paid";
                break;
            case 2 when bill.FirstPaidOn is null:
                throw new BusinessRuleException("FIRST_UNPAID", "Pay the first installment first.");
            case 2 when bill.SecondPaidOn is null:
                bill.SecondPaidOn = r.PaidOn;
                bill.Status = "Fully Paid";
                break;
            case 1 or 2:
                throw new BusinessRuleException("ALREADY_PAID", "That installment is already paid.");
            default:
                throw new BusinessRuleException("INVALID_INSTALLMENT", "Installment must be 1 or 2.");
        }
        await db.SaveChangesAsync(ct);
        var s = await employees.GetEmployeeByIdAsync(command.CompanyId, bill.EmployeeId, ct);
        return ApiResponse<MaternityBillDto>.Ok(ToDto(bill, s), "Installment paid.");
    }

    /// <summary>§48: total wages of the 3 months before notice ÷ days actually worked. Falls back to gross ÷ 30.</summary>
    private decimal AverageDailyWage(Guid companyId, Guid employeeId, DateOnly applicationDate)
    {
        var months = Enumerable.Range(1, 3)
            .Select(i => applicationDate.AddMonths(-i))
            .Select(d => d.Year * 100 + d.Month)
            .ToList();
        var rows = db.EmployeePayrolls
            .Where(p => p.CompanyId == companyId && p.EmployeeId == employeeId)
            .ToList()
            .Where(p => months.Contains(p.YearNo * 100 + p.MonthNo))
            .ToList();
        var days = rows.Sum(p => p.PresentDays + p.HolidayPresentDays + p.WeeklyOffPresentDays);
        if (rows.Count > 0 && days > 0)
            return Math.Round(rows.Sum(p => p.TotalEarnings - p.FestivalBonusAmount) / days, 2);

        var gross = db.EmployeeSalaries
            .Where(s => s.CompanyId == companyId && s.EmployeeId == employeeId && s.IsCurrent)
            .Select(s => s.GrossSalary)
            .FirstOrDefault();
        return Math.Round(gross / 30m, 2);
    }

    private static MaternityBillDto ToDto(MaternityBill b, EmployeeSnapshot? s) =>
        new(b.Id, HrOps.ToDto(b.EmployeeId, s), b.ApplicationDate, b.ExpectedDelivery, b.LeaveFrom, b.LeaveTo, b.BenefitDays,
            b.AvgDailyWage, b.FirstInstallment, b.SecondInstallment, b.FirstPaidOn, b.SecondPaidOn, b.Status, b.Remarks);
}

// =============================================================================
// Final settlement report
// =============================================================================

public sealed record GetFinalSettlementReportQuery(Guid CompanyId, DateOnly? From, DateOnly? To, string? Status, string? Search)
    : IRequest<ApiResponse<FinalSettlementReportDto>>;

public sealed class FinalSettlementReportHandler(IPayrollDbContext db, IEmployeeServiceClient employees)
    : IRequestHandler<GetFinalSettlementReportQuery, ApiResponse<FinalSettlementReportDto>>
{
    public async Task<ApiResponse<FinalSettlementReportDto>> Handle(GetFinalSettlementReportQuery q, CancellationToken ct)
    {
        var query = db.FinalSettlements.Where(x => x.CompanyId == q.CompanyId);
        if (q.From is { } from) query = query.Where(x => x.LastWorkingDate >= from);
        if (q.To is { } to) query = query.Where(x => x.LastWorkingDate <= to);
        var list = query.ToList();
        if (!string.IsNullOrWhiteSpace(q.Status))
            list = list.Where(x => string.Equals(x.Status, q.Status, StringComparison.OrdinalIgnoreCase)).ToList();
        var map = await HrOps.LoadEmployeesAsync(employees, q.CompanyId, list.Select(x => x.EmployeeId), ct);

        var rows = list
            .Where(x => HrOps.Matches(map.GetValueOrDefault(x.EmployeeId), null, q.Search))
            .OrderByDescending(x => x.LastWorkingDate)
            .Select(x =>
            {
                var s = map.GetValueOrDefault(x.EmployeeId);
                var years = s is null ? 0 : HrOps.ServiceMonths(s.JoinDate, x.LastWorkingDate) / 12;
                return new FinalSettlementReportRowDto(x.Id, HrOps.ToDto(x.EmployeeId, s), x.SettlementDate, x.LastWorkingDate, years,
                    x.SalaryPayable, x.EarnLeaveAmount, x.ServiceBenefitAmount, x.GratuityAmount, x.AdvanceDeduction,
                    x.OtherDeduction, x.NetPayable, x.Status);
            })
            .ToList();
        return ApiResponse<FinalSettlementReportDto>.Ok(new FinalSettlementReportDto(rows, rows.Sum(r => r.NetPayable)));
    }
}

public static class HrOpsRules
{
    /// <summary>Revenue stamp deducted from net salary to get the payable amount (as on the salary sheet).</summary>
    public const decimal RevenueStamp = HrOps.Stamp;

    /// <summary>Validates and normalizes an early-deduction rule from query parameters.</summary>
    public static EarlyDeductionRuleDto Normalize(string? method, int graceMinutes, decimal ratePerMinute) =>
        HrOps.NormalizeRule(method, graceMinutes, ratePerMinute);
}
