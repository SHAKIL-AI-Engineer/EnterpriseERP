using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ComplianceService.Application;
using ComplianceService.Domain;
using ComplianceService.Infrastructure.Persistence;
using Erp.BuildingBlocks.SharedKernel;
using Microsoft.EntityFrameworkCore;

namespace ComplianceService.Infrastructure.Services;

public sealed record RuleVersionSummaryDto(Guid Id, int VersionNo, string Status, DateOnly EffectiveFrom, DateOnly? EffectiveTo,
    int RuleCount, int UnverifiedCount, string CreatedBy, DateTime CreatedAt, string? PublishedBy, DateTime? PublishedAt, string? ContentHash, string? Notes);

public sealed record RuleSetDto(Guid Id, string Code, string Name, string Category, string? Description, string? ScopeNote, string? SourceUrl,
    IReadOnlyList<RuleVersionSummaryDto> Versions);

public sealed record RuleDto(Guid Id, string Code, string Name, string Kind, string ParametersJson, string Severity, string? Citation,
    string? SourceUrl, DateOnly? EffectiveFrom, DateOnly? EffectiveTo, bool IsEnabled, string VerificationStatus, string? VerifiedBy,
    DateTime? VerifiedAt, string? VerificationNote);

public sealed record RuleVersionDto(RuleSetDto Set, RuleVersionSummaryDto Version, IReadOnlyList<RuleDto> Rules);

public sealed record RuleKindDto(string Kind, string Description, IReadOnlyList<string> Parameters);

public sealed class RuleInput
{
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string ParametersJson { get; set; } = "{}";
    public string Severity { get; set; } = Domain.Severity.Medium;
    public string? Citation { get; set; }
    public string? SourceUrl { get; set; }
    public DateOnly? EffectiveFrom { get; set; }
    public DateOnly? EffectiveTo { get; set; }
    public bool IsEnabled { get; set; } = true;
    public string? VerificationNote { get; set; }
}

public sealed class UpdateDraftRequest
{
    public DateOnly EffectiveFrom { get; set; }
    public string? Notes { get; set; }
}

public sealed record CompanyStandardDto(string Code, string Name, string Category, bool IsEnabled, bool HasPublishedVersion);

public sealed class ComplianceRuleException(string code, string message) : BusinessRuleException(code, message);

/// <summary>Rule sets, versions and company standards. Every change is written to the audit log.</summary>
public sealed class RuleAdminService(ComplianceDbContext db, ComplianceEngine engine, ComplianceAuditLog audit)
{
    public IReadOnlyList<RuleKindDto> Kinds() =>
        engine.Kinds.OrderBy(k => k.Kind).Select(k => new RuleKindDto(k.Kind, k.Description, k.ParameterNames)).ToList();

    public async Task<IReadOnlyList<RuleSetDto>> ListAsync(CancellationToken ct)
    {
        var sets = await db.RuleSets.AsNoTracking().Include(s => s.Versions).ThenInclude(v => v.Rules)
            .AsSplitQuery().OrderBy(s => s.Category).ThenBy(s => s.Code).ToListAsync(ct);
        return sets.Select(ToDto).ToList();
    }

    public async Task<RuleVersionDto> GetVersionAsync(Guid versionId, CancellationToken ct)
    {
        var v = await db.RuleSetVersions.AsNoTracking().Include(x => x.Rules)
            .FirstOrDefaultAsync(x => x.Id == versionId, ct) ?? throw NotFound();
        var set = await db.RuleSets.AsNoTracking().Include(x => x.Versions).ThenInclude(x => x.Rules)
            .AsSplitQuery().FirstAsync(x => x.Id == v.RuleSetId, ct);
        return new RuleVersionDto(ToDto(set), Summary(v), v.Rules.OrderBy(r => r.Code).Select(ToDto).ToList());
    }

