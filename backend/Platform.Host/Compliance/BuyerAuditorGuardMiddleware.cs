using ComplianceService.Api;
using ComplianceService.Domain;
using ComplianceService.Infrastructure.Services;

namespace EnterpriseERP.Platform.Host.Compliance;

/// <summary>
/// Read-only lock for Buyer Auditors, independent of role permissions. A user holding the Buyer Auditor role
/// may only call GET routes of the auditor area plus their own session endpoints. Everything else, including
/// proxied Go services, gets 403 and an AccessDenied audit event, even if an administrator mistakenly gave
/// the role more permissions.
/// </summary>
public sealed class BuyerAuditorGuardMiddleware(RequestDelegate next, ILogger<BuyerAuditorGuardMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context, IServiceProvider services)
    {
        if (context.User.Identity?.IsAuthenticated != true || !context.User.IsInRole(ComplianceRoleNames.BuyerAuditor) || IsAllowed(context.Request))
        {
            await next(context);
            return;
        }

        try
        {
            var audit = services.GetRequiredService<ComplianceAuditLog>();
            var access = services.GetRequiredService<ComplianceAccess>();
            await audit.WriteAsync(access.Actor, new AuditEntry(AuditAction.AccessDenied, "route", null, null, null, null, null, "Denied",
                new { method = context.Request.Method, path = context.Request.Path.Value, reason = "Buyer Auditor read-only lock" }), context.RequestAborted);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Could not record a denied Buyer Auditor request");
        }

        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        await context.Response.WriteAsJsonAsync(new
        {
            success = false,
            traceId = context.TraceIdentifier,
            data = (object?)null,
            errors = new[] { new { code = "AUDITOR_READ_ONLY", message = "Buyer Auditor accounts can only view the audit reports." } },
        });
    }

    internal static bool IsAllowed(HttpRequest request) => AuditorRouteAllowList.IsAllowed(request.Method, request.Path.Value);
}
