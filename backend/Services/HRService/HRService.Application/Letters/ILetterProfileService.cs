namespace HRService.Application.Letters;

/// <summary>
/// Everything an HR letter (appointment, joining, fitness, promotion, increment, resignation, left)
/// needs about one employee. Bangla fields are returned exactly as stored (Bijoy-encoded).
/// </summary>
public sealed record LetterProfileDto(
    Guid EmployeeId,
    Guid CompanyId,
    string EmployeeCode,
    int CardNo,
    string Name,
    string? NameBn,
    string? FatherName,
    string? FatherNameBn,
    string? MotherName,
    string? MotherNameBn,
    string? Gender,
    string? Religion,
    DateTime? DateOfBirth,
    string? NationalId,
    string? Phone,
    DateTime JoinDate,
    string EmploymentType,
    string Status,
    string? Department,
    string? Section,
    string? Designation,
    string? Grade,
    string? PresentAddress,
    string? PermanentAddress,
    LetterSalaryDto? Salary);

public sealed record LetterSalaryDto(
    decimal Gross,
    decimal Basic,
    decimal HouseRent,
    decimal Medical,
    decimal Conveyance,
    decimal Food,
    decimal OtRate,
    DateTime EffectiveFrom);

public sealed class LetterProfilesRequest
{
    public Guid CompanyId { get; set; }
    public List<Guid> EmployeeIds { get; set; } = [];
}

public interface ILetterProfileService
{
    Task<IReadOnlyList<LetterProfileDto>> GetAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, CancellationToken cancellationToken = default);
}