    /// <summary>Copies the newest version into a new Draft. Only one Draft per standard at a time.</summary>
    public async Task<RuleVersionDto> CreateDraftAsync(string setCode, AuditActor actor, CancellationToken ct)
    {
        var set = await db.RuleSets.Include(s => s.Versions).ThenInclude(v => v.Rules)
            .AsSplitQuery().FirstOrDefaultAsync(s => s.Code == setCode, ct)
            ?? throw new ComplianceRuleException("NOT_FOUND", $"Rule set {setCode} not found.");
        if (set.Versions.FirstOrDefault(v => v.Status == RuleSetVersionStatus.Draft) is { } open)
            throw new ComplianceRuleException("DRAFT_EXISTS", $"Version {open.VersionNo} of {setCode} is already a draft. Edit or publish it first.");
        var latest = set.Versions.OrderByDescending(v => v.VersionNo).FirstOrDefault();
        var draft = new RuleSetVersion
        {
            Id = Guid.NewGuid(), RuleSetId = set.Id, VersionNo = (latest?.VersionNo ?? 0) + 1, Status = RuleSetVersionStatus.Draft,
            EffectiveFrom = latest?.EffectiveTo?.AddDays(1) ?? DateOnly.FromDateTime(DateTime.Today),
            CreatedBy = actor.Display, CreatedAt = DateTime.UtcNow, Notes = latest is null ? null : $"Copied from version {latest.VersionNo}.",
        };
        foreach (var r in latest?.Rules ?? [])
            draft.Rules.Add(new RuleDefinition
            {
                Id = Guid.NewGuid(), RuleSetVersionId = draft.Id, Code = r.Code, Name = r.Name, Kind = r.Kind, ParametersJson = r.ParametersJson,
                Severity = r.Severity, Citation = r.Citation, SourceUrl = r.SourceUrl, EffectiveFrom = r.EffectiveFrom, EffectiveTo = r.EffectiveTo,
                IsEnabled = r.IsEnabled, VerificationStatus = r.VerificationStatus, VerifiedBy = r.VerifiedBy, VerifiedAt = r.VerifiedAt,
                VerificationNote = r.VerificationNote,
            });
        db.RuleSetVersions.Add(draft);
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.RuleVersionCreated, "RuleSetVersion", draft.Id.ToString(),
            Details: new { setCode, draft.VersionNo, copiedFrom = latest?.VersionNo }), ct);
        return await GetVersionAsync(draft.Id, ct);
    }

    public async Task<RuleVersionDto> UpdateDraftAsync(Guid versionId, UpdateDraftRequest req, AuditActor actor, CancellationToken ct)
    {
        var v = await DraftAsync(versionId, ct);
        var before = new { v.EffectiveFrom, v.Notes };
        v.EffectiveFrom = req.EffectiveFrom;
        v.Notes = req.Notes?.Trim();
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.RuleChanged, "RuleSetVersion", v.Id.ToString(),
            Details: new { before, after = new { v.EffectiveFrom, v.Notes } }), ct);
        return await GetVersionAsync(versionId, ct);
    }

    /// <summary>Adds (ruleId null) or edits a rule of a Draft. Any content change resets verification.</summary>
    public async Task<RuleDto> UpsertRuleAsync(Guid versionId, Guid? ruleId, RuleInput input, AuditActor actor, CancellationToken ct)
    {
        var v = await DraftAsync(versionId, ct);
        var candidate = new RuleDefinition
        {
            Code = input.Code.Trim().ToUpperInvariant(), Name = input.Name.Trim(), Kind = input.Kind.Trim(),
            ParametersJson = NormalizeJson(input.ParametersJson), Severity = input.Severity, Citation = input.Citation?.Trim(),
            SourceUrl = input.SourceUrl?.Trim(), EffectiveFrom = input.EffectiveFrom, EffectiveTo = input.EffectiveTo, IsEnabled = input.IsEnabled,
        };
        if (candidate.Code.Length is 0 or > 60) throw new ComplianceRuleException("VALIDATION", "Rule code is required (max 60 characters).");
        if (candidate.Name.Length is 0 or > 200) throw new ComplianceRuleException("VALIDATION", "Rule name is required (max 200 characters).");
        if (candidate.EffectiveFrom is { } f && candidate.EffectiveTo is { } t && t < f)
            throw new ComplianceRuleException("VALIDATION", "Rule end date is before its start date.");
        engine.Validate(candidate);

        RuleDefinition rule;
        object? before = null;
        if (ruleId is { } id)
        {
            rule = v.Rules.FirstOrDefault(r => r.Id == id) ?? throw NotFound();
            before = ToDto(rule);
        }
        else
        {
            rule = new RuleDefinition { Id = Guid.NewGuid(), RuleSetVersionId = v.Id };
            db.RuleDefinitions.Add(rule);
        }
        if (v.Rules.Any(r => r.Id != rule.Id && r.Code == candidate.Code))
            throw new ComplianceRuleException("DUPLICATE_CODE", $"Rule code {candidate.Code} already exists in this version.");

        var contentChanged = ruleId is null || rule.Code != candidate.Code || rule.Kind != candidate.Kind || rule.ParametersJson != candidate.ParametersJson
            || rule.Severity != candidate.Severity || rule.Citation != candidate.Citation || rule.EffectiveFrom != candidate.EffectiveFrom
            || rule.EffectiveTo != candidate.EffectiveTo || rule.IsEnabled != candidate.IsEnabled || rule.Name != candidate.Name;
        (rule.Code, rule.Name, rule.Kind, rule.ParametersJson, rule.Severity, rule.Citation, rule.SourceUrl, rule.EffectiveFrom, rule.EffectiveTo, rule.IsEnabled) =
            (candidate.Code, candidate.Name, candidate.Kind, candidate.ParametersJson, candidate.Severity, candidate.Citation, candidate.SourceUrl,
             candidate.EffectiveFrom, candidate.EffectiveTo, candidate.IsEnabled);
        if (input.VerificationNote is not null) rule.VerificationNote = input.VerificationNote.Trim();
        if (contentChanged)
        {
            rule.VerificationStatus = VerificationStatus.Unverified;
            rule.VerifiedBy = null;
            rule.VerifiedAt = null;
        }
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.RuleChanged, "RuleDefinition", rule.Id.ToString(),
            Details: new { versionId, before, after = ToDto(rule) }), ct);
        return ToDto(rule);
    }

    public async Task DeleteRuleAsync(Guid versionId, Guid ruleId, AuditActor actor, CancellationToken ct)
    {
        var v = await DraftAsync(versionId, ct);
        var rule = v.Rules.FirstOrDefault(r => r.Id == ruleId) ?? throw NotFound();
        var before = ToDto(rule);
        db.RuleDefinitions.Remove(rule);
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.RuleChanged, "RuleDefinition", ruleId.ToString(),
            Details: new { versionId, deleted = before }), ct);
    }

    /// <summary>Records that a person checked the rule against its source. A note (what was checked) is required.</summary>
    public async Task<RuleDto> VerifyRuleAsync(Guid versionId, Guid ruleId, string? note, AuditActor actor, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(note) || note.Trim().Length < 10)
            throw new ComplianceRuleException("VALIDATION", "Describe what you checked (source, gazette or clause, date) in at least 10 characters.");
        var v = await DraftAsync(versionId, ct);
        var rule = v.Rules.FirstOrDefault(r => r.Id == ruleId) ?? throw NotFound();
        rule.VerificationStatus = VerificationStatus.Verified;
        rule.VerifiedBy = actor.Display;
        rule.VerifiedAt = DateTime.UtcNow;
        rule.VerificationNote = note.Trim();
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.RuleVerified, "RuleDefinition", rule.Id.ToString(),
            Details: new { versionId, rule.Code, note = rule.VerificationNote }), ct);
        return ToDto(rule);
    }

    /// <summary>
    /// Publishes a Draft. Every enabled rule must be verified. The previous published version is retired the
    /// day before the new one takes effect, so historical periods keep being judged by the rules then in force.
    /// </summary>
    public async Task<RuleVersionDto> PublishAsync(Guid versionId, AuditActor actor, CancellationToken ct)
    {
        var v = await DraftAsync(versionId, ct);
        var unverified = v.Rules.Where(r => r.IsEnabled && r.VerificationStatus != VerificationStatus.Verified).Select(r => r.Code).Order().ToList();
        if (unverified.Count > 0)
            throw new ComplianceRuleException("UNVERIFIED_RULES", $"Verify these rules before publishing: {string.Join(", ", unverified)}.");
        foreach (var r in v.Rules.Where(r => r.IsEnabled)) engine.Validate(r);

        var previous = await db.RuleSetVersions
            .Where(x => x.RuleSetId == v.RuleSetId && x.Status == RuleSetVersionStatus.Published)
            .OrderByDescending(x => x.VersionNo).FirstOrDefaultAsync(ct);
        if (previous is not null && previous.EffectiveFrom >= v.EffectiveFrom)
            throw new ComplianceRuleException("EFFECTIVE_DATE", $"The new version must take effect after {previous.EffectiveFrom:yyyy-MM-dd}, when version {previous.VersionNo} took effect.");

        var now = DateTime.UtcNow;
        if (previous is not null)
        {
            previous.Status = RuleSetVersionStatus.Retired;
            previous.EffectiveTo = v.EffectiveFrom.AddDays(-1);
            previous.RetiredAt = now;
        }
        v.ContentHash = HashOf(v);
        v.Status = RuleSetVersionStatus.Published;
        v.PublishedBy = actor.Display;
        v.PublishedAt = now;
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.RuleVersionPublished, "RuleSetVersion", v.Id.ToString(),
            Details: new { v.VersionNo, v.EffectiveFrom, v.ContentHash, retired = previous?.VersionNo }), ct);
        return await GetVersionAsync(v.Id, ct);
    }

    public async Task<IReadOnlyList<CompanyStandardDto>> GetCompanyStandardsAsync(Guid companyId, CancellationToken ct)
    {
        var sets = await db.RuleSets.AsNoTracking().Include(s => s.Versions).OrderBy(s => s.Category).ThenBy(s => s.Code).ToListAsync(ct);
        var rows = await db.CompanyRuleSets.AsNoTracking().Where(c => c.CompanyId == companyId).ToListAsync(ct);
        return sets.Select(s => new CompanyStandardDto(s.Code, s.Name, s.Category,
            rows.Count == 0 || rows.Any(r => r.RuleSetId == s.Id && r.IsEnabled),
            s.Versions.Any(v => v.Status == RuleSetVersionStatus.Published))).ToList();
    }

    /// <summary>Sets which standards apply to a company. The legal rule set cannot be switched off.</summary>
    public async Task<IReadOnlyList<CompanyStandardDto>> SetCompanyStandardsAsync(Guid companyId, IReadOnlyCollection<string> enabledCodes,
        AuditActor actor, CancellationToken ct)
    {
        var sets = await db.RuleSets.ToListAsync(ct);
        var unknown = enabledCodes.Except(sets.Select(s => s.Code), StringComparer.OrdinalIgnoreCase).ToList();
        if (unknown.Count > 0) throw new ComplianceRuleException("NOT_FOUND", $"Unknown standards: {string.Join(", ", unknown)}.");
        var rows = await db.CompanyRuleSets.Where(c => c.CompanyId == companyId).ToListAsync(ct);
        foreach (var s in sets)
        {
            var enabled = s.Category == RuleCategory.Legal || enabledCodes.Contains(s.Code, StringComparer.OrdinalIgnoreCase);
            var row = rows.FirstOrDefault(r => r.RuleSetId == s.Id);
            if (row is null) db.CompanyRuleSets.Add(row = new CompanyRuleSet { CompanyId = companyId, RuleSetId = s.Id });
            row.IsEnabled = enabled;
            row.UpdatedBy = actor.Display;
            row.UpdatedAt = DateTime.UtcNow;
        }
        await db.SaveChangesAsync(ct);
        await audit.WriteAsync(actor, new AuditEntry(AuditAction.CompanyStandardsChanged, "Company", companyId.ToString(), companyId,
            Details: new { enabled = enabledCodes }), ct);
        return await GetCompanyStandardsAsync(companyId, ct);
    }

    private async Task<RuleSetVersion> DraftAsync(Guid id, CancellationToken ct)
    {
        var v = await db.RuleSetVersions.Include(x => x.Rules).FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw NotFound();
        if (v.Status != RuleSetVersionStatus.Draft)
            throw new ComplianceRuleException("VERSION_LOCKED", $"Version {v.VersionNo} is {v.Status}; published versions cannot be edited. Create a new draft.");
        return v;
    }

    public static string HashOf(RuleSetVersion v)
    {
        var canonical = JsonSerializer.Serialize(new
        {
            v.RuleSetId, v.VersionNo, v.EffectiveFrom,
            rules = v.Rules.OrderBy(r => r.Code).Select(r => new
            {
                r.Code, r.Name, r.Kind, r.ParametersJson, r.Severity, r.Citation, r.EffectiveFrom, r.EffectiveTo, r.IsEnabled,
                r.VerificationStatus, r.VerifiedBy, r.VerificationNote,
            }),
        });
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant();
    }

    private static string NormalizeJson(string json)
    {
        try
        {
            using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(json) ? "{}" : json);
            return JsonSerializer.Serialize(doc.RootElement);
        }
        catch (JsonException ex)
        {
            throw new RuleConfigurationException($"Parameters are not valid JSON: {ex.Message}");
        }
    }

    private static ComplianceRuleException NotFound() => new("NOT_FOUND", "Not found.");

    private static RuleVersionSummaryDto Summary(RuleSetVersion v) => new(v.Id, v.VersionNo, v.Status, v.EffectiveFrom, v.EffectiveTo,
        v.Rules.Count, v.Rules.Count(r => r.IsEnabled && r.VerificationStatus != VerificationStatus.Verified), v.CreatedBy, v.CreatedAt,
        v.PublishedBy, v.PublishedAt, v.ContentHash, v.Notes);

    private static RuleSetDto ToDto(RuleSet s) => new(s.Id, s.Code, s.Name, s.Category, s.Description, s.ScopeNote, s.SourceUrl,
        s.Versions.OrderByDescending(v => v.VersionNo).Select(Summary).ToList());

    private static RuleDto ToDto(RuleDefinition r) => new(r.Id, r.Code, r.Name, r.Kind, r.ParametersJson, r.Severity, r.Citation, r.SourceUrl,
        r.EffectiveFrom, r.EffectiveTo, r.IsEnabled, r.VerificationStatus, r.VerifiedBy, r.VerifiedAt, r.VerificationNote);
}

