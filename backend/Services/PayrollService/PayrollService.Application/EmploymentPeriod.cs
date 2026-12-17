using Erp.BuildingBlocks.SharedKernel;

namespace PayrollService.Application;

/// <summary>The part of a salary period an employee was actually employed.</summary>
/// <param name="EffectiveStart">MAX(JoiningDate, SalaryStartDate).</param>
/// <param name="EffectiveEnd">MIN(SeparationDate ?? SalaryEndDate, SalaryEndDate).</param>
/// <param name="PayableCalendarDays">EffectiveEnd - EffectiveStart + 1.</param>
/// <param name="PeriodCalendarDays">Calendar days in the whole salary period.</param>
public sealed record EmploymentWindow(
    DateOnly EffectiveStart,
    DateOnly EffectiveEnd,
    int PayableCalendarDays,
    int PeriodCalendarDays)
{
    /// <summary>Employed for only part of the period (joined or separated inside it).</summary>
    public bool IsPartial => PayableCalendarDays < PeriodCalendarDays;
}

/// <summary>
/// Salary eligibility by employment period, not by current status.
/// Eligible when JoiningDate &lt;= SalaryEndDate AND (SeparationDate IS NULL OR SeparationDate &gt;= SalaryStartDate).
/// </summary>
public static class EmploymentPeriod
{
    /// <summary>Statuses of people who never started work; never paid whatever their dates say.</summary>
    public static IReadOnlySet<string> NeverEmployedStatuses => EmploymentWindowRules.NeverEmployedStatuses;

    public static bool IsEligible(EmployeeSnapshot employee, DateOnly periodStart, DateOnly periodEnd) =>
        Resolve(employee, periodStart, periodEnd) is not null;

    /// <summary>
    /// The employment window inside the period, or null when the employee is not payable for it:
    /// joined after the period, separated before it, never joined, or separated (non-Active) with no
    /// separation date to say when their employment ended.
    /// </summary>
    public static EmploymentWindow? Resolve(EmployeeSnapshot employee, DateOnly periodStart, DateOnly periodEnd)
    {
        if (periodEnd < periodStart)
        {
            throw new ArgumentException("Salary period ends before it starts.", nameof(periodEnd));
        }

        // Shared with attendance reports (Erp.BuildingBlocks.SharedKernel.EmploymentWindowRules).
        if (EmploymentWindowRules.Resolve(employee.JoinDate, employee.SeparationDate, employee.IsActive, employee.Status, periodStart, periodEnd)
            is not { } window)
        {
            return null;
        }

        var (start, end) = window;
        return new EmploymentWindow(
            start,
            end,
            end.DayNumber - start.DayNumber + 1,
            periodEnd.DayNumber - periodStart.DayNumber + 1);
    }
}

/// <summary>Employee lookups for reports tied to a salary period.</summary>
public static class PayrollPeriodEmployees
{
    /// <summary>
    /// Everyone employed at any time in the month (or the whole year when month is null), keyed by id, so payroll
    /// rows of people who resigned or were separated still show their name, code and bank details.
    /// </summary>
    public static async Task<Dictionary<Guid, EmployeeSnapshot>> LoadAsync(
        IEmployeeServiceClient client, Guid companyId, int year, int? month, CancellationToken cancellationToken)
    {
        var start = new DateOnly(year, month ?? 1, 1);
        var end = month is null ? new DateOnly(year, 12, 31) : start.AddMonths(1).AddDays(-1);
        var employees = await client.GetEmployeesEmployedBetweenAsync(companyId, start, end, cancellationToken);
        return employees.GroupBy(e => e.EmployeeId).ToDictionary(g => g.Key, g => g.First());
    }
}
