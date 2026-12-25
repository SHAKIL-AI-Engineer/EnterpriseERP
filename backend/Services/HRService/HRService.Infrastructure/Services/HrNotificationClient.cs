using HRService.Application.Employees;
using Microsoft.Extensions.Logging;

namespace HRService.Infrastructure.Services;

/// <summary>
/// Used when HR runs as a standalone service. It can't see user accounts or roles (they live in AuthService),
/// so it can't work out who the HR team is and sends nothing. Platform.Host replaces it with an in-process
/// notifier that does.
/// </summary>
public sealed class HrNotificationClient(ILogger<HrNotificationClient> logger) : IHrNotificationClient
{
    public Task EmployeeAddedAsync(Guid employeeId, CancellationToken cancellationToken = default) => Skip("employee added");

    public Task EmployeeTransferredAsync(Guid employeeId, CancellationToken cancellationToken = default) => Skip("employee transferred");

    public Task EmployeesTransferredAsync(Guid companyId, int count, DateTime effectiveDate, string? reason, CancellationToken cancellationToken = default) =>
        Skip("employees transferred");

    public Task EmployeesImportedAsync(Guid companyId, int created, int updated, int failed, CancellationToken cancellationToken = default) =>
        Skip("employees imported");

    private Task Skip(string what)
    {
        logger.LogDebug("HR notification '{What}' skipped: standalone HR service has no recipient directory.", what);
        return Task.CompletedTask;
    }
}