/// <summary>Selects the published rules in force for a company and period.</summary>
public sealed class ActiveRuleProvider(ComplianceDbContext db)
{
    public async Task<IReadOnlyList<ActiveRule>> GetAsync(Guid companyId, DateOnly from, DateOnly to,
        IReadOnlyCollection<string>? onlyCodes, CancellationToken ct)
    {
        var companyRows = await db.CompanyRuleSets.AsNoTracking().Where(c => c.CompanyId == companyId).ToListAsync(ct);
        var sets = await db.RuleSets.AsNoTracking()
            .Include(s => s.Versions.Where(v => v.PublishedAt != null
                && (v.Status == RuleSetVersionStatus.Published || v.Status == RuleSetVersionStatus.Retired)
                && v.EffectiveFrom <= to && (v.EffectiveTo == null || v.EffectiveTo >= from)))
            .ThenInclude(v => v.Rules)
            .AsSplitQuery().ToListAsync(ct);
        return sets
            .Where(s => companyRows.Count == 0 || companyRows.Any(r => r.RuleSetId == s.Id && r.IsEnabled) || s.Category == RuleCategory.Legal)
            .Where(s => onlyCodes is null || onlyCodes.Count == 0 || onlyCodes.Contains(s.Code, StringComparer.OrdinalIgnoreCase))
            .SelectMany(s => s.Versions.SelectMany(v => v.Rules.Where(r => r.IsEnabled).Select(r => new ActiveRule(s, v, r))))
            .ToList();
    }
}
