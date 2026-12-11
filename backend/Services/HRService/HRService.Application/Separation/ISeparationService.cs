using Erp.BuildingBlocks.Contracts.Pagination;

namespace HRService.Application.Separation;

public interface ISeparationService
{
    Task<SeparationDto?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);
    Task<PagedResult<SeparationDto>> ListAsync(SeparationQuery query, CancellationToken cancellationToken = default);
    Task<Guid> CreateAsync(CreateSeparationDto dto, CancellationToken cancellationToken = default);
    Task UpdateStatusAsync(Guid id, UpdateSeparationStatusDto dto, CancellationToken cancellationToken = default);
    Task DeleteAsync(Guid id, CancellationToken cancellationToken = default);
}

public sealed class SeparationQuery : PagedRequest
{
    public Guid? CompanyId { get; set; }
    public Guid? EmployeeId { get; set; }
    public string? Status { get; set; }
    public string? Type { get; set; }
    public DateTime? FromDate { get; set; }
    public DateTime? ToDate { get; set; }
}

/// <summary>
/// CompanyId is nullable on purpose: the host's HrAccessFilter rejects an explicit Guid.Empty,
/// so callers send either a real company or nothing (the employee's company is then used).
/// </summary>
public sealed record CreateSeparationDto(
    Guid EmployeeId,
    DateTime LastWorkingDate,
    string Type,
    string Reason,
    Guid? CompanyId = null);

public sealed record UpdateSeparationStatusDto(string Status, string? AdminRemark = null, bool? IsSettled = null);

public sealed record SeparationDto(
    Guid Id,
    Guid CompanyId,
    Guid EmployeeId,
    string EmployeeName,
    string EmployeeCode,
    int PunchNumber,
    string? DepartmentName,
    string? DesignationName,
    DateTime LastWorkingDate,
    string Type,
    string Reason,
    string Status,
    string? AdminRemark,
    bool IsSettled,
    DateTimeOffset CreatedAt,
    DateTimeOffset? UpdatedAt);
