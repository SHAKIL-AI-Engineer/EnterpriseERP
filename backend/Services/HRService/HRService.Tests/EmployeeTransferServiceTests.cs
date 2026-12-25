using Erp.BuildingBlocks.SharedKernel;
using HRService.Application.Employees;
using HRService.Domain.Entities;
using HRService.Infrastructure.Persistence;
using HRService.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace HRService.Tests;

/// <summary>Moving employees: untouched fields are kept, the organogram is respected, and it's all or nothing.</summary>
public sealed class EmployeeTransferServiceTests
{
    private static readonly Guid Company = Guid.NewGuid();
    private static readonly Guid Sewing = Guid.NewGuid();
    private static readonly Guid Cutting = Guid.NewGuid();
    private static readonly Guid SewingA = Guid.NewGuid();
    private static readonly Guid CuttingA = Guid.NewGuid();
    private static readonly Guid OtherCompanySection = Guid.NewGuid();
    private static readonly Guid SewingOperator = Guid.NewGuid();
    private static readonly Guid CuttingOperator = Guid.NewGuid();
    private static readonly Guid Cutter = Guid.NewGuid();
    private static readonly Guid GradeId = Guid.NewGuid();
    private static readonly Guid GroupId = Guid.NewGuid();
    private static readonly DateTime Today = BusinessTime.Now.Date;
    private static readonly DateTime Joined = Today.AddYears(-1);

    private sealed class Catalog : IPlacementCatalog
    {
        public Task<PlacementSection?> GetSectionAsync(Guid id, CancellationToken ct = default) => Task.FromResult(
            id == SewingA ? new PlacementSection(SewingA, "Sewing A", Sewing, "Sewing", Company)
            : id == CuttingA ? new PlacementSection(CuttingA, "Cutting A", Cutting, "Cutting", Company)
            : id == OtherCompanySection ? new PlacementSection(id, "Elsewhere", Guid.NewGuid(), "Elsewhere", Guid.NewGuid())
            : null);

