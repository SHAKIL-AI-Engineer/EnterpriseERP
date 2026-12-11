using ComplianceService.Domain;
using Erp.BuildingBlocks.SharedKernel;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace ComplianceService.Infrastructure.Persistence;

public sealed class ImmutableRecordException(string message) : BusinessRuleException("IMMUTABLE_RECORD", message);

public sealed class ComplianceDbContext(DbContextOptions<ComplianceDbContext> options) : DbContext(options)
{
    public const string Schema = "compliance";

    public DbSet<RuleSet> RuleSets => Set<RuleSet>();
    public DbSet<RuleSetVersion> RuleSetVersions => Set<RuleSetVersion>();
    public DbSet<RuleDefinition> RuleDefinitions => Set<RuleDefinition>();
    public DbSet<CompanyRuleSet> CompanyRuleSets => Set<CompanyRuleSet>();
    public DbSet<AuditorScope> AuditorScopes => Set<AuditorScope>();
    public DbSet<AuditEvent> AuditEvents => Set<AuditEvent>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.HasDefaultSchema(Schema);

        b.Entity<RuleSet>(e =>
        {
            e.ToTable("RuleSets");
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.Code).IsUnique();
            e.Property(x => x.Code).HasMaxLength(40);
            e.Property(x => x.Name).HasMaxLength(200);
            e.Property(x => x.Category).HasMaxLength(20);
            e.Property(x => x.Description).HasMaxLength(2000);
            e.Property(x => x.ScopeNote).HasMaxLength(2000);
            e.Property(x => x.SourceUrl).HasMaxLength(500);
            e.HasMany(x => x.Versions).WithOne(x => x.RuleSet).HasForeignKey(x => x.RuleSetId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<RuleSetVersion>(e =>
        {
            e.ToTable("RuleSetVersions");
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.RuleSetId, x.VersionNo }).IsUnique();
            e.Property(x => x.Status).HasMaxLength(20);
            e.Property(x => x.Notes).HasMaxLength(2000);
            e.Property(x => x.ContentHash).HasMaxLength(64);
            e.Property(x => x.CreatedBy).HasMaxLength(256);
            e.Property(x => x.PublishedBy).HasMaxLength(256);
            e.HasMany(x => x.Rules).WithOne(x => x.Version).HasForeignKey(x => x.RuleSetVersionId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<RuleDefinition>(e =>
        {
            e.ToTable("RuleDefinitions", t => t.HasTrigger("TR_RuleDefinitions_DraftOnly"));
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.RuleSetVersionId, x.Code }).IsUnique();
            e.Property(x => x.Code).HasMaxLength(60);
            e.Property(x => x.Name).HasMaxLength(200);
            e.Property(x => x.Kind).HasMaxLength(60);
            e.Property(x => x.ParametersJson).HasMaxLength(4000);
            e.Property(x => x.Severity).HasMaxLength(10);
            e.Property(x => x.Citation).HasMaxLength(500);
            e.Property(x => x.SourceUrl).HasMaxLength(500);
            e.Property(x => x.VerificationStatus).HasMaxLength(20);
            e.Property(x => x.VerifiedBy).HasMaxLength(256);
            e.Property(x => x.VerificationNote).HasMaxLength(2000);
        });

        b.Entity<CompanyRuleSet>(e =>
        {
            e.ToTable("CompanyRuleSets");
            e.HasKey(x => new { x.CompanyId, x.RuleSetId });
            e.Property(x => x.UpdatedBy).HasMaxLength(256);
        });

        b.Entity<AuditorScope>(e =>
        {
            e.ToTable("AuditorScopes");
            e.HasKey(x => x.Id);
            e.HasIndex(x => new { x.UserId, x.CompanyId });
            e.Property(x => x.UserName).HasMaxLength(256);
            e.Property(x => x.WorkLocationsJson).HasMaxLength(4000);
            e.Property(x => x.RuleSetCodesJson).HasMaxLength(1000);
            e.Property(x => x.Reason).HasMaxLength(1000);
            e.Property(x => x.GrantedBy).HasMaxLength(256);
            e.Property(x => x.RevokedBy).HasMaxLength(256);
            e.Property(x => x.RevokeReason).HasMaxLength(1000);
        });

        b.Entity<AuditEvent>(e =>
        {
            e.ToTable("AuditEvents", t => t.HasTrigger("TR_AuditEvents_AppendOnly"));
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedOnAdd();
            e.HasIndex(x => x.OccurredAt);
            e.HasIndex(x => new { x.CompanyId, x.OccurredAt });
            e.HasIndex(x => new { x.ActorUserId, x.OccurredAt });
            e.Property(x => x.ActorUserId).HasMaxLength(64);
            e.Property(x => x.ActorName).HasMaxLength(256);
            e.Property(x => x.ActorRoles).HasMaxLength(500);
            e.Property(x => x.Action).HasMaxLength(40);
            e.Property(x => x.ResourceType).HasMaxLength(60);
            e.Property(x => x.ResourceId).HasMaxLength(200);
            e.Property(x => x.WorkLocation).HasMaxLength(1000);
            e.Property(x => x.Outcome).HasMaxLength(20);
            e.Property(x => x.IpAddress).HasMaxLength(64);
            e.Property(x => x.UserAgent).HasMaxLength(500);
            e.Property(x => x.TraceId).HasMaxLength(128);
            e.Property(x => x.DetailsJson).HasMaxLength(8000);
            e.Property(x => x.PreviousHash).HasMaxLength(64);
            e.Property(x => x.Hash).HasMaxLength(64);
        });

    }

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        GuardImmutableAsync(CancellationToken.None).GetAwaiter().GetResult();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        await GuardImmutableAsync(cancellationToken);
        return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    /// <summary>
    /// Application-level immutability (the database triggers enforce the same rules):
    /// audit events are append-only; rules of a non-Draft version cannot change; a published version may only
    /// move to Retired and have its end date closed.
    /// </summary>
    private async Task GuardImmutableAsync(CancellationToken ct)
    {
        foreach (var entry in ChangeTracker.Entries<AuditEvent>())
            if (entry.State is EntityState.Modified or EntityState.Deleted)
                throw new ImmutableRecordException("Audit events are append-only and cannot be changed or deleted.");

        var ruleVersionIds = ChangeTracker.Entries<RuleDefinition>()
            .Where(e => e.State is EntityState.Modified or EntityState.Deleted or EntityState.Added)
            .Select(e => e.State == EntityState.Added ? e.Entity.RuleSetVersionId : e.OriginalValues.GetValue<Guid>(nameof(RuleDefinition.RuleSetVersionId)))
            .Distinct().ToList();
        if (ruleVersionIds.Count > 0)
        {
            var locked = await RuleSetVersions.AsNoTracking()
                .Where(v => ruleVersionIds.Contains(v.Id) && v.Status != RuleSetVersionStatus.Draft)
                .Select(v => v.VersionNo).ToListAsync(ct);
            if (locked.Count > 0)
                throw new ImmutableRecordException("Rules of a published or retired version cannot be changed. Create a new draft version instead.");
        }

        foreach (var entry in ChangeTracker.Entries<RuleSetVersion>())
        {
            if (entry.State == EntityState.Deleted && entry.OriginalValues.GetValue<string>(nameof(RuleSetVersion.Status)) != RuleSetVersionStatus.Draft)
                throw new ImmutableRecordException("Published rule set versions cannot be deleted.");
            if (entry.State != EntityState.Modified) continue;
            var original = entry.OriginalValues.GetValue<string>(nameof(RuleSetVersion.Status));
            if (original == RuleSetVersionStatus.Draft) continue;
            var allowed = new[] { nameof(RuleSetVersion.Status), nameof(RuleSetVersion.EffectiveTo), nameof(RuleSetVersion.RetiredAt) };
            var changed = entry.Properties.Where(p => p.IsModified).Select(p => p.Metadata.Name).ToList();
            if (changed.Except(allowed).Any() || entry.Entity.Status == RuleSetVersionStatus.Draft)
                throw new ImmutableRecordException("A published version can only be retired; its content and dates are fixed.");
        }
    }
}

/// <summary>Design-time factory for `dotnet ef migrations` (no startup project needed).</summary>
public sealed class ComplianceDbContextFactory : IDesignTimeDbContextFactory<ComplianceDbContext>
{
    public ComplianceDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<ComplianceDbContext>()
            .UseSqlServer("Server=.;Database=ComplianceDesignTime;Trusted_Connection=True;TrustServerCertificate=True",
                o => o.MigrationsHistoryTable("__EFMigrationsHistory", ComplianceDbContext.Schema))
            .Options);
}
