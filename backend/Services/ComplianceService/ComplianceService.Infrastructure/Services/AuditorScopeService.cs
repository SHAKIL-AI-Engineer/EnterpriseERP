using System.Text.Json;
using ComplianceService.Domain;
using ComplianceService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ComplianceService.Infrastructure.Services;

public sealed class GrantScopeRequest
{
    public Guid UserId { get; set; }
    public string UserName { get; set; } = string.Empty;
    public Guid CompanyId { get; set; }
    public List<string> WorkLocations { get; set; } = [];
    public List<string> RuleSetCodes { get; set; } = [];
    public DateOnly ValidFrom { get; set; }
    public DateOnly ValidTo { get; set; }
    public DateOnly? DataFrom { get; set; }
    public string Reason { get; set; } = string.Empty;
}

public sealed record AuditorScopeDto(Guid Id, Guid UserId, string UserName, Guid CompanyId, IReadOnlyList<string> WorkLocations,
    IReadOnlyList<string> RuleSetCodes, DateOnly ValidFrom, DateOnly ValidTo, DateOnly? DataFrom, string? Reason, string GrantedBy,
    DateTime GrantedAt, string? RevokedBy, DateTime? RevokedAt, string? RevokeReason, bool IsActive);

/// <summary>
/// The access an auditor has right now for one company: the union of their active scopes. An empty list of
/// work locations or standards means "all".
/// </summary>
public sealed record AuditorAccess(Guid CompanyId, IReadOnlyList<string> WorkLocations, IReadOnlyList<string> RuleSetCodes,
    DateOnly? DataFrom, DateOnly ValidTo, IReadOnlyList<Guid> ScopeIds)
{
    public bool AllLocations => WorkLocations.Count == 0;

    /// <summary>Returns the work locations to query, or throws when the request asks for one outside the scope.</summary>
    public IReadOnlyList<string> Locations(string? requested)
    {
        if (string.IsNullOrWhiteSpace(requested)) return WorkLocations;
        if (!AllLocations && !WorkLocations.Contains(requested.Trim(), StringComparer.OrdinalIgnoreCase))
            throw new ScopeDeniedException($"Your auditor scope does not include the work location '{requested}'.");
        return [requested.Trim()];
    }

    public IReadOnlyList<string> Standards(string? requested)
    {
        if (string.IsNullOrWhiteSpace(requested)) return RuleSetCodes;
        if (RuleSetCodes.Count > 0 && !RuleSetCodes.Contains(requested, StringComparer.OrdinalIgnoreCase))
            throw new ScopeDeniedException($"Your auditor scope does not include the standard '{requested}'.");
        return [requested];
    }

    public void EnsurePeriod(DateOnly from)
    {
        if (DataFrom is { } min && from < min)
            throw new ScopeDeniedException($"Your auditor scope covers data from {min:yyyy-MM-dd} onwards.");
    }
}

public sealed class ScopeDeniedException(string message) : UnauthorizedAccessException(message);

public sealed class AuditorScopeService(ComplianceDbContext db, ComplianceAuditLog audit)
{
    public const int MaxScopeDays = 366;