        public Task<IReadOnlyList<PlacementDesignation>> GetDesignationsAsync(Guid id, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<PlacementDesignation>>(id == SewingA
                ? [new(SewingOperator, "Operator")]
                : [new(CuttingOperator, "operator "), new(Cutter, "Cutter")]);

        public Task<IReadOnlyList<string>> GetLineNamesAsync(Guid id, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<string>>(id == SewingA ? ["Line-01"] : ["Table-01"]);
    }

    private static async Task<HrDbContext> SeedAsync()
    {
        var db = new HrDbContext(new DbContextOptionsBuilder<HrDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        db.Grades.Add(new Grade { Id = GradeId, Name = "G1" });
        db.Departments.Add(new Department { Id = Sewing, CompanyId = Company, Name = "Sewing" });
        db.Designations.Add(new Designation { Id = SewingOperator, Name = "Operator" });
        var boss = Add(db, "BOSS", 9, null);
        Add(db, "E1", 1, boss);
        Add(db, "E2", 2, boss);
        Add(db, "GONE", 3, boss, "Resigned");
        await db.SaveChangesAsync();
        return db;
    }

    private static Guid Add(HrDbContext db, string code, int punch, Guid? supervisor, string status = "Active")
    {
        var id = Guid.NewGuid();
        db.Employees.Add(new Employee
        {
            Id = id, CompanyId = Company, EmployeeID = code, FullName = code, PunchNumber = punch, JoinDate = Joined, EmploymentType = "Permanent", Status = status,
        });
        db.EmployeeJobInfos.Add(new EmployeeJobInfo
        {
            Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = id, DepartmentId = Sewing, SectionId = SewingA, DesignationId = SewingOperator,
            GradeId = GradeId, GroupId = GroupId, SupervisorId = supervisor, WorkLocation = "Line-01", EffectiveFrom = Joined, IsCurrent = true,
        });
        return id;
    }

    private static TransferEmployeesRequest Move(params string[] codes) => new(Company, codes, Today, "Production need");

    [Fact]
    public async Task Moving_section_keeps_everything_the_request_does_not_mention()
    {
        await using var db = await SeedAsync();
        await new EmployeeTransferService(db, new Catalog()).TransferAsync(Move("E1") with { SectionId = CuttingA, WorkLocation = "table-01" });

        var employee = await db.Employees.SingleAsync(e => e.EmployeeID == "E1");
        var jobs = await db.EmployeeJobInfos.Where(j => j.EmployeeId == employee.Id).OrderBy(j => j.EffectiveFrom).ToListAsync();
        Assert.Equal(2, jobs.Count);
        Assert.False(jobs[0].IsCurrent);
        Assert.Equal(Today.AddDays(-1), jobs[0].EffectiveTo);

        var now = jobs[1];
        Assert.True(now.IsCurrent);
        Assert.Equal((Guid?)Cutting, now.DepartmentId);      // follows from the section
        Assert.Equal((Guid?)CuttingOperator, now.DesignationId); // same title, new section's entry
        Assert.Equal("Table-01", now.WorkLocation);
        Assert.Equal((Guid?)GradeId, now.GradeId);
        Assert.Equal((Guid?)GroupId, now.GroupId);
        Assert.NotNull(now.SupervisorId);

        var row = await db.EmployeeTransfers.SingleAsync();
        Assert.Equal((Sewing, Cutting), (row.FromDepartmentId!.Value, row.ToDepartmentId!.Value));
        Assert.Equal(("Line-01", "Table-01"), (row.FromWorkLocation, row.ToWorkLocation));
        Assert.True(await db.Departments.AnyAsync(d => d.Id == Cutting && d.Name == "Cutting"));
    }

    [Fact]
    public async Task Preview_clears_the_old_sections_line_with_a_note_and_saves_nothing()
    {
        await using var db = await SeedAsync();
        var plan = Assert.Single(await new EmployeeTransferService(db, new Catalog()).PreviewAsync(Move("E1") with { SectionId = CuttingA }));

        Assert.Null(plan.Error);
        Assert.Contains("Line-01", plan.Note);
        Assert.Null(plan.To!.WorkLocation);
        Assert.Equal("Line-01", plan.From!.WorkLocation);
        Assert.Equal(0, await db.EmployeeTransfers.CountAsync());
    }

    [Fact]
    public async Task One_employee_who_cant_move_stops_the_whole_batch()
    {
        await using var db = await SeedAsync();
        var service = new EmployeeTransferService(db, new Catalog());
        var request = Move("E1", "E2", "GONE", "NOBODY") with { SectionId = CuttingA };

        var plans = await service.PreviewAsync(request);
        Assert.Equal([null, null, true, true], plans.Select(p => p.Error is null ? (bool?)null : true));
        await Assert.ThrowsAsync<BusinessRuleException>(() => service.TransferAsync(request));
        Assert.Equal(0, await db.EmployeeTransfers.CountAsync());

        Assert.Equal(2, (await service.TransferAsync(request with { EmployeeCodes = ["E1", "e1", "E2"] })).Count);
        // Sending the same move again must not add a second record.
        await Assert.ThrowsAsync<BusinessRuleException>(() => service.TransferAsync(request with { EmployeeCodes = ["E1"] }));
        Assert.Equal(2, await db.EmployeeTransfers.CountAsync());
    }

    [Fact]
    public async Task Invalid_choices_are_refused()
    {
        await using var db = await SeedAsync();
        var service = new EmployeeTransferService(db, new Catalog());
        async Task<string?> ErrorOf(TransferEmployeesRequest r) => (await service.PreviewAsync(r)).Single().Error;

        Assert.Contains("current placement", await ErrorOf(Move("E1")));
        Assert.Contains("doesn't belong", await ErrorOf(Move("E1") with { DesignationId = Cutter }));
        Assert.Contains("no line", await ErrorOf(Move("E1") with { WorkLocation = "Table-01" }));
        Assert.Contains("own supervisor", await ErrorOf(Move("E1") with { SupervisorCode = "E1" }));
        Assert.Contains("later effective date", await ErrorOf(Move("E1") with { WorkLocation = "", EffectiveDate = Joined }));

        await Assert.ThrowsAsync<BusinessRuleException>(() => service.PreviewAsync(Move("E1") with { SectionId = CuttingA, EffectiveDate = Today.AddDays(1) }));
        await Assert.ThrowsAsync<BusinessRuleException>(() => service.PreviewAsync(Move("E1") with { SectionId = OtherCompanySection }));
        await Assert.ThrowsAsync<BusinessRuleException>(() => service.TransferAsync(Move("E1") with { SectionId = CuttingA, Reason = " " }));
    }

    [Fact]
    public async Task List_and_summary_filter_by_side_change_and_search()
    {
        await using var db = await SeedAsync();
        var service = new EmployeeTransferService(db, new Catalog());
        await service.TransferAsync(Move("E1") with { SectionId = CuttingA });
        await service.TransferAsync(Move("E2") with { WorkLocation = "" });

        var read = new EmployeeReadService(db);
        async Task<string> Codes(EmployeeTransferListQuery q) =>
            string.Join(",", (await read.ListTransfersAsync(q)).Data.Select(x => x.EmployeeCode).Order());

        Assert.Equal("E1,E2", await Codes(new()));
        Assert.Equal("E1", await Codes(new() { DepartmentId = Cutting, Direction = "to" }));
        Assert.Equal("", await Codes(new() { DepartmentId = Cutting, Direction = "from" }));
        Assert.Equal("E1,E2", await Codes(new() { DepartmentId = Sewing }));
        // Both filters must match the same side: E1 left Sewing and arrived as a Cutting operator.
        Assert.Equal("", await Codes(new() { DepartmentId = Sewing, DesignationId = CuttingOperator }));
        Assert.Equal("E1", await Codes(new() { Change = "department" }));
        Assert.Equal("E1,E2", await Codes(new() { Change = "line" }));
        Assert.Equal("E2", await Codes(new() { Search = "e2" }));

        Assert.Equal(new EmployeeTransferSummaryDto(2, 2, 2, 1, 1), await read.TransferSummaryAsync(new()));
    }
}
