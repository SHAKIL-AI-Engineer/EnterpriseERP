using ShiftService.Domain.Entities;

namespace ShiftService.Application.Common;

/// <summary>
/// An employee's regular shift on a date. The current assignment wins on the days it covers; before it starts, the
/// earlier assignment that covered the day still counts, so a change from a future date leaves the days before it alone.
/// </summary>
public static class RegularShiftRules
{
    /// <summary>Assignments that cover at least one day of the period. A replaced one always has an end date.</summary>
    public static IQueryable<EmployeeShiftAssignment> Covering(this IQueryable<EmployeeShiftAssignment> query, DateTime from, DateTime to)
    {
        var first = from.Date;
        var afterLast = to.Date.AddDays(1);
        return query.Where(a => a.EffectiveFrom < afterLast
            && ((a.EffectiveTo == null && a.IsCurrent) || a.EffectiveTo >= first));
    }

    public static EmployeeShiftAssignment? PickFor(this IEnumerable<EmployeeShiftAssignment> assignments, DateTime day) =>
        assignments
            .Where(a => a.EffectiveFrom.Date <= day.Date && (a.EffectiveTo is { } end ? end.Date >= day.Date : a.IsCurrent))
            .OrderByDescending(a => a.IsCurrent)
            .ThenByDescending(a => a.AssignedAt)
            .FirstOrDefault();
}
