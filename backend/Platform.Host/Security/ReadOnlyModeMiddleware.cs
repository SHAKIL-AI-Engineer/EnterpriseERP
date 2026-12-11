using System.Security.Claims;
using System.Text.Json;
using AuthService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace EnterpriseERP.Platform.Host.Security;

/// <summary>
/// Central, data-safe enforcement for auditor-style accounts.
/// A role can carry an AccessMode (Full, ReadOnly, NoData). Users whose roles resolve to
/// ReadOnly may still call GET/HEAD endpoints so they see real data in the Management module,
/// but every mutating request is rejected before it reaches a controller. NoData also blocks
/// transactional reads. SuperAdmin always keeps full access.
/// </summary>
public sealed class ReadOnlyModeMiddleware(RequestDelegate next, ILogger<ReadOnlyModeMiddleware> logger)
{
    private static readonly string[] SafeMethods =
    [
        HttpMethods.Get,
        HttpMethods.Head,
        HttpMethods.Options,
        HttpMethods.Trace,
    ];

    public async Task InvokeAsync(HttpContext context, AuthDbContext db)
    {
        if (context.User?.Identity?.IsAuthenticated != true)
        {
            await next(context);
            return;
        }

        var path = context.Request.Path;
        // Sign-in, token refresh, logout and the user's own profile must always work.
        if (path.StartsWithSegments("/api/v1/auth"))
        {
            await next(context);
            return;
        }

        List<string> roles = context.User.FindAll(ClaimTypes.Role)
            .Select(c => c.Value)
            .Where(v => !string.IsNullOrWhiteSpace(v))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (roles.Count == 0)
        {
            await next(context);
            return;
        }

        string mode = "Full";
        if (!roles.Contains("SuperAdmin", StringComparer.OrdinalIgnoreCase))
        {
            List<string> modes = await db.Roles.AsNoTracking()
                .Where(r => !r.IsDeleted && r.Name != null && roles.Contains(r.Name))
                .Select(r => r.AccessMode)
                .ToListAsync(context.RequestAborted);
            if (modes.Any(m => string.Equals(m, "NoData", StringComparison.OrdinalIgnoreCase)))
            {
                mode = "NoData";
            }
            else if (modes.Any(m => string.Equals(m, "ReadOnly", StringComparison.OrdinalIgnoreCase)))
            {
                mode = "ReadOnly";
            }
        }

        if (string.Equals(mode, "Full", StringComparison.OrdinalIgnoreCase))
        {
            await next(context);
            return;
        }

        bool isSafe = SafeMethods.Contains(context.Request.Method, StringComparer.OrdinalIgnoreCase);

        // ReadOnly accounts can read real data. NoData can only read the permission catalogue.
        if (isSafe && (string.Equals(mode, "ReadOnly", StringComparison.OrdinalIgnoreCase)
            || path.StartsWithSegments("/api/v1/permissions")))
        {
            await next(context);
            return;
        }

        string code = string.Equals(mode, "NoData", StringComparison.OrdinalIgnoreCase)
            ? "NO_DATA_ACCESS"
            : "READ_ONLY_MODE";
        string message = string.Equals(mode, "NoData", StringComparison.OrdinalIgnoreCase)
            ? "This account does not have data access."
            : "Read-only access: this account cannot change ERP data.";

        logger.LogWarning(
            "Blocked {Method} {Path} for {User} in {Mode} access mode",
            context.Request.Method,
            path.Value,
            context.User.FindFirstValue("unique_name") ?? "unknown",
            mode);

        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        context.Response.ContentType = "application/json";
        await context.Response.WriteAsync(JsonSerializer.Serialize(new
        {
            success = false,
            message,
            code,
            traceId = context.TraceIdentifier,
        }));
    }
}
