using Erp.BuildingBlocks.Contracts.Pagination;

namespace CompanyService.Application.Companies;

public interface ICompanyReadService
{
    Task<PagedResult<CompanySummaryDto>> ListAsync(PagedRequest request, CancellationToken cancellationToken = default);

    Task<PagedResult<CompanySummaryDto>> ListForCompaniesAsync(
        PagedRequest request,
        IReadOnlyList<Guid> companyIds,
        CancellationToken cancellationToken = default);
}

public sealed class CompanySummaryDto
{
    public Guid Id { get; init; }
    public string CompanyNameEn { get; init; } = string.Empty;
    public string? Industry { get; init; }
    public string? LogoUrl { get; init; }
    public string Status { get; init; } = string.Empty;
    public string? CompanyNameBn { get; init; }
    public string? AddressEn { get; init; }
    public string? AddressBn { get; init; }
    public string? Email { get; init; }
    public string? Phone { get; init; }
    public string? Website { get; init; }
    public string? TradeLicenseNo { get; init; }
    public string? Bin { get; init; }
    public string? Tin { get; init; }
    public string? AuthorizeSignatureUrl { get; init; }
    public int? FoundedYear { get; init; }
    public DateTime CreatedAt { get; init; }
}
