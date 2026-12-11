using ComplianceService.Infrastructure;
using Erp.BuildingBlocks.ReportExport;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace ComplianceService.Api;

/// <summary>Export client bound to the ImportExport "compliance" module (accepted with compliance.auditor.export).</summary>
public sealed class ComplianceExportClient(IHttpClientFactory factory) : IReportExportClient
{
    public const string ClientName = "ReportExport:compliance";

    public Task<ReportExportFile> ExportAsync(ReportExportRequestDto request, string? bearerToken, string? companyId = null,
        CancellationToken cancellationToken = default) =>
        new ReportExportClient(factory.CreateClient(ClientName), "compliance").ExportAsync(request, bearerToken, companyId, cancellationToken);
}

public static class ComplianceApiServiceCollectionExtensions
{
    /// <summary>Registers the compliance module. The host must also register IComplianceDataSource and IAuditorDirectory.</summary>
    public static IServiceCollection AddComplianceModule(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddComplianceInfrastructure(configuration);
        services.AddHttpContextAccessor();
        services.AddScoped<ComplianceAccess>();
        var baseUrl = configuration["ImportExport:BaseUrl"] ?? configuration["Services:ImportExportService"] ?? "http://127.0.0.1:8060";
        services.AddHttpClient(ComplianceExportClient.ClientName, c => c.BaseAddress = new Uri(baseUrl));
        services.AddTransient<ComplianceExportClient>();
        return services;
    }
}
