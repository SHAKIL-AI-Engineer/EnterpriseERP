using ComplianceService.Domain;
using ComplianceService.Infrastructure.Persistence;
using ComplianceService.Infrastructure.Services;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace ComplianceService.Tests;

/// <summary>
/// Runs the real migration on a throwaway SQL Server database and checks the database-level guarantees
/// (append-only audit log, rules frozen after publish). Opt-in: set COMPLIANCE_SQL_TEST to a connection
/// string whose login may create databases; the test creates and drops its own database.
/// </summary>
public class SqlServerTriggerTests
{
    private static readonly string? Server = Environment.GetEnvironmentVariable("COMPLIANCE_SQL_TEST");

    [Fact]
    public async Task Database_triggers_enforce_immutability()
    {
        if (string.IsNullOrWhiteSpace(Server)) return; // opt-in
        var csb = new SqlConnectionStringBuilder(Server) { InitialCatalog = "ComplianceTriggerTest_" + Guid.NewGuid().ToString("N")[..8] };
        var options = new DbContextOptionsBuilder<ComplianceDbContext>()
            .UseSqlServer(csb.ConnectionString, o => o.MigrationsHistoryTable("__EFMigrationsHistory", ComplianceDbContext.Schema)).Options;
        await using var db = new ComplianceDbContext(options);
        try
        {
            await db.Database.MigrateAsync();
            await ComplianceSeeder.SeedAsync(db);
            var log = new ComplianceAuditLog(db);
            await log.WriteAsync(AuditActor.System, new AuditEntry(AuditAction.ReportView, "smoke"));
            await log.WriteAsync(AuditActor.System, new AuditEntry(AuditAction.ReportExport, "smoke"));
            Assert.True((await log.VerifyAsync()).IsValid);

            var upd = await Assert.ThrowsAsync<SqlException>(() => db.Database.ExecuteSqlRawAsync("UPDATE compliance.AuditEvents SET Outcome = 'x'"));
            Assert.Contains("append-only", upd.Message);
            await Assert.ThrowsAsync<SqlException>(() => db.Database.ExecuteSqlRawAsync("DELETE FROM compliance.AuditEvents"));
            Assert.Equal(2, await db.AuditEvents.CountAsync());

            // Draft rules are editable directly; after publishing they are not.
            await db.Database.ExecuteSqlRawAsync(
                "UPDATE r SET VerificationStatus = 'Verified', VerifiedBy = 'test', VerificationNote = 'smoke' FROM compliance.RuleDefinitions r " +
                "JOIN compliance.RuleSetVersions v ON v.Id = r.RuleSetVersionId JOIN compliance.RuleSets s ON s.Id = v.RuleSetId WHERE s.Code = 'SLCP'");
            await db.Database.ExecuteSqlRawAsync(
                "UPDATE v SET Status = 'Published', PublishedAt = SYSUTCDATETIME() FROM compliance.RuleSetVersions v " +
                "JOIN compliance.RuleSets s ON s.Id = v.RuleSetId WHERE s.Code = 'SLCP'");
            var frozen = await Assert.ThrowsAsync<SqlException>(() => db.Database.ExecuteSqlRawAsync(
                "UPDATE r SET Severity = 'Low' FROM compliance.RuleDefinitions r JOIN compliance.RuleSetVersions v ON v.Id = r.RuleSetVersionId " +
                "JOIN compliance.RuleSets s ON s.Id = v.RuleSetId WHERE s.Code = 'SLCP'"));
            Assert.Contains("published", frozen.Message);
        }
        finally
        {
            await db.Database.EnsureDeletedAsync();
        }
    }
}
