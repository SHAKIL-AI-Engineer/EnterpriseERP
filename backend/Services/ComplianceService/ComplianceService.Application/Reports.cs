namespace ComplianceService.Application;

/// <summary>Report settings that are layout choices, not legal thresholds. Bound from configuration.</summary>
public sealed class ComplianceReportOptions
{
    public const string Section = "Compliance:Reports";
    /// <summary>Hours of a normal working day, used only to split punched time into regular and overtime columns.</summary>
    public decimal DailyRegularHours { get; set; } = 8;
    public DayOfWeek WeekStartsOn { get; set; } = DayOfWeek.Saturday;
    /// <summary>Largest period a single report may cover.</summary>
    public int MaxPeriodDays { get; set; } = 400;
}

public sealed record ReportHeader(
    string Report,
    string Title,
    Guid CompanyId,
    string CompanyName,
    IReadOnlyList<string> WorkLocations,
    DateOnly PeriodFrom,
    DateOnly PeriodTo,
    DateTime GeneratedAt,
    string GeneratedBy,
    IReadOnlyList<RuleVersionUsed> RuleVersions,
    string DataStatement);

public sealed record EmployeeRef(Guid EmployeeId, string EmployeeCode, int CardNo, string Name, string? Department,
    string? Designation, string? WorkLocation, string? Gender, DateOnly JoinDate)
{
    public static EmployeeRef From(EmployeeFact e) =>
        new(e.EmployeeId, e.EmployeeCode, e.CardNo, e.Name, e.Department, e.Designation, e.WorkLocation, e.Gender, e.JoinDate);
}

public sealed record JobCardDayDto(
    DateOnly Date,
    string Day,
    string Status,
    bool IsRestDay,
    DateTime? InTime,
    DateTime? OutTime,
    int BreakMinutes,
    decimal? WorkedHours,
    decimal? RegularHours,
    decimal? OvertimeHours,
    decimal RecordedOvertimeHours,
    decimal ManualExtraOtHours,
    int LateMinutes,
    int EarlyOutMinutes,
    bool IsManualEntry,
    int CorrectionCount,
    string? Remarks);

public sealed record JobCardTotalsDto(int DaysWorked, int RestDaysWorked, int Absent, int Leave, int IncompleteDays,
    decimal WorkedHours, decimal RegularHours, decimal OvertimeHours, decimal RecordedOvertimeHours, decimal ManualExtraOtHours, int Corrections);

public sealed record JobCardDto(ReportHeader Header, EmployeeRef Employee, IReadOnlyList<JobCardDayDto> Days, JobCardTotalsDto Totals,
    IReadOnlyList<ComplianceFinding> Findings);

public sealed record AttendanceSummaryRowDto(EmployeeRef Employee, int DaysWorked, int Absent, int Leave, int RestDays, int RestDaysWorked,
    int IncompleteDays, decimal WorkedHours, decimal OvertimeHours, decimal RecordedOvertimeHours, decimal ManualExtraOtHours,
    decimal MaxDailyHours, decimal MaxWeeklyHours, int Corrections, int Findings);

public sealed record OvertimeWeekRowDto(EmployeeRef Employee, DateOnly WeekStart, DateOnly WeekEnd, int DaysWorked, int IncompleteDays,
    decimal WorkedHours, decimal RegularHours, decimal OvertimeHours, decimal RecordedOvertimeHours, decimal ManualExtraOtHours);

public sealed record PayrollRowDto(EmployeeRef Employee, int Year, int Month, string RunStatus, decimal BasicSalary, decimal GrossSalary,
    decimal PresentDays, decimal AbsentDays, decimal LeaveDays, decimal OvertimeHours, decimal OvertimeRate, decimal OvertimeAmount,
    decimal TotalEarnings, decimal TotalDeduction, decimal NetPayable, decimal PaidAmount, DateOnly? FirstPaymentDate, DateOnly? FullyPaidOn,
    DateTime ProcessedAt, int CorrectionCount);

public sealed record LeaveRowDto(EmployeeRef Employee, string LeaveCode, string LeaveName, DateOnly From, DateOnly To, decimal Days, string Status);

public sealed record CorrectionRowDto(EmployeeRef? Employee, DateOnly Date, string Domain, string ChangeType, string Source, string ChangedFields,
    string? ChangedBy, DateTime ChangedAt, string? BeforeJson, string? AfterJson, string? Reason);

public sealed record TableReportDto<T>(ReportHeader Header, IReadOnlyList<T> Rows, IReadOnlyList<ComplianceFinding> Findings,
    IReadOnlyList<RuleCoverage> Coverage);

public sealed record CountBySeverity(string Severity, int Confirmed, int Indicative, int InsufficientData);
public sealed record CountByRule(string RuleSetCode, string Category, string RuleCode, string RuleName, string Severity, int Confirmed, int Indicative);
public sealed record CountByEmployee(EmployeeRef Employee, int Critical, int High, int Medium, int Low);

