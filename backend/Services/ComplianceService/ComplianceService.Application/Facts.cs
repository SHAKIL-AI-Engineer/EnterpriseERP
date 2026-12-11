namespace ComplianceService.Application;

/// <summary>
/// Read port over the ERP's existing attendance, payroll, HR and leave data. Implemented in Platform.Host on
/// top of the existing DbContexts, so compliance reports and internal reports read the same rows. The
/// compliance module never stores or alters a copy.
/// </summary>
public interface IComplianceDataSource
{
    Task<string?> GetCompanyNameAsync(Guid companyId, CancellationToken ct);
    Task<IReadOnlyList<string>> GetWorkLocationsAsync(Guid companyId, CancellationToken ct);
    Task<IReadOnlyList<EmployeeFact>> GetEmployeesAsync(Guid companyId, IReadOnlyCollection<string> workLocations, CancellationToken ct);
    Task<IReadOnlyList<DayFact>> GetDaysAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, DateOnly from, DateOnly to, CancellationToken ct);
    Task<IReadOnlyList<PayrollFact>> GetPayrollAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, DateOnly from, DateOnly to, CancellationToken ct);
    Task<IReadOnlyList<LeaveFact>> GetLeavesAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, DateOnly from, DateOnly to, CancellationToken ct);
    Task<IReadOnlyList<CorrectionFact>> GetCorrectionsAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, DateOnly from, DateOnly to, CancellationToken ct);
    Task<CompanyCalendar> GetCalendarAsync(Guid companyId, DateOnly from, DateOnly to, CancellationToken ct);
}

public sealed record EmployeeFact(
    Guid EmployeeId,
    string EmployeeCode,
    int CardNo,
    string Name,
    string? Gender,
    DateOnly? DateOfBirth,
    DateOnly JoinDate,
    string? Department,
    string? Designation,
    string? WorkLocation,
    string Status,
    decimal? CurrentBasic,
    decimal? CurrentGross)
{
    public bool IsFemale => string.Equals(Gender?.Trim(), "Female", StringComparison.OrdinalIgnoreCase)
        || string.Equals(Gender?.Trim(), "F", StringComparison.OrdinalIgnoreCase);
}

/// <summary>One processed attendance day, exactly as stored in DailyAttendances.</summary>
public sealed record DayFact(
    Guid DailyAttendanceId,
    Guid EmployeeId,
    DateOnly Date,
    DateTime? InTime,
    DateTime? OutTime,
    int BreakMinutes,
    string Status,
    bool IsRestDay,
    bool IsLeave,
    int RecordedWorkingMinutes,
    int RecordedOvertimeMinutes,
    int ManualExtraOtMinutes,
    int LateMinutes,
    int EarlyOutMinutes,
    bool IsManualIn,
    bool IsManualOut,
    bool IsManualAdjusted,
    string? Remarks,
    int CorrectionCount)
{
    public bool HasBothPunches => InTime is not null && OutTime is not null && OutTime > InTime;
    public bool HasAnyPunch => InTime is not null || OutTime is not null;

    /// <summary>Time on the job from punches: out − in − break. Null when a punch is missing.</summary>
    public int? PunchedMinutes => HasBothPunches
        ? Math.Max(0, (int)(OutTime!.Value - InTime!.Value).TotalMinutes - Math.Max(0, BreakMinutes))
        : null;

    /// <summary>The record says the employee attended but the punches cannot prove the hours.</summary>
    public bool IsIncompleteAttendance => !HasBothPunches && (HasAnyPunch || IsPresentStatus(Status));

    public bool Worked => HasAnyPunch || IsPresentStatus(Status);

    public static bool IsPresentStatus(string status) => status is "Present" or "Late" or "HalfDay" or "EarlyOut"
        or "HolidayPresent" or "WeeklyOffPresent" or "MissingPunch" or "ManualPresent";
}

/// <summary>One processed payroll row (EmployeePayrolls), plus what SalaryPayments say was paid.</summary>
public sealed record PayrollFact(
    Guid EmployeeId,
    int Year,
    int Month,
    DateOnly PeriodStart,
    DateOnly PeriodEnd,
    string RunStatus,
    decimal BasicSalary,
    decimal GrossSalary,
    decimal PresentDays,
    decimal AbsentDays,
    decimal LeaveDays,
    decimal OvertimeHours,
    decimal OvertimeRate,
    decimal OvertimeAmount,
    decimal TotalEarnings,
    decimal TotalDeduction,
    decimal NetPayable,
    decimal PaidAmount,
    DateOnly? FirstPaymentDate,
    DateOnly? LastPaymentDate,
    DateTime ProcessedAt,
    int CorrectionCount)
{
    /// <summary>Date the full net amount was reached, when it was.</summary>
    public DateOnly? FullyPaidOn => PaidAmount + 0.01m >= NetPayable && NetPayable > 0 ? LastPaymentDate : null;
}

public sealed record LeaveFact(
    Guid EmployeeId,
    string LeaveCode,
    string LeaveName,
    DateOnly From,
    DateOnly To,
    decimal Days,
    string Status);

public sealed record CorrectionFact(
    Guid EmployeeId,
    DateOnly Date,
    string Domain,
    string ChangeType,
    string Source,
    string ChangedFields,
    string? ChangedBy,
    DateTime ChangedAt,
    string? BeforeJson,
    string? AfterJson,
    string? Reason);

/// <summary>Working-day calendar for wage-deadline maths. Known = the company has weekly-off rules configured.</summary>
public sealed record CompanyCalendar(
    IReadOnlySet<DayOfWeek> WeeklyOffDays,
    IReadOnlySet<DateOnly> Holidays,
    bool IsConfigured)
{
    public static CompanyCalendar Unknown { get; } = new(new HashSet<DayOfWeek>(), new HashSet<DateOnly>(), false);

    public bool IsWorkingDay(DateOnly day) => !WeeklyOffDays.Contains(day.DayOfWeek) && !Holidays.Contains(day);

    public DateOnly AddWorkingDays(DateOnly start, int days)
    {
        var d = start;
        var counted = 0;
        while (counted < days)
        {
            d = d.AddDays(1);
            if (IsWorkingDay(d)) counted++;
        }
        return d;
    }
}

/// <summary>All facts for one evaluation window.</summary>
public sealed class FactBundle
{
    public required Guid CompanyId { get; init; }
    public required DateOnly From { get; init; }
    public required DateOnly To { get; init; }
    public required DateOnly Today { get; init; }
    public required IReadOnlyList<EmployeeFact> Employees { get; init; }
    public IReadOnlyList<DayFact> Days { get; init; } = [];
    public IReadOnlyList<PayrollFact> Payroll { get; init; } = [];
    public IReadOnlyList<LeaveFact> Leaves { get; init; } = [];
    public IReadOnlyList<CorrectionFact> Corrections { get; init; } = [];
    public CompanyCalendar Calendar { get; init; } = CompanyCalendar.Unknown;

    private Dictionary<Guid, EmployeeFact>? _byId;
    private Dictionary<Guid, List<DayFact>>? _days;

    public EmployeeFact? Employee(Guid id) =>
        (_byId ??= Employees.GroupBy(e => e.EmployeeId).ToDictionary(g => g.Key, g => g.First())).GetValueOrDefault(id);

    public IReadOnlyDictionary<Guid, List<DayFact>> DaysByEmployee =>
        _days ??= Days.GroupBy(d => d.EmployeeId).ToDictionary(g => g.Key, g => g.OrderBy(d => d.Date).ToList());
}
