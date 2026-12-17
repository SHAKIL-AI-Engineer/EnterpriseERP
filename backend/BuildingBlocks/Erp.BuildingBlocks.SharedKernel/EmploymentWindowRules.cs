namespace Erp.BuildingBlocks.SharedKernel;

/// <summary>
/// The part of a period an employee was employed: from the joining date (or period start) to the separation
/// date (or period end). One rule for salary processing and attendance reports, so a day the attendance sheet
/// shows as "before joining" or "after separation" is exactly a day payroll does not pay.
/// </summary>
public static class EmploymentWindowRules
{
    /// <summary>Statuses of people who never started work; never employed whatever their dates say.</summary>
    public static readonly IReadOnlySet<string> NeverEmployedStatuses =
        new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "DidNotJoin" };

    /// <param name="joinDate">HR joining date.</param>
    /// <param name="separationDate">Last working day of an approved or completed separation; null while employed.</param>
    /// <param name="isActive">HR status is Active.</param>
    /// <param name="status">HR status text, when known.</param>
    /// <returns>The first and last employed day inside the period, or null when not employed in it at all.</returns>
    public static (DateOnly Start, DateOnly End)? Resolve(
        DateOnly joinDate,
        DateOnly? separationDate,
        bool isActive,
        string? status,
        DateOnly periodStart,
        DateOnly periodEnd)
    {
        if (status is not null && NeverEmployedStatuses.Contains(status))
        {
            return null;
        }

        // A separation dated before the (re)joining date belongs to an earlier employment.
        var separation = separationDate is { } sep && sep >= joinDate ? sep : (DateOnly?)null;

        // A non-Active employee without a separation date has no known end date.
        if (separation is null && !isActive && status is not null)
        {
            return null;
        }

        if (joinDate > periodEnd || (separation is { } s && s < periodStart))
        {
            return null;
        }

        var start = joinDate > periodStart ? joinDate : periodStart;
        var end = separation is { } last && last < periodEnd ? last : periodEnd;
        return (start, end);
    }
}
