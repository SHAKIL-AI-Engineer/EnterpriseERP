namespace ComplianceService.Api;

/// <summary>The only routes a Buyer Auditor may call. Used by the host's BuyerAuditorGuardMiddleware.</summary>
public static class AuditorRouteAllowList
{
    private static readonly string[] AnyMethod =
    [
        "/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/refresh-token", "/api/v1/auth/logout", "/api/v1/auth/revoke",
        "/api/v1/auth/verify-2fa", "/api/v1/auth/enable-2fa", "/api/v1/auth/disable-2fa",
    ];

    private static readonly string[] ReadOnly = ["/api/v1/auth/me", "/api/v1/auth/me/companies", "/api/v1/auth/access-matrix"];

    public const string AuditorPrefix = "/api/v1/compliance/auditor/";

    public static bool IsAllowed(string method, string? rawPath)
    {
        var path = (rawPath ?? "").TrimEnd('/');
        if (path.Contains("..", StringComparison.Ordinal) || path.Contains("//", StringComparison.Ordinal)) return false;
        if (!path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)) return true; // health, swagger UI, static files
        if (AnyMethod.Any(p => path.Equals(p, StringComparison.OrdinalIgnoreCase))) return true;
        var read = method.Equals("GET", StringComparison.OrdinalIgnoreCase) || method.Equals("HEAD", StringComparison.OrdinalIgnoreCase)
            || method.Equals("OPTIONS", StringComparison.OrdinalIgnoreCase);
        if (!read) return false;
        return ReadOnly.Any(p => path.Equals(p, StringComparison.OrdinalIgnoreCase))
            || path.StartsWith(AuditorPrefix, StringComparison.OrdinalIgnoreCase);
    }
}
