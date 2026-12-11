using ComplianceService.Application;
using ComplianceService.Domain;
using ComplianceService.Infrastructure.Persistence;
using ComplianceService.Infrastructure.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace ComplianceService.Tests;

public sealed class SqliteDb : IDisposable
{
    private readonly SqliteConnection _conn = new("DataSource=:memory:");
    public ComplianceDbContext Db { get; }

    public SqliteDb()
    {
        _conn.Open();
        Db = New();
        Db.Database.EnsureCreated();
    }

    public ComplianceDbContext New() => new(new DbContextOptionsBuilder<ComplianceDbContext>().UseSqlite(_conn).Options);

    public void Dispose()
    {
        Db.Dispose();
        _conn.Dispose();
    }
}

public class AuditLogTests
{
    private static readonly AuditActor Actor = new("u1", "Auditor One", ["Buyer Auditor"], "127.0.0.1", "test", "trace");

    [Fact]
    public async Task Audit_events_cannot_be_modified_or_deleted_through_the_application()
    {
        using var s = new SqliteDb();
        var log = new ComplianceAuditLog(s.Db);
        await log.WriteAsync(Actor, new AuditEntry(AuditAction.ReportView, "job-card"));

        using var db = s.New();
        var ev = await db.AuditEvents.SingleAsync();
        ev.Outcome = "Changed";
        await Assert.ThrowsAsync<ImmutableRecordException>(() => db.SaveChangesAsync());

        using var db2 = s.New();
        db2.AuditEvents.Remove(await db2.AuditEvents.SingleAsync());
        await Assert.ThrowsAsync<ImmutableRecordException>(() => db2.SaveChangesAsync());
    }

    [Fact]
    public async Task Hash_chain_detects_a_row_changed_directly_in_the_database()
    {
        using var s = new SqliteDb();
        var log = new ComplianceAuditLog(s.Db);
        for (var i = 0; i < 3; i++)
            await log.WriteAsync(Actor, new AuditEntry(AuditAction.ReportExport, "payroll", Details: new { i }));
        Assert.True((await log.VerifyAsync()).IsValid);

        // Bypass the application (as a DBA could on a database without the trigger).
        await s.Db.Database.ExecuteSqlRawAsync("UPDATE AuditEvents SET Outcome = 'Denied' WHERE Id = 2");
        var check = await log.VerifyAsync();
        Assert.False(check.IsValid);
        Assert.Equal(2, check.FirstBrokenId);
    }
}

public class RuleLifecycleTests
{
    private static readonly AuditActor Admin = new("a1", "Compliance Admin", ["Compliance Admin"], null, null, null);

    private static async Task<(SqliteDb Db, RuleAdminService Svc, ActiveRuleProvider Active)> Setup()
    {
        var s = new SqliteDb();
        await ComplianceSeeder.SeedAsync(s.Db);
        return (s, new RuleAdminService(s.Db, ComplianceEngine.CreateDefault(), new ComplianceAuditLog(s.Db)), new ActiveRuleProvider(s.Db));
    }

    [Fact]
    public async Task Seeded_rules_are_unverified_drafts_and_never_evaluated()
    {
        var (s, svc, active) = await Setup();
        using var _ = s;
        var sets = await svc.ListAsync(default);
        Assert.Equal(["AMFORI_BSCI", "RSC", "SLCP", "WRAP", "BD_LABOUR"], sets.Select(x => x.Code).OrderBy(c => c == "BD_LABOUR").ThenBy(c => c));
        Assert.All(sets, set => Assert.All(set.Versions, v => Assert.Equal(RuleSetVersionStatus.Draft, v.Status)));
        Assert.Empty(await active.GetAsync(Guid.NewGuid(), new DateOnly(2026, 1, 1), new DateOnly(2026, 12, 31), null, default));
        // Every seeded rule must pass its evaluator's parameter validation.
        var engine = ComplianceEngine.CreateDefault();
        foreach (var r in await s.Db.RuleDefinitions.ToListAsync()) engine.Validate(r);
    }

