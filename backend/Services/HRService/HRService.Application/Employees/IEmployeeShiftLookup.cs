namespace HRService.Application.Employees;

/// <summary>Regular shifts live in ShiftService; the employee list asks for them through this.</summary>
public interface IEmployeeShiftLookup
{
    /// <summary>Who has <paramref name="shiftId"/> as regular shift; with a null shift, who has no regular shift.</summary>
    Task<EmployeeShiftMatch> MatchAsync(Guid? companyId, Guid? shiftId, CancellationToken cancellationToken = default);
}

/// <summary>Matches the listed employees or, with <paramref name="Exclude"/>, everyone but them.</summary>
public sealed record EmployeeShiftMatch(IReadOnlyList<Guid> EmployeeIds, bool Exclude);
