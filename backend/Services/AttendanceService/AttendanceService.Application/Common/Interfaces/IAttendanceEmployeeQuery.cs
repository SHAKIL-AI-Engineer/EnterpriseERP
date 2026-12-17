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
    string? LineName);

public sealed record AttendanceEmployeeFilter(
    Guid CompanyId,
    Guid? DepartmentId = null,
    Guid? SectionId = null,
    Guid? DesignationId = null,
    Guid? GroupId = null,
    string? LineName = null,
    string? SearchTerm = null,
    string? EmployeeID = null);

/// <summary>HR employment dates: joining date, last working day of an approved/completed separation, status.</summary>
public sealed record EmployeeEmployment(DateOnly JoinDate, DateOnly? SeparationDate, string Status)
{
    public bool IsActive => string.Equals(Status, "Active", StringComparison.OrdinalIgnoreCase);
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
