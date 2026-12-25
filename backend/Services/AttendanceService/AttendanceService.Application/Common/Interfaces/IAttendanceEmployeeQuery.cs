using AttendanceService.Application.DTOs;

namespace AttendanceService.Application.Common.Interfaces;

public sealed record AttendanceEmployeeProfile(
    Guid Id,
    int PunchNumber,
    string EmployeeID,
    string FullName,
    Guid? DepartmentId,
    string? DepartmentName,
    Guid? SectionId,
    string? SectionName,
    Guid? DesignationId,
    string? DesignationName,
    string? LineName,
    DateTime? JoinDate = null,
    // The employee's own grade, else the one set on the designation.
    string? GradeName = null);

public sealed record AttendanceEmployeeFilter(
    Guid CompanyId,
    Guid? DepartmentId = null,
    Guid? SectionId = null,
    Guid? DesignationId = null,
    Guid? GroupId = null,
    string? LineName = null,
    string? SearchTerm = null,
    string? EmployeeID = null,
    string? EmployeeStatus = null,
    // Only these employees; null for no limit.
    IReadOnlyCollection<Guid>? EmployeeIds = null);

/// <summary>HR employment dates: joining date, last working day of an approved/completed separation, status.</summary>
public sealed record EmployeeEmployment(DateOnly JoinDate, DateOnly? SeparationDate, string Status)
{
    /// <summary>Separation statuses that end employment: the rule HR's employee list uses.</summary>
    public static readonly string[] FinalSeparationStatuses = ["Approved", "Completed"];

    /// <summary>Statuses of people still employed. Anyone else without a separation date has no known last day.</summary>
    public static readonly string[] EmployedStatuses = ["Active", "On Leave", "Probation"];

    public bool IsActive => string.Equals(Status, "Active", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Employed on the day: from the joining date to the last working day, both included. Without a separation the
    /// employee must still be employed; someone who never joined is never employed.
    /// </summary>
    public bool IsEmployedOn(DateOnly day) =>
        day >= JoinDate
        && !string.Equals(Status, "DidNotJoin", StringComparison.OrdinalIgnoreCase)
        && (SeparationDate is { } last ? day <= last : EmployedStatuses.Contains(Status, StringComparer.OrdinalIgnoreCase));
}

public interface IAttendanceEmployeeQuery
{
    /// <summary>Employment dates for the given employees of a company, keyed by employee.</summary>
    Task<IReadOnlyDictionary<Guid, EmployeeEmployment>> GetEmploymentAsync(
        Guid companyId,
        IReadOnlyCollection<Guid> employeeIds,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<Guid, AttendanceEmployeeProfile>> GetProfilesAsync(
        AttendanceEmployeeFilter filter,
        CancellationToken cancellationToken = default);

    Task<HashSet<Guid>> GetEmployeeIdsMatchingFilterAsync(
        AttendanceEmployeeFilter filter,
        CancellationToken cancellationToken = default);

    Task<PagedJobCardRosterDto> GetPagedRosterAsync(
        AttendanceEmployeeFilter filter,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default);
}