    public async Task<AuditorScopeDto> GrantAsync(GrantScopeRequest req, AuditActor actor, CancellationToken ct)
    {
        if (req.UserId == Guid.Empty || req.CompanyId == Guid.Empty)
            throw new ComplianceRuleException("VALIDATION", "User and company are required.");
        if (req.ValidTo < req.ValidFrom)
            throw new ComplianceRuleException("VALIDATION", "The scope ends before it starts.");
        if (req.ValidTo.DayNumber - req.ValidFrom.DayNumber + 1 > MaxScopeDays)
            throw new ComplianceRuleException("VALIDATION", $"An auditor scope can last at most {MaxScopeDays} days. Grant a new scope for a later audit.");
        if (string.IsNullOrWhiteSpace(req.Reason) || req.Reason.Trim().Length < 5)
            throw new ComplianceRuleException("VALIDATION", "Give a reason (audit name, buyer, reference).");
        var locations = Clean(req.WorkLocations);
        var codes = Clean(req.RuleSetCodes).Select(c => c.ToUpperInvariant()).ToList();
        if (codes.Count > 0)
        {
            var known = await db.RuleSets.Select(s => s.Code).ToListAsync(ct);
            var unknown = codes.Except(known).ToList();
            if (unknown.Count > 0) throw new ComplianceRuleException("NOT_FOUND", $"Unknown standards: {string.Join(", ", unknown)}.");
        }

        var scope = new AuditorScope
        {
            Id = Guid.NewGuid(), UserId = req.UserId, UserName = req.UserName.Trim(), CompanyId = req.CompanyId,
            WorkLocationsJson = JsonSerializer.Serialize(locations), RuleSetCodesJson = JsonSerializer.Serialize(codes),
            ValidFrom = req.ValidFrom, ValidTo = req.ValidTo, DataFrom = req.DataFrom, Reason = req.Reason.Trim(),
            GrantedBy = actor.Display, GrantedAt = DateTime.UtcNow,
        };
        db.AuditorScopes.Add(scope);
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.ScopeGranted, "AuditorScope", scope.Id.ToString(), scope.CompanyId,
            string.Join(", ", locations), scope.ValidFrom, scope.ValidTo,
            Details: new { scope.UserId, scope.UserName, locations, codes, scope.DataFrom, scope.Reason }), ct);
        return ToDto(scope, Today());
    }

    public async Task<AuditorScopeDto> RevokeAsync(Guid id, string? reason, AuditActor actor, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(reason)) throw new ComplianceRuleException("VALIDATION", "Give a reason for revoking the scope.");
        var scope = await db.AuditorScopes.FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw new ComplianceRuleException("NOT_FOUND", "Scope not found.");
        if (scope.RevokedAt is not null) throw new ComplianceRuleException("ALREADY_REVOKED", "This scope is already revoked.");
        scope.RevokedAt = DateTime.UtcNow;
        scope.RevokedBy = actor.Display;
        scope.RevokeReason = reason.Trim();
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.ScopeRevoked, "AuditorScope", scope.Id.ToString(), scope.CompanyId,
            Details: new { scope.UserId, scope.UserName, reason = scope.RevokeReason }), ct);
        return ToDto(scope, Today());
    }

    public async Task<IReadOnlyList<AuditorScopeDto>> ListAsync(Guid? companyId, Guid? userId, CancellationToken ct)
    {
        var q = db.AuditorScopes.AsNoTracking();
        if (companyId is { } c) q = q.Where(s => s.CompanyId == c);
        if (userId is { } u) q = q.Where(s => s.UserId == u);
        var today = Today();
        return (await q.OrderByDescending(s => s.GrantedAt).Take(500).ToListAsync(ct)).Select(s => ToDto(s, today)).ToList();
    }

    /// <summary>The auditor's combined active access for a company today, or null when there is none.</summary>
    public async Task<AuditorAccess?> GetAccessAsync(Guid userId, Guid companyId, CancellationToken ct)
    {
        var today = Today();
        var scopes = (await db.AuditorScopes.AsNoTracking()
                .Where(s => s.UserId == userId && s.CompanyId == companyId && s.RevokedAt == null && s.ValidFrom <= today && s.ValidTo >= today)
                .ToListAsync(ct))
            .ToList();
        if (scopes.Count == 0) return null;
        var locs = scopes.Select(s => Read(s.WorkLocationsJson)).ToList();
        var codes = scopes.Select(s => Read(s.RuleSetCodesJson)).ToList();
        return new AuditorAccess(companyId,
            locs.Any(l => l.Count == 0) ? [] : locs.SelectMany(l => l).Distinct(StringComparer.OrdinalIgnoreCase).Order().ToList(),
            codes.Any(c => c.Count == 0) ? [] : codes.SelectMany(c => c).Distinct().Order().ToList(),
            scopes.Any(s => s.DataFrom is null) ? null : scopes.Min(s => s.DataFrom),
            scopes.Max(s => s.ValidTo),
            scopes.Select(s => s.Id).ToList());
    }

    /// <summary>Asia/Dhaka calendar day, so scopes start and end on the factory's day.</summary>
    public static DateOnly Today()
    {
        try { return DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById("Asia/Dhaka"))); }
        catch (TimeZoneNotFoundException) { return DateOnly.FromDateTime(DateTime.UtcNow.AddHours(6)); }
    }

    private static List<string> Clean(IEnumerable<string>? values) =>
        (values ?? []).Select(v => v?.Trim() ?? "").Where(v => v.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).ToList();

    private static List<string> Read(string json)
    {
        try { return JsonSerializer.Deserialize<List<string>>(json) ?? []; }
        catch (JsonException) { return []; }
    }

    private static AuditorScopeDto ToDto(AuditorScope s, DateOnly today) => new(s.Id, s.UserId, s.UserName, s.CompanyId,
        Read(s.WorkLocationsJson), Read(s.RuleSetCodesJson), s.ValidFrom, s.ValidTo, s.DataFrom, s.Reason, s.GrantedBy, s.GrantedAt,
        s.RevokedBy, s.RevokedAt, s.RevokeReason, s.IsActiveOn(today));
}
