namespace ComplianceService.Domain;

public static class RuleCategory
{
    /// <summary>Statutory requirement (Bangladesh Labour Act, Rules, wage board gazettes).</summary>
    public const string Legal = "Legal";
    /// <summary>Buyer or programme code (amfori BSCI, WRAP, SLCP, RSC).</summary>
    public const string Buyer = "Buyer";
}

public static class RuleSetVersionStatus
{
    public const string Draft = "Draft";
    public const string Published = "Published";
    public const string Retired = "Retired";
}

public static class VerificationStatus
{
    public const string Unverified = "Unverified";
    public const string Verified = "Verified";
}

public static class Severity
{
    public const string Critical = "Critical";
    public const string High = "High";
    public const string Medium = "Medium";
    public const string Low = "Low";
    public static readonly string[] All = [Critical, High, Medium, Low];
    public static int Rank(string s) => s switch { Critical => 0, High => 1, Medium => 2, _ => 3 };
}

/// <summary>A standard: one legal framework or one buyer code.</summary>
public sealed class RuleSet
{
    public Guid Id { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Category { get; set; } = RuleCategory.Legal;
    public string? Description { get; set; }
    /// <summary>What this standard covers and what the ERP cannot assess from its data.</summary>
    public string? ScopeNote { get; set; }
    public string? SourceUrl { get; set; }
    public DateTime CreatedAt { get; set; }
    public ICollection<RuleSetVersion> Versions { get; set; } = new List<RuleSetVersion>();
}

/// <summary>An immutable-once-published snapshot of a standard's rules.</summary>
public sealed class RuleSetVersion
{
    public Guid Id { get; set; }
    public Guid RuleSetId { get; set; }
    public RuleSet? RuleSet { get; set; }
    public int VersionNo { get; set; }
    public string Status { get; set; } = RuleSetVersionStatus.Draft;
    public DateOnly EffectiveFrom { get; set; }
    public DateOnly? EffectiveTo { get; set; }
    public string? Notes { get; set; }
    /// <summary>SHA-256 of the canonical rule content, set on publish.</summary>
    public string? ContentHash { get; set; }
    public string CreatedBy { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public string? PublishedBy { get; set; }
    public DateTime? PublishedAt { get; set; }
    public DateTime? RetiredAt { get; set; }
    public ICollection<RuleDefinition> Rules { get; set; } = new List<RuleDefinition>();
}

public sealed class RuleDefinition
{
    public Guid Id { get; set; }
    public Guid RuleSetVersionId { get; set; }
    public RuleSetVersion? Version { get; set; }
    public string Code { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    /// <summary>Evaluator name, e.g. WeeklyHoursMax.</summary>
    public string Kind { get; set; } = string.Empty;
    public string ParametersJson { get; set; } = "{}";
    public string Severity { get; set; } = Domain.Severity.Medium;
    /// <summary>Legal or buyer clause, e.g. "BLA 2006 s.102".</summary>
    public string? Citation { get; set; }
    public string? SourceUrl { get; set; }
    /// <summary>Rule-level effective window inside the version (e.g. maternity 112 → 120 days).</summary>
    public DateOnly? EffectiveFrom { get; set; }
    public DateOnly? EffectiveTo { get; set; }
    public bool IsEnabled { get; set; } = true;
    public string VerificationStatus { get; set; } = Domain.VerificationStatus.Unverified;
    public string? VerifiedBy { get; set; }
    public DateTime? VerifiedAt { get; set; }
    public string? VerificationNote { get; set; }
}

/// <summary>Which standards are applied when evaluating a company.</summary>
public sealed class CompanyRuleSet
{
    public Guid CompanyId { get; set; }
    public Guid RuleSetId { get; set; }
    public bool IsEnabled { get; set; } = true;
    public string UpdatedBy { get; set; } = string.Empty;
    public DateTime UpdatedAt { get; set; }
}

/// <summary>Time-boxed, company/factory-scoped access grant for a Buyer Auditor user.</summary>
public sealed class AuditorScope
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string UserName { get; set; } = string.Empty;
    public Guid CompanyId { get; set; }
    /// <summary>JSON array of EmployeeJobInfo.WorkLocation values; empty = whole company.</summary>
    public string WorkLocationsJson { get; set; } = "[]";
    /// <summary>JSON array of rule set codes the auditor may see findings for; empty = all enabled.</summary>
    public string RuleSetCodesJson { get; set; } = "[]";
    public DateOnly ValidFrom { get; set; }
    public DateOnly ValidTo { get; set; }
    /// <summary>Oldest data date the auditor may query; null = no lower bound.</summary>
    public DateOnly? DataFrom { get; set; }
    public string? Reason { get; set; }
    public string GrantedBy { get; set; } = string.Empty;
    public DateTime GrantedAt { get; set; }
    public string? RevokedBy { get; set; }
    public DateTime? RevokedAt { get; set; }
    public string? RevokeReason { get; set; }

    public bool IsActiveOn(DateOnly day) => RevokedAt is null && day >= ValidFrom && day <= ValidTo;
}

public static class AuditAction
{
    public const string ReportView = "ReportView";
    public const string ReportExport = "ReportExport";
    public const string AccessDenied = "AccessDenied";
    public const string ScopeGranted = "ScopeGranted";
    public const string ScopeRevoked = "ScopeRevoked";
    public const string RuleVersionCreated = "RuleVersionCreated";
    public const string RuleChanged = "RuleChanged";
    public const string RuleVerified = "RuleVerified";
    public const string RuleVersionPublished = "RuleVersionPublished";
    public const string CompanyStandardsChanged = "CompanyStandardsChanged";
}

/// <summary>Append-only, hash-chained audit record. Never updated or deleted.</summary>
public sealed class AuditEvent
{
    public long Id { get; set; }
    public DateTime OccurredAt { get; set; }
    public string? ActorUserId { get; set; }
    public string? ActorName { get; set; }
    public string? ActorRoles { get; set; }
    public string Action { get; set; } = string.Empty;
    public string? ResourceType { get; set; }
    public string? ResourceId { get; set; }
    public Guid? CompanyId { get; set; }
    public string? WorkLocation { get; set; }
    public DateOnly? PeriodFrom { get; set; }
    public DateOnly? PeriodTo { get; set; }
    public string Outcome { get; set; } = "Success";
    public string? IpAddress { get; set; }
    public string? UserAgent { get; set; }
    public string? TraceId { get; set; }
    public string? DetailsJson { get; set; }
    public string PreviousHash { get; set; } = string.Empty;
    public string Hash { get; set; } = string.Empty;
}
