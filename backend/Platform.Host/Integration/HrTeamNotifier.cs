using System.Net.Http.Headers;
using System.Net.Http.Json;
using AuthService.Contracts.Common;
using AuthService.Infrastructure.Persistence;
using HRService.Application.Employees;
using HRService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EnterpriseERP.Platform.Host.Integration;

/// <summary>
/// Sends HR change notifications to the company's HR team through the Go NotificationService (which stores them
/// and pushes them live to open browsers). The HR team is every active user who is a SuperAdmin, or who holds the
/// HR, HR Officer or Admin role and has access to the employee's company. The request's own sign-in token is
/// forwarded, so the notification service sees who sent it. Failures are logged and never thrown: the HR change
/// has already been saved.
/// </summary>
public sealed class HrTeamNotifier(
    HrDbContext hr,
    AuthDbContext auth,
    IHttpClientFactory httpClientFactory,
    IHttpContextAccessor httpContextAccessor,
    ILogger<HrTeamNotifier> logger) : IHrNotificationClient
{
    public const string HttpClientName = "Hr.TeamNotifier";

    /// <summary>Roles that get HR notifications for the companies they can access.</summary>
    internal static readonly string[] HrTeamRoles = ["HR", "HR Officer", "Admin"];

    private const string GlobalRole = "SuperAdmin";

    public async Task EmployeeAddedAsync(Guid employeeId, CancellationToken cancellationToken = default)
    {
        try
        {
            var employee = await hr.Employees.AsNoTracking()
                .Where(e => e.Id == employeeId)
                .Select(e => new { e.CompanyId, e.FullName, e.EmployeeID, e.JoinDate })
                .FirstOrDefaultAsync(cancellationToken);
            if (employee is null)
            {
                return;
            }

            var job = await hr.EmployeeJobInfos.AsNoTracking()
                .Where(j => j.EmployeeId == employeeId && j.IsCurrent)
                .OrderByDescending(j => j.EffectiveFrom)
                .Select(j => new { j.DepartmentId, j.DesignationId })
                .FirstOrDefaultAsync(cancellationToken);
            var department = await DepartmentNameAsync(job?.DepartmentId, cancellationToken);
            var designation = job?.DesignationId is Guid designationId
                ? await hr.Designations.AsNoTracking().Where(d => d.Id == designationId).Select(d => d.Name).FirstOrDefaultAsync(cancellationToken)
                : null;

            var placement = (department, designation) switch
            {
                ({ Length: > 0 }, { Length: > 0 }) => $" to {department} as {designation}",
                ({ Length: > 0 }, _) => $" to {department}",
                (_, { Length: > 0 }) => $" as {designation}",
                _ => "",
            };
            await SendAsync(
                employee.CompanyId,
                "New employee added",
                $"{Who(employee.FullName, employee.EmployeeID)} was added{placement}, joining {employee.JoinDate:dd MMM yyyy}.",
                cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Could not notify the HR team that employee {EmployeeId} was added.", employeeId);
        }
    }

    public async Task EmployeeTransferredAsync(Guid employeeId, CancellationToken cancellationToken = default)
    {
        try
        {
            var employee = await hr.Employees.AsNoTracking()
                .Where(e => e.Id == employeeId)
                .Select(e => new { e.CompanyId, e.FullName, e.EmployeeID })
                .FirstOrDefaultAsync(cancellationToken);
            var transfer = await hr.EmployeeTransfers.AsNoTracking()
                .Where(t => t.EmployeeId == employeeId)
                .OrderByDescending(t => t.CreatedAt)
                .Select(t => new { t.FromDepartmentId, t.ToDepartmentId, t.EffectiveDate, t.Reason })
                .FirstOrDefaultAsync(cancellationToken);
            if (employee is null || transfer is null)
            {
                return;
            }

            var from = await DepartmentNameAsync(transfer.FromDepartmentId, cancellationToken);
            var to = await DepartmentNameAsync(transfer.ToDepartmentId, cancellationToken);
            var move = (from, to) switch
            {
                ({ Length: > 0 }, { Length: > 0 }) when from != to => $"moved from {from} to {to}",
                (_, { Length: > 0 }) => $"has a new placement in {to}",
                _ => "has a new placement",
            };
            var reason = string.IsNullOrWhiteSpace(transfer.Reason) ? "" : $" Reason: {transfer.Reason.Trim()}.";
            await SendAsync(
                employee.CompanyId,
                "Employee transferred",
                $"{Who(employee.FullName, employee.EmployeeID)} {move}, effective {transfer.EffectiveDate:dd MMM yyyy}.{reason}",
                cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Could not notify the HR team that employee {EmployeeId} was transferred.", employeeId);
        }
    }

    public async Task EmployeesTransferredAsync(Guid companyId, int count, DateTime effectiveDate, string? reason, CancellationToken cancellationToken = default)
    {
        try
        {
            var why = string.IsNullOrWhiteSpace(reason) ? "" : $" Reason: {reason.Trim()}.";
            await SendAsync(
                companyId,
                "Employees transferred",
                $"{count:N0} employees were moved to a new placement, effective {effectiveDate:dd MMM yyyy}.{why}",
                cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Could not notify the HR team that {Count} employees were transferred.", count);
        }
    }

    public async Task EmployeesImportedAsync(Guid companyId, int created, int updated, int failed, CancellationToken cancellationToken = default)
    {
        try
        {
            var parts = new List<string>(3);
            if (created > 0) parts.Add($"{created:N0} added");
            if (updated > 0) parts.Add($"{updated:N0} updated");
            if (failed > 0) parts.Add($"{failed:N0} failed");
            if (parts.Count == 0)
            {
                return;
            }

            await SendAsync(
                companyId,
                failed > 0 ? "Employee import finished with errors" : "Employee import finished",
                $"Employee import: {string.Join(", ", parts)}.",
                cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Could not notify the HR team about an employee import for company {CompanyId}.", companyId);
        }
    }

    private static string Who(string fullName, string employeeCode) =>
        string.IsNullOrWhiteSpace(employeeCode) ? fullName.Trim() : $"{fullName.Trim()} ({employeeCode.Trim()})";

    private async Task<string?> DepartmentNameAsync(Guid? departmentId, CancellationToken cancellationToken) =>
        departmentId is Guid id
            ? await hr.Departments.AsNoTracking().Where(d => d.Id == id).Select(d => d.Name).FirstOrDefaultAsync(cancellationToken)
            : null;

    /// <summary>Active users who should hear about HR changes in this company.</summary>
    internal async Task<List<Guid>> HrTeamAsync(Guid companyId, CancellationToken cancellationToken)
    {
        var roleNames = HrTeamRoles.Append(GlobalRole).Select(r => r.ToUpperInvariant()).ToArray();
        var holders = await (
                from ur in auth.UserRoles
                join r in auth.Roles on ur.RoleId equals r.Id
                join u in auth.Users on ur.UserId equals u.Id
                where roleNames.Contains(r.NormalizedName!)
                      && u.IsActive && !u.IsDeleted && u.Status == UserStatus.Active
                select new { u.Id, IsGlobal = r.NormalizedName == "SUPERADMIN" })
            .ToListAsync(cancellationToken);

        var global = holders.Where(h => h.IsGlobal).Select(h => h.Id).ToHashSet();
        var companyCandidates = holders.Where(h => !h.IsGlobal).Select(h => h.Id).Distinct().ToList();
        var withAccess = companyCandidates.Count == 0
            ? []
            : await auth.UserCompanyAccesses.AsNoTracking()
                .Where(a => companyCandidates.Contains(a.UserId) && a.CompanyGuid == companyId && a.IsActive && !a.IsDeleted)
                .Select(a => a.UserId)
                .Distinct()
                .ToListAsync(cancellationToken);

        global.UnionWith(withAccess);
        return global.ToList();
    }

    private async Task SendAsync(Guid companyId, string subject, string body, CancellationToken cancellationToken)
    {
        var authorization = httpContextAccessor.HttpContext?.Request.Headers.Authorization.ToString();
        if (string.IsNullOrWhiteSpace(authorization) || !AuthenticationHeaderValue.TryParse(authorization, out var header)
            || !string.Equals(header.Scheme, "Bearer", StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(header.Parameter))
        {
            logger.LogWarning("HR notification '{Subject}' not sent: the request has no sign-in token to send it with.", subject);
            return;
        }

        var recipients = await HrTeamAsync(companyId, cancellationToken);
        if (recipients.Count == 0)
        {
            logger.LogInformation("HR notification '{Subject}' not sent: company {CompanyId} has no active HR team users.", subject, companyId);
            return;
        }

        var client = httpClientFactory.CreateClient(HttpClientName);
        using var request = new HttpRequestMessage(HttpMethod.Post, "api/v1/notification/send")
        {
            Content = JsonContent.Create(new { recipientIds = recipients, type = "InApp", subject, body }),
        };
        request.Headers.Authorization = header;
        using var response = await client.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            var detail = await response.Content.ReadAsStringAsync(cancellationToken);
            logger.LogWarning(
                "HR notification '{Subject}' was refused by the notification service: {Status} {Detail}",
                subject, (int)response.StatusCode, detail.Length > 300 ? detail[..300] : detail);
        }
    }
}
