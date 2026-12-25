namespace HRService.Application.Employees;

/// <summary>
/// Moves employees to a new placement. Anything the request leaves null stays as it is, unlike
/// <see cref="IEmployeeService.TransferAsync"/>, which replaces the whole placement (used by the employee form and import).
/// </summary>
public interface IEmployeeTransferService
{
    /// <summary>What the move would do for each employee. Saves nothing.</summary>
    Task<IReadOnlyList<TransferPlanDto>> PreviewAsync(TransferEmployeesRequest request, CancellationToken cancellationToken = default);

    /// <summary>Saves the move for every employee, or for none when any of them can't be moved.</summary>
    Task<IReadOnlyList<TransferPlanDto>> TransferAsync(TransferEmployeesRequest request, CancellationToken cancellationToken = default);
}

/// <param name="SectionId">The department follows from the section. Null keeps department and section.</param>
/// <param name="DesignationId">Null keeps the title; when the section changes, the same title is looked up in the new section.</param>
/// <param name="WorkLocation">Line name. Null keeps it, empty clears it.</param>
/// <param name="SupervisorCode">The new supervisor's employee ID. Null keeps the supervisor.</param>
public sealed record TransferEmployeesRequest(
    Guid CompanyId,
    IReadOnlyList<string> EmployeeCodes,
    DateTime EffectiveDate,
    string? Reason = null,
    Guid? SectionId = null,
    Guid? DesignationId = null,
    Guid? GradeId = null,
    string? WorkLocation = null,
    string? SupervisorCode = null);

public sealed record PlacementDto(
    Guid? DepartmentId, string? DepartmentName,
    Guid? SectionId, string? SectionName,
    Guid? DesignationId, string? DesignationName,
    Guid? GradeId, string? GradeName,
    string? WorkLocation,
    Guid? SupervisorId, string? SupervisorName);

public sealed class TransferPlanDto
{
    public string EmployeeCode { get; init; } = string.Empty;
    public Guid? EmployeeEntityId { get; init; }
    public string FullName { get; init; } = string.Empty;
    public DateTime? CurrentSince { get; init; }
    public PlacementDto? From { get; init; }
    public PlacementDto? To { get; init; }
    /// <summary>Something the user should know that doesn't stop the move.</summary>
    public string? Note { get; init; }
    /// <summary>Why this employee can't be moved.</summary>
    public string? Error { get; init; }
}

/// <summary>Sections, designations and lines, which belong to CompanyService.</summary>
public interface IPlacementCatalog
{
    Task<PlacementSection?> GetSectionAsync(Guid sectionId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<PlacementDesignation>> GetDesignationsAsync(Guid sectionId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<string>> GetLineNamesAsync(Guid sectionId, CancellationToken cancellationToken = default);
}

public sealed record PlacementSection(Guid Id, string Name, Guid DepartmentId, string DepartmentName, Guid CompanyId);

public sealed record PlacementDesignation(Guid Id, string Name);
