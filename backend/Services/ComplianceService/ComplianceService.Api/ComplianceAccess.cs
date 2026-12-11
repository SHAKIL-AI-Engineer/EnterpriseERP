using System.Security.Claims;
using ComplianceService.Infrastructure.Services;
using Erp.BuildingBlocks.CommonSecurity;
using Microsoft.AspNetCore.Http;

namespace ComplianceService.Api;

public static class ComplianceRoleNames
{
    public const string BuyerAuditor = "Buyer Auditor";
}

/// <summary>Users that can be granted an auditor scope (users holding the Buyer Auditor role). Implemented by the host.</summary>
public interface IAuditorDirectory
{
    Task<IReadOnlyList<AuditorCandidateDto>> ListAuditorsAsync(CancellationToken ct);
    Task<bool> IsAuditorAsync(Guid userId, CancellationToken ct);
}

public sealed record AuditorCandidateDto(Guid UserId, string UserName, string? FullName, string? Email, bool IsActive);

/// <summary>Resolves who is calling and what auditor scope applies to the request.</summary>
public sealed class ComplianceAccess(IHttpContextAccessor http, ITenantContext tenant, AuditorScopeService scopes, ComplianceAuditLog audit)
{
    private HttpContext Context => http.HttpContext ?? throw new InvalidOperationException("No HTTP context.");
    private ClaimsPrincipal User => Context.User;

    public bool IsBuyerAuditor => User.IsInRole(ComplianceRoleNames.BuyerAuditor);
    public Guid? UserId => tenant.UserId;

    public AuditActor Actor => new(
        tenant.UserId?.ToString(),
        User.FindFirstValue("name") ?? User.FindFirstValue(ClaimTypes.Name) ?? User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue("email"),
        User.FindAll(ClaimTypes.Role).Select(c => c.Value).Concat(User.FindAll("role").Select(c => c.Value)).Distinct().ToList(),
        Context.Connection.RemoteIpAddress?.ToString(),
        Context.Request.Headers.UserAgent.ToString(),
        Context.TraceIdentifier);

    /// <summary>The active company from X-Company-Id, which the tenant layer has already checked against the user's company access.</summary>
    public Guid ActiveCompany => tenant.ActiveCompanyId is { } c && c != Guid.Empty
        ? c
        : throw new UnauthorizedAccessException("Select a company (X-Company-Id) first.");

    /// <summary>
    /// Report scope for an auditor-facing report. Buyer Auditors get exactly their active scope for the active
    /// company; internal compliance users previewing the auditor view get the whole company. Denials are logged.
    /// </summary>
    public async Task<ReportScope> AuditorScopeAsync(string report, string? workLocation, string? standard, DateOnly from, DateOnly to,
        CancellationToken ct)
    {
        var company = ActiveCompany;
        if (!IsBuyerAuditor)
            return new ReportScope(company, Clean(workLocation), Clean(standard), Actor.Display);

        try
        {
            var access = await scopes.GetAccessAsync(UserId ?? Guid.Empty, company, ct)
                ?? throw new ScopeDeniedException("You have no active auditor scope for this company. Ask the factory's compliance administrator to grant one.");
            access.EnsurePeriod(from);
            return new ReportScope(company, access.Locations(workLocation), access.Standards(standard), Actor.Display);
        }
        catch (ScopeDeniedException ex)
        {
            await DeniedAsync(report, company, workLocation, from, to, ex.Message, ct);
            throw;
        }
    }

    public Task DeniedAsync(string resource, Guid? company, string? workLocation, DateOnly? from, DateOnly? to, string reason, CancellationToken ct) =>
        audit.WriteAsync(Actor, new AuditEntry(Domain.AuditAction.AccessDenied, resource, null, company, workLocation, from, to, "Denied",
            new { reason, path = Context.Request.Path.Value }), ct);

    public Task ViewedAsync(string action, string resource, ReportScope scope, DateOnly from, DateOnly to, object? details, CancellationToken ct) =>
        audit.WriteAsync(Actor, new AuditEntry(action, resource, null, scope.CompanyId,
            scope.WorkLocations.Count == 0 ? "All" : string.Join(", ", scope.WorkLocations), from, to, "Success", details), ct);

    private static IReadOnlyList<string> Clean(string? v) => string.IsNullOrWhiteSpace(v) ? [] : [v.Trim()];
}