    [Fact]
    public async Task Publishing_requires_every_rule_verified_then_locks_the_version()
    {
        var (s, svc, active) = await Setup();
        using var _ = s;
        var wrap = (await svc.ListAsync(default)).Single(x => x.Code == "WRAP");
        var versionId = wrap.Versions.Single().Id;

        var ex = await Assert.ThrowsAsync<ComplianceRuleException>(() => svc.PublishAsync(versionId, Admin, default));
        Assert.Equal("UNVERIFIED_RULES", ex.Code);

        foreach (var r in (await svc.GetVersionAsync(versionId, default)).Rules)
            await svc.VerifyRuleAsync(versionId, r.Id, "Checked against WRAP 12 Principles page, Dec 2026", Admin, default);
        var published = await svc.PublishAsync(versionId, Admin, default);
        Assert.Equal(RuleSetVersionStatus.Published, published.Version.Status);
        Assert.NotNull(published.Version.ContentHash);

        var rule = published.Rules[0];
        var locked = await Assert.ThrowsAsync<ComplianceRuleException>(() => svc.UpsertRuleAsync(versionId, rule.Id,
            new RuleInput { Code = rule.Code, Name = rule.Name, Kind = rule.Kind, ParametersJson = """{"minGross":1}""", Severity = rule.Severity },
            Admin, default));
        Assert.Equal("VERSION_LOCKED", locked.Code);

        // Bypassing the service is caught by the DbContext guard.
        using var db = s.New();
        var tracked = await db.RuleDefinitions.FirstAsync(r => r.RuleSetVersionId == versionId);
        tracked.ParametersJson = """{"minGross":1}""";
        await Assert.ThrowsAsync<ImmutableRecordException>(() => db.SaveChangesAsync());

        Assert.NotEmpty(await active.GetAsync(Guid.NewGuid(), new DateOnly(2026, 1, 1), new DateOnly(2026, 12, 31), null, default));
    }

    [Fact]
    public async Task New_version_keeps_history_and_retires_the_previous_one_for_its_own_period()
    {
        var (s, svc, active) = await Setup();
        using var _ = s;
        var v1 = (await svc.ListAsync(default)).Single(x => x.Code == "WRAP").Versions.Single().Id;
        foreach (var r in (await svc.GetVersionAsync(v1, default)).Rules)
            await svc.VerifyRuleAsync(v1, r.Id, "Checked against WRAP 12 Principles page", Admin, default);
        await svc.PublishAsync(v1, Admin, default);

        var draft = await svc.CreateDraftAsync("WRAP", Admin, default);
        Assert.Equal(2, draft.Version.VersionNo);
        await svc.UpdateDraftAsync(draft.Version.Id, new UpdateDraftRequest { EffectiveFrom = new DateOnly(2027, 1, 1) }, Admin, default);
        var hours = draft.Rules.Single(r => r.Code == "WRAP-P6-HOURS");
        var edited = await svc.UpsertRuleAsync(draft.Version.Id, hours.Id, new RuleInput
        {
            Code = hours.Code, Name = hours.Name, Kind = hours.Kind, ParametersJson = """{"maxHours":56,"weekStartsOn":"Saturday"}""",
            Severity = hours.Severity, Citation = hours.Citation,
        }, Admin, default);
        Assert.Equal(VerificationStatus.Unverified, edited.VerificationStatus); // editing resets verification
        await svc.VerifyRuleAsync(draft.Version.Id, hours.Id, "Buyer contract addendum 2027 sets 56 h", Admin, default);
        await svc.PublishAsync(draft.Version.Id, Admin, default);

        var versions = (await svc.ListAsync(default)).Single(x => x.Code == "WRAP").Versions;
        var old = versions.Single(v => v.VersionNo == 1);
        Assert.Equal(RuleSetVersionStatus.Retired, old.Status);
        Assert.Equal(new DateOnly(2026, 12, 31), old.EffectiveTo);

        var y2026 = await active.GetAsync(Guid.NewGuid(), new DateOnly(2026, 6, 1), new DateOnly(2026, 6, 30), null, default);
        Assert.All(y2026, r => Assert.Equal(1, r.Version.VersionNo));
        var y2027 = await active.GetAsync(Guid.NewGuid(), new DateOnly(2027, 6, 1), new DateOnly(2027, 6, 30), null, default);
        Assert.Contains(y2027, r => r.Rule.Code == "WRAP-P6-HOURS" && r.Rule.ParametersJson.Contains("56"));

        var actions = await s.Db.AuditEvents.Select(e => e.Action).ToListAsync();
        Assert.Contains(AuditAction.RuleVersionPublished, actions);
        Assert.Contains(AuditAction.RuleChanged, actions);
    }

