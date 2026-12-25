using HRService.Application.Employees;
using HRService.Domain.Entities;
using HRService.Infrastructure.Persistence;
using HRService.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace HRService.Tests;

/// <summary>Group, line and regular-shift filters narrow the employee list, and use the current job only.</summary>
public sealed class EmployeeListFilterTests
{
    private static readonly Guid Company = Guid.NewGuid();
    private static readonly Guid Worker = Guid.NewGuid();
    private static readonly Guid Staff = Guid.NewGuid();
    private static readonly Guid General = Guid.NewGuid();

    private sealed class Shifts(EmployeeShiftMatch assigned) : IEmployeeShiftLookup
    {
        public Task<EmployeeShiftMatch> MatchAsync(Guid? companyId, Guid? shiftId, CancellationToken ct = default) =>
            Task.FromResult(assigned with { Exclude = shiftId is null });
    }

    private static async Task<(HrDbContext Db, Guid A)> SeedAsync()
    {
        var db = new HrDbContext(new DbContextOptionsBuilder<HrDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var a = Add(db, "A", 1, Worker, "Line-01");
        Add(db, "B", 2, Worker, "Line-02");
        var c = Add(db, "C", 3, Staff, "Line-01");
        // C used to be a worker: an old job must not match.
        db.EmployeeJobInfos.Add(new EmployeeJobInfo { Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = c, GroupId = Worker, WorkLocation = "Line-02", EffectiveFrom = new DateTime(2024, 1, 1), IsCurrent = false });
        await db.SaveChangesAsync();
        return (db, a);
    }

    private static Guid Add(HrDbContext db, string code, int punch, Guid group, string line)
    {
        var id = Guid.NewGuid();
        db.Employees.Add(new Employee { Id = id, CompanyId = Company, EmployeeID = code, FullName = code, PunchNumber = punch, JoinDate = new DateTime(2025, 1, 1), EmploymentType = "Permanent", Status = "Active" });
        db.EmployeeJobInfos.Add(new EmployeeJobInfo { Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = id, GroupId = group, WorkLocation = line, EffectiveFrom = new DateTime(2025, 1, 1), IsCurrent = true });
        return id;
    }

    private static async Task<string> CodesAsync(EmployeeReadService service, ManpowerListQuery query)
    {
        query.CompanyId = Company;
        query.SortBy = "employeeid";
        var list = string.Join(",", (await service.ListAsync(query)).Data.Select(e => e.EmployeeID).Order());
        // The section/designation/gender filters go through the manpower list: both must agree.
        Assert.Equal(list, string.Join(",", (await service.ManpowerListAsync(query)).Data.Select(e => e.EmployeeID).Order()));
        return list;
    }

    [Fact]
    public async Task Group_and_line_match_the_current_job()
    {
        var (db, _) = await SeedAsync();
        var service = new EmployeeReadService(db);

        Assert.Equal("A,B", await CodesAsync(service, new ManpowerListQuery { GroupId = Worker }));
        Assert.Equal("A,C", await CodesAsync(service, new ManpowerListQuery { Line = " Line-01 " }));
        Assert.Equal("A", await CodesAsync(service, new ManpowerListQuery { GroupId = Worker, Line = "Line-01" }));
    }

    [Fact]
    public async Task Shift_filter_finds_the_assigned_and_the_unassigned()
    {
        var (db, a) = await SeedAsync();
        var service = new EmployeeReadService(db, new Shifts(new EmployeeShiftMatch([a], false)));

        Assert.Equal("A", await CodesAsync(service, new ManpowerListQuery { ShiftId = General }));
        Assert.Equal("B,C", await CodesAsync(service, new ManpowerListQuery { WithoutShift = true }));
        Assert.Equal("B", await CodesAsync(service, new ManpowerListQuery { WithoutShift = true, GroupId = Worker }));
    }

    [Fact]
    public async Task Shift_filter_is_never_silently_ignored()
    {
        var (db, _) = await SeedAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            new EmployeeReadService(db).ListAsync(new EmployeeListQuery { CompanyId = Company, ShiftId = General }));
    }
}