public sealed record PreAuditDashboardDto(
    ReportHeader Header,
    bool HasPublishedRules,
    IReadOnlyList<string> Warnings,
    int EmployeesInScope,
    int DaysEvaluated,
    int IncompleteDays,
    IReadOnlyList<CountBySeverity> BySeverity,
    IReadOnlyList<CountByRule> ByRule,
    IReadOnlyList<CountByEmployee> TopEmployees,
    IReadOnlyList<RuleCoverage> Coverage,
    IReadOnlyList<ComplianceFinding> Findings);

/// <summary>
/// Builds report rows from facts. Every value shown is the stored value or a sum of stored values: no row is
/// dropped, no hour is capped, no amount is changed. Both the system-recorded OT and the OT measured from
/// punches are shown side by side.
/// </summary>
public sealed class ReportComposer(ComplianceReportOptions options)
{
    public const string DataStatement =
        "Prepared from the ERP's original attendance, payroll, HR and leave records. Values are not capped, " +
        "adjusted or filtered for audit; corrections are listed with their history. Compliance warnings are " +
        "automated checks: Indicative and InsufficientData findings are not confirmed violations.";

    private int DailyRegularMinutes => (int)(options.DailyRegularHours * 60);
    private static decimal Hrs(int minutes) => Math.Round(minutes / 60m, 2);

    public JobCardDayDto Day(DayFact d)
    {
        int? worked = d.PunchedMinutes;
        int? regular = worked is { } w ? (d.IsRestDay ? 0 : Math.Min(w, DailyRegularMinutes)) : null;
        int? ot = worked is not null ? Evaluators.OvertimeMinutes(d, DailyRegularMinutes) : null;
        return new JobCardDayDto(d.Date, d.Date.DayOfWeek.ToString()[..3], d.Status, d.IsRestDay, d.InTime, d.OutTime, d.BreakMinutes,
            worked is { } a ? Hrs(a) : null, regular is { } b ? Hrs(b) : null, ot is { } c ? Hrs(c) : null,
            Hrs(d.RecordedOvertimeMinutes), Hrs(d.ManualExtraOtMinutes), d.LateMinutes, d.EarlyOutMinutes,
            d.IsManualIn || d.IsManualOut || d.IsManualAdjusted, d.CorrectionCount, d.Remarks);
    }

    public JobCardTotalsDto Totals(IReadOnlyCollection<DayFact> days)
    {
        var rows = days.Select(Day).ToList();
        return new JobCardTotalsDto(
            days.Count(d => d.Worked),
            days.Count(d => d.Worked && d.IsRestDay),
            days.Count(d => d.Status == "Absent"),
            days.Count(d => d.IsLeave),
            days.Count(d => d.IsIncompleteAttendance),
            rows.Sum(r => r.WorkedHours ?? 0),
            rows.Sum(r => r.RegularHours ?? 0),
            rows.Sum(r => r.OvertimeHours ?? 0),
            rows.Sum(r => r.RecordedOvertimeHours),
            rows.Sum(r => r.ManualExtraOtHours),
            days.Sum(d => d.CorrectionCount));
    }

    public IReadOnlyList<AttendanceSummaryRowDto> AttendanceSummary(FactBundle facts, IReadOnlyList<ComplianceFinding> findings)
    {
        var findingCount = findings.Where(f => f.EmployeeId is not null).GroupBy(f => f.EmployeeId!.Value).ToDictionary(g => g.Key, g => g.Count());
        return facts.Employees.OrderBy(e => e.EmployeeCode).Select(e =>
        {
            var days = facts.DaysByEmployee.TryGetValue(e.EmployeeId, out var ds) ? ds : [];
            var t = Totals(days);
            var maxDaily = days.Max(d => d.PunchedMinutes) ?? 0;
            var maxWeekly = days.GroupBy(d => Weeks.StartOf(d.Date, options.WeekStartsOn))
                .Select(g => g.Sum(d => d.PunchedMinutes ?? 0)).DefaultIfEmpty(0).Max();
            return new AttendanceSummaryRowDto(EmployeeRef.From(e), t.DaysWorked, t.Absent, t.Leave, days.Count(d => d.IsRestDay),
                t.RestDaysWorked, t.IncompleteDays, t.WorkedHours, t.OvertimeHours, t.RecordedOvertimeHours, t.ManualExtraOtHours,
                Hrs(maxDaily), Hrs(maxWeekly), t.Corrections, findingCount.GetValueOrDefault(e.EmployeeId));
        }).ToList();
    }

