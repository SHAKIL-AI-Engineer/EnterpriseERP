using Erp.BuildingBlocks.ReportExport;
using HRService.Application.Employees;
using HRService.Application.Manpower;
using HRService.Application.Separation;
using HRService.Infrastructure.Options;
using HRService.Infrastructure.Persistence;
using HRService.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Caching.Memory;

namespace HRService.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddHrInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddDbContext<HrDbContext>(options =>
            options.UseSqlServer(
                configuration.GetConnectionString("HrDb"),
                sql =>
                {
                    sql.EnableRetryOnFailure();
                    sql.MigrationsAssembly(typeof(HrDbContext).Assembly.GetName().Name);
                })
            .ConfigureWarnings(w => w.Ignore(Microsoft.EntityFrameworkCore.Diagnostics.RelationalEventId.PendingModelChangesWarning)));

        services.AddOptions<EmployeeImportOptions>()
            .Bind(configuration.GetSection(EmployeeImportOptions.SectionName));

        services.AddOptions<EmployeeImageOptions>()
            .Bind(configuration.GetSection(EmployeeImageOptions.SectionName));

        services.AddMemoryCache();
        services.AddSingleton<EmployeeExcelImportSessionStore>();
        services.AddScoped<IEmployeeExcelImportService, EmployeeExcelImportService>();

        services.AddScoped<IEmployeeReadService, EmployeeReadService>();
        services.AddScoped<HRService.Application.Letters.ILetterProfileService, LetterProfileService>();
        services.AddScoped<IEmployeeService, EmployeeService>();
        services.AddScoped<IPlacementCatalog, PlacementCatalog>();
        services.AddScoped<IEmployeeTransferService, EmployeeTransferService>();
        services.AddScoped<IEmployeeImageStorage, EmployeeImageStorage>();
        services.AddScoped<IEmployeeImageService, EmployeeImageService>();
        services.AddScoped<EmployeeOrganogramResolver>();
        services.AddScoped<EmployeeImportRowProcessor>();
        services.AddScoped<IEmployeeImportService, EmployeeImportService>();
        services.AddScoped<IManpowerRequirementService, ManpowerRequirementService>();
        services.AddScoped<ISeparationService, SeparationService>();
        services.AddReportExportClient(configuration, "hr");

        // Platform.Host replaces this with an in-process notifier that can find the HR team.
        services.AddScoped<IHrNotificationClient, HrNotificationClient>();

        return services;
    }
}
