using ComplianceService.Application;
using ComplianceService.Domain;
using Microsoft.Extensions.Options;

namespace ComplianceService.Infrastructure.Services;

/// <summary>What a report request may see: one company, some (or all) work locations, some (or all) standards.</summary>
public sealed record ReportScope(Guid CompanyId, IReadOnlyList<string> WorkLocations, IReadOnlyList<string> Standards, string GeneratedBy);

public sealed class ComplianceReportException(string code, string message) : Erp.BuildingBlocks.SharedKernel.BusinessRuleException(code, message);

/// <summary>
/// Composes every compliance report from IComplianceDataSource (the ERP's own records) and the published
/// rules. Internal (pre-audit) and auditor reports go through these same methods; only the scope differs.
/// </summary>
public sealed class ComplianceReportService(
    IComplianceDataSource data,
    ActiveRuleProvider rules,
    ComplianceEngine engine,
    IOptions<ComplianceReportOptions> options)
{
    private readonly ComplianceReportOptions _options = options.Value;
    private ReportComposer Composer => new(_options);

    public async Task<JobCardDto> JobCardAsync(ReportScope scope, Guid employeeId, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (facts, result, header) = await LoadAsync(scope, from, to, "job-card", "Job card", ct, employeeId);
        var employee = facts.Employee(employeeId)
            ?? throw new ComplianceReportException("NOT_FOUND", "The employee is not in your scope.");
        var days = facts.DaysByEmployee.TryGetValue(employeeId, out var ds) ? ds : [];
        return new JobCardDto(header, EmployeeRef.From(employee), days.Select(Composer.Day).ToList(), Composer.Totals(days),
            result.Findings.Where(f => f.EmployeeId == employeeId).ToList());
    }

    public async Task<TableReportDto<AttendanceSummaryRowDto>> AttendanceSummaryAsync(ReportScope scope, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (facts, result, header) = await LoadAsync(scope, from, to, "attendance-summary", "Attendance summary", ct);
        return new(header, Composer.AttendanceSummary(facts, result.Findings), result.Findings, result.Coverage);
    }

    public async Task<TableReportDto<OvertimeWeekRowDto>> OvertimeAsync(ReportScope scope, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (facts, result, header) = await LoadAsync(scope, from, to, "overtime", "Weekly hours and overtime", ct);
        var hoursRules = new HashSet<string> { "DailyHoursMax", "WeeklyHoursMax", "WeeklyRegularHoursMax", "WeeklyOvertimeMax",
            "AnnualAverageWeeklyHoursMax", "MaxConsecutiveWorkDays", "UnpaidOvertime" };
        var ruleKinds = (await rules.GetAsync(scope.CompanyId, from, to, scope.Standards, ct)).ToDictionary(r => (r.Set.Code, r.Rule.Code), r => r.Rule.Kind);
        var findings = result.Findings.Where(f => ruleKinds.TryGetValue((f.RuleSetCode, f.RuleCode), out var k) && hoursRules.Contains(k)).ToList();
        return new(header, Composer.OvertimeWeeks(facts), findings, result.Coverage);
    }

    public async Task<TableReportDto<PayrollRowDto>> PayrollAsync(ReportScope scope, int year, int month, CancellationToken ct)
    {
        if (month is < 1 or > 12 || year is < 2000 or > 2100) throw new ComplianceReportException("VALIDATION", "Invalid payroll month.");
        var from = new DateOnly(year, month, 1);
        var (facts, result, header) = await LoadAsync(scope, from, from.AddMonths(1).AddDays(-1), "payroll", "Payroll register", ct);
        return new(header, ReportComposer.Payroll(facts), result.Findings, result.Coverage);
    }

    public async Task<TableReportDto<LeaveRowDto>> LeaveAsync(ReportScope scope, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (facts, result, header) = await LoadAsync(scope, from, to, "leave", "Leave register", ct);
        return new(header, ReportComposer.Leave(facts), result.Findings, result.Coverage);
    }

    public async Task<TableReportDto<ComplianceFinding>> FindingsAsync(ReportScope scope, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (_, result, header) = await LoadAsync(scope, from, to, "findings", "Compliance warnings", ct);
        return new(header, result.Findings, [], result.Coverage);
    }

    public async Task<TableReportDto<CorrectionRowDto>> CorrectionsAsync(ReportScope scope, DateOnly from, DateOnly to, Guid? employeeId, CancellationToken ct)
    {
        var (facts, _, header) = await LoadAsync(scope, from, to, "corrections", "Correction history", ct, employeeId, evaluate: false);
        return new(header, ReportComposer.Corrections(facts), [], []);
    }

    public async Task<PreAuditDashboardDto> DashboardAsync(ReportScope scope, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var (facts, result, header) = await LoadAsync(scope, from, to, "pre-audit", "Pre-audit dashboard", ct);
        var warnings = new List<string>();
        if (result.VersionsUsed.Count == 0)
            warnings.Add("No published rule set applies to this company and period, so no compliance checks ran. Verify and publish the rule sets under Compliance → Rules.");
        if (!result.VersionsUsed.Any(v => v.Category == RuleCategory.Legal))
            warnings.Add("The Bangladesh Labour rule set is not published. Legal requirements are not being checked.");
        var gaps = facts.Days.Count(d => d.IsIncompleteAttendance);
        if (gaps > 0)
            warnings.Add($"{gaps} attendance day(s) lack an in or out punch. Hours on those days cannot be verified.");
        return ReportComposer.Dashboard(header, facts, result, warnings);
    }

    /// <summary>Employees in scope, for the job card picker. Includes separated employees (they may appear in past periods).</summary>
    public async Task<IReadOnlyList<EmployeeRef>> EmployeesAsync(ReportScope scope, string? search, CancellationToken ct)
    {
        var all = await data.GetEmployeesAsync(scope.CompanyId, scope.WorkLocations, ct);
        var q = search?.Trim();
        return all.Where(e => string.IsNullOrEmpty(q) || e.EmployeeCode.Contains(q, StringComparison.OrdinalIgnoreCase)
                || e.Name.Contains(q, StringComparison.OrdinalIgnoreCase) || e.CardNo.ToString() == q)
            .OrderBy(e => e.EmployeeCode).Take(200).Select(EmployeeRef.From).ToList();
    }

    public async Task<IReadOnlyList<string>> WorkLocationsAsync(Guid companyId, CancellationToken ct) =>
        await data.GetWorkLocationsAsync(companyId, ct);

    private async Task<(FactBundle Facts, EvaluationResult Result, ReportHeader Header)> LoadAsync(ReportScope scope, DateOnly from, DateOnly to,
        string report, string title, CancellationToken ct, Guid? employeeId = null, bool evaluate = true)
    {
        if (to < from) throw new ComplianceReportException("VALIDATION", "The period ends before it starts.");
        if (to.DayNumber - from.DayNumber + 1 > _options.MaxPeriodDays)
            throw new ComplianceReportException("VALIDATION", $"A report can cover at most {_options.MaxPeriodDays} days.");

        var employees = (await data.GetEmployeesAsync(scope.CompanyId, scope.WorkLocations, ct))
            .Where(e => employeeId is null || e.EmployeeId == employeeId).ToList();
        var ids = employees.Select(e => e.EmployeeId).ToList();
        // The data source shares the request's DbContexts, which allow one query at a time: load sequentially.
        var facts = new FactBundle
        {
            CompanyId = scope.CompanyId, From = from, To = to, Today = AuditorScopeService.Today(), Employees = employees,
            Days = await data.GetDaysAsync(scope.CompanyId, ids, from, to, ct),
            Payroll = await data.GetPayrollAsync(scope.CompanyId, ids, from, to, ct),
            Leaves = await data.GetLeavesAsync(scope.CompanyId, ids, from, to, ct),
            Corrections = await data.GetCorrectionsAsync(scope.CompanyId, ids, from, to, ct),
            Calendar = await data.GetCalendarAsync(scope.CompanyId, from, to.AddDays(60), ct),
        };
        var companyName = await data.GetCompanyNameAsync(scope.CompanyId, ct) ?? scope.CompanyId.ToString();

        var result = evaluate
            ? engine.Evaluate(await rules.GetAsync(scope.CompanyId, from, to, scope.Standards, ct), facts)
            : new EvaluationResult([], [], []);
        var header = new ReportHeader(report, title, scope.CompanyId, companyName, scope.WorkLocations, from, to,
            DateTime.UtcNow, scope.GeneratedBy, result.VersionsUsed, ReportComposer.DataStatement);
        return (facts, result, header);
    }
}