    public IReadOnlyList<OvertimeWeekRowDto> OvertimeWeeks(FactBundle facts) =>
        facts.Employees.OrderBy(e => e.EmployeeCode).SelectMany(e =>
        {
            var days = facts.DaysByEmployee.TryGetValue(e.EmployeeId, out var ds) ? ds : [];
            return days.GroupBy(d => Weeks.StartOf(d.Date, options.WeekStartsOn)).OrderBy(g => g.Key).Select(g =>
            {
                var t = Totals(g.ToList());
                return new OvertimeWeekRowDto(EmployeeRef.From(e), g.Key, g.Key.AddDays(6), t.DaysWorked, t.IncompleteDays,
                    t.WorkedHours, t.RegularHours, t.OvertimeHours, t.RecordedOvertimeHours, t.ManualExtraOtHours);
            });
        }).ToList();

    public static IReadOnlyList<PayrollRowDto> Payroll(FactBundle facts) =>
        facts.Payroll.Select(p => (p, e: facts.Employee(p.EmployeeId))).Where(x => x.e is not null)
            .OrderBy(x => x.p.Year).ThenBy(x => x.p.Month).ThenBy(x => x.e!.EmployeeCode)
            .Select(x => new PayrollRowDto(EmployeeRef.From(x.e!), x.p.Year, x.p.Month, x.p.RunStatus, x.p.BasicSalary, x.p.GrossSalary,
                x.p.PresentDays, x.p.AbsentDays, x.p.LeaveDays, x.p.OvertimeHours, x.p.OvertimeRate, x.p.OvertimeAmount,
                x.p.TotalEarnings, x.p.TotalDeduction, x.p.NetPayable, x.p.PaidAmount, x.p.FirstPaymentDate, x.p.FullyPaidOn,
                x.p.ProcessedAt, x.p.CorrectionCount))
            .ToList();

    public static IReadOnlyList<LeaveRowDto> Leave(FactBundle facts) =>
        facts.Leaves.Select(l => (l, e: facts.Employee(l.EmployeeId))).Where(x => x.e is not null)
            .OrderBy(x => x.l.From).ThenBy(x => x.e!.EmployeeCode)
            .Select(x => new LeaveRowDto(EmployeeRef.From(x.e!), x.l.LeaveCode, x.l.LeaveName, x.l.From, x.l.To, x.l.Days, x.l.Status))
            .ToList();

    public static IReadOnlyList<CorrectionRowDto> Corrections(FactBundle facts) =>
        facts.Corrections.OrderBy(c => c.Date).ThenBy(c => c.ChangedAt)
            .Select(c => new CorrectionRowDto(facts.Employee(c.EmployeeId) is { } e ? EmployeeRef.From(e) : null, c.Date, c.Domain,
                c.ChangeType, c.Source, c.ChangedFields, c.ChangedBy, c.ChangedAt, c.BeforeJson, c.AfterJson, c.Reason))
            .ToList();

    public static PreAuditDashboardDto Dashboard(ReportHeader header, FactBundle facts, EvaluationResult result, IReadOnlyList<string> warnings)
    {
        var f = result.Findings;
        var bySeverity = Domain.Severity.All.Select(s => new CountBySeverity(s,
            f.Count(x => x.Severity == s && x.Confidence == Confidence.Confirmed),
            f.Count(x => x.Severity == s && x.Confidence == Confidence.Indicative),
            f.Count(x => x.Severity == s && x.Confidence == Confidence.InsufficientData))).ToList();
        var byRule = f.GroupBy(x => (x.RuleSetCode, x.Category, x.RuleCode, x.RuleName, x.Severity))
            .Select(g => new CountByRule(g.Key.RuleSetCode, g.Key.Category, g.Key.RuleCode, g.Key.RuleName, g.Key.Severity,
                g.Count(x => x.Confidence == Confidence.Confirmed), g.Count(x => x.Confidence == Confidence.Indicative)))
            .OrderBy(r => Domain.Severity.Rank(r.Severity)).ThenByDescending(r => r.Confirmed + r.Indicative).ToList();
        var top = f.Where(x => x.EmployeeId is not null).GroupBy(x => x.EmployeeId!.Value)
            .Select(g => (e: facts.Employee(g.Key), g))
            .Where(x => x.e is not null)
            .Select(x => new CountByEmployee(EmployeeRef.From(x.e!),
                x.g.Count(y => y.Severity == Domain.Severity.Critical), x.g.Count(y => y.Severity == Domain.Severity.High),
                x.g.Count(y => y.Severity == Domain.Severity.Medium), x.g.Count(y => y.Severity == Domain.Severity.Low)))
            .OrderByDescending(x => x.Critical).ThenByDescending(x => x.High).ThenByDescending(x => x.Medium).ThenByDescending(x => x.Low)
            .Take(20).ToList();
        return new PreAuditDashboardDto(header, result.VersionsUsed.Count > 0, warnings, facts.Employees.Count,
            facts.Days.Count, facts.Days.Count(d => d.IsIncompleteAttendance), bySeverity, byRule, top, result.Coverage, f);
    }
}