    [Fact]
    public async Task Invalid_parameters_are_rejected_when_saved()
    {
        var (s, svc, _) = await Setup();
        using var __ = s;
        var v = (await svc.ListAsync(default)).Single(x => x.Code == "BD_LABOUR").Versions.Single().Id;
        await Assert.ThrowsAsync<RuleConfigurationException>(() => svc.UpsertRuleAsync(v, null,
            new RuleInput { Code = "X-1", Name = "Bad", Kind = "WeeklyHoursMax", ParametersJson = """{"maxHours":60}""", Severity = Severity.High },
            Admin, default));
    }
}

public class AuditorScopeTests
{
    private static readonly AuditActor Admin = new("a1", "Admin", ["Admin"], null, null, null);

    [Fact]
    public async Task Only_active_unrevoked_scopes_grant_access_and_locations_are_enforced()
    {
        using var s = new SqliteDb();
        await ComplianceSeeder.SeedAsync(s.Db);
        var svc = new AuditorScopeService(s.Db, new ComplianceAuditLog(s.Db));
        var user = Guid.NewGuid();
        var company = Guid.NewGuid();
        var today = AuditorScopeService.Today();

        await svc.GrantAsync(new GrantScopeRequest
        {
            UserId = user, UserName = "auditor@buyer", CompanyId = company, WorkLocations = ["Unit-1"], RuleSetCodes = ["WRAP"],
            ValidFrom = today.AddDays(-30), ValidTo = today.AddDays(-1), Reason = "Expired audit window",
        }, Admin, default);
        Assert.Null(await svc.GetAccessAsync(user, company, default));

        var active = await svc.GrantAsync(new GrantScopeRequest
        {
            UserId = user, UserName = "auditor@buyer", CompanyId = company, WorkLocations = ["Unit-1"], RuleSetCodes = ["WRAP"],
            ValidFrom = today, ValidTo = today.AddDays(10), DataFrom = today.AddMonths(-6), Reason = "WRAP audit Dec 2026",
        }, Admin, default);
        var access = await svc.GetAccessAsync(user, company, default);
        Assert.NotNull(access);
        Assert.Equal(["Unit-1"], access!.Locations(null));
        Assert.Throws<ScopeDeniedException>(() => access.Locations("Unit-2"));
        Assert.Throws<ScopeDeniedException>(() => access.Standards("AMFORI_BSCI"));
        Assert.Throws<ScopeDeniedException>(() => access.EnsurePeriod(today.AddYears(-1)));
        Assert.Null(await svc.GetAccessAsync(user, Guid.NewGuid(), default)); // other company

        await svc.RevokeAsync(active.Id, "Audit closed", Admin, default);
        Assert.Null(await svc.GetAccessAsync(user, company, default));
    }

    [Fact]
    public async Task Scopes_are_time_boxed()
    {
        using var s = new SqliteDb();
        var svc = new AuditorScopeService(s.Db, new ComplianceAuditLog(s.Db));
        var today = AuditorScopeService.Today();
        await Assert.ThrowsAsync<ComplianceRuleException>(() => svc.GrantAsync(new GrantScopeRequest
        {
            UserId = Guid.NewGuid(), UserName = "x", CompanyId = Guid.NewGuid(), ValidFrom = today, ValidTo = today.AddDays(400), Reason = "Too long",
        }, Admin, default));
    }
}
