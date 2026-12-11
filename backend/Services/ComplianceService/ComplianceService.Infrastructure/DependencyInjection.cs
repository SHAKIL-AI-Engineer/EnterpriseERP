using ComplianceService.Application;
using ComplianceService.Infrastructure.Persistence;
using ComplianceService.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace ComplianceService.Infrastructure;

public static class DependencyInjection
{
    /// <summary>
    /// Registers the compliance module. The data source (IComplianceDataSource) is registered by the host,
    /// which owns the attendance, payroll, HR and leave DbContexts.
    /// </summary>
    public static IServiceCollection AddComplianceInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        var connection = configuration.GetConnectionString("ComplianceDb")
            ?? configuration.GetConnectionString("AdministratorDb")
            ?? configuration.GetConnectionString("AuthDb")
            ?? throw new InvalidOperationException("Connection string 'ComplianceDb' (or AdministratorDb/AuthDb) is required.");
        services.AddDbContext<ComplianceDbContext>(o => o.UseSqlServer(connection,
            sql => sql.MigrationsHistoryTable("__EFMigrationsHistory", ComplianceDbContext.Schema)));
        services.Configure<ComplianceReportOptions>(configuration.GetSection(ComplianceReportOptions.Section));
        services.AddSingleton(_ => ComplianceEngine.CreateDefault());
        services.AddScoped<ComplianceAuditLog>();
        services.AddScoped<RuleAdminService>();
        services.AddScoped<ActiveRuleProvider>();
        services.AddScoped<AuditorScopeService>();
        services.AddScoped<ComplianceReportService>();
        return services;
    }
}
