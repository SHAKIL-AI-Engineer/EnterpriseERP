using ComplianceService.Application;
using ComplianceService.Infrastructure.Persistence;
using ComplianceService.Infrastructure.Services;
using Microsoft.Extensions.Options;
using Xunit;

namespace ComplianceService.Tests;

internal sealed class FakeData(IReadOnlyList<EmployeeFact> employees, IReadOnlyList<DayFact> days) : IComplianceDataSource
{
    public Task<string?> GetCompanyNameAsync(Guid companyId, CancellationToken ct) => Task.FromResult<string?>("Test Garments Ltd");
    public Task<IReadOnlyList<string>> GetWorkLocationsAsync(Guid companyId, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<string>>(employees.Select(e => e.WorkLocation!).Distinct().ToList());
    public Task<IReadOnlyList<EmployeeFact>> GetEmployeesAsync(Guid companyId, IReadOnlyCollection<string> workLocations, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<EmployeeFact>>(employees.Where(e => workLocations.Count == 0 || workLocations.Contains(e.WorkLocation!)).ToList());
    public Task<IReadOnlyList<DayFact>> GetDaysAsync(Guid companyId, IReadOnlyCollection<Guid> ids, DateOnly from, DateOnly to, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<DayFact>>(days.Where(d => ids.Contains(d.EmployeeId) && d.Date >= from && d.Date <= to).ToList());
    public Task<IReadOnlyList<PayrollFact>> GetPayrollAsync(Guid c, IReadOnlyCollection<Guid> ids, DateOnly f, DateOnly t, CancellationToken ct) => Task.FromResult<IReadOnlyList<PayrollFact>>([]);
    public Task<IReadOnlyList<LeaveFact>> GetLeavesAsync(Guid c, IReadOnlyCollection<Guid> ids, DateOnly f, DateOnly t, CancellationToken ct) => Task.FromResult<IReadOnlyList<LeaveFact>>([]);
    public Task<IReadOnlyList<CorrectionFact>> GetCorrectionsAsync(Guid c, IReadOnlyCollection<Guid> ids, DateOnly f, DateOnly t, CancellationToken ct) => Task.FromResult<IReadOnlyList<CorrectionFact>>([]);
    public Task<CompanyCalendar> GetCalendarAsync(Guid c, DateOnly f, DateOnly t, CancellationToken ct) => Task.FromResult(CompanyCalendar.Unknown);
}

public class ReportServiceTests
{
    private static readonly AuditActor Admin = new("a1", "Compliance Admin", [], null, null, null);

    [Fact]
    public async Task Job_card_uses_published_rules_and_respects_the_location_scope()
    {
        using var s = new SqliteDb();
        await ComplianceSeeder.SeedAsync(s.Db);
        var admin = new RuleAdminService(s.Db, ComplianceEngine.CreateDefault(), new ComplianceAuditLog(s.Db));
        var v = (await admin.ListAsync(default)).Single(x => x.Code == "BD_LABOUR").Versions.Single().Id;

        var other = Guid.NewGuid();
        var day = new DateOnly(2026, 11, 7);
        var data = new FakeData(
            [F.Employee(), F.Employee(other) with { EmployeeCode = "E900", WorkLocation = "Unit-2" }],
            [F.Day(day, 7, 21), F.Day(day, 8, 17, emp: other)]);
        var svc = new ComplianceReportService(data, new ActiveRuleProvider(s.Db), ComplianceEngine.CreateDefault(),
            Options.Create(new ComplianceReportOptions()));
        var unit1 = new ReportScope(F.Company, ["Unit-1"], [], "auditor@buyer");

        // Before publishing: the same data, but no rule set in force, so no warnings and no versions listed.
        var draftCard = await svc.JobCardAsync(unit1, F.Emp, day, day, default);
        Assert.Empty(draftCard.Findings);
        Assert.Empty(draftCard.Header.RuleVersions);
        Assert.Equal(13m, draftCard.Days.Single().WorkedHours);

        foreach (var r in (await admin.GetVersionAsync(v, default)).Rules)
            await admin.VerifyRuleAsync(v, r.Id, "Checked against BLA 2006 text on bdlaws", Admin, default);
        await admin.PublishAsync(v, Admin, default);

        var card = await svc.JobCardAsync(unit1, F.Emp, day, day, default);
        Assert.Equal("Test Garments Ltd", card.Header.CompanyName);
        Assert.Equal(["Unit-1"], card.Header.WorkLocations);
        Assert.Equal("BD_LABOUR", Assert.Single(card.Header.RuleVersions).RuleSetCode);
        var f = Assert.Single(card.Findings, x => x.RuleCode == "BLA-HOURS-DAILY");
        Assert.Equal("Legal", f.Category);
        Assert.Equal(Confidence.Confirmed, f.Confidence);

        // An employee at another work location is outside the auditor's scope.
        await Assert.ThrowsAsync<ComplianceReportException>(() => svc.JobCardAsync(unit1, other, day, day, default));
        var summary = await svc.AttendanceSummaryAsync(unit1, day, day, default);
        Assert.Equal(["E001"], summary.Rows.Select(r => r.Employee.EmployeeCode));
    }
}
