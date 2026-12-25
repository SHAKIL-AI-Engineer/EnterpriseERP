using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Application.Features.Attendance.Commands;
using AttendanceService.Application.Features.Attendance.Queries;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using AttendanceService.Infrastructure.Persistence;
using AttendanceService.Infrastructure.Persistence.HrRead;
using AttendanceService.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace AttendanceService.Tests;

/// <summary>Who the daily process and the daily report cover. In-memory data only.</summary>
public class DailyProcessTests
{
    private static readonly Guid Company = Guid.NewGuid();
    private static readonly DateTime Dec1 = new(2026, 12, 1);

    private readonly string name = Guid.NewGuid().ToString();
    private readonly List<PunchRecordRow> punches = [];
    private readonly Punches reader;
    private readonly Shifts shifts = new();

    public DailyProcessTests() => reader = new Punches(punches);

    private AttendanceDbContext Db() => new(new DbContextOptionsBuilder<AttendanceDbContext>().UseInMemoryDatabase(name).Options);
    private HrReadDbContext Hr() => new(new DbContextOptionsBuilder<HrReadDbContext>().UseInMemoryDatabase(name + "-hr").Options);

    private DailyAttendanceProcessOrchestrator Orchestrator(AttendanceDbContext db, HrReadDbContext hr) =>
        new(db, shifts, new AttendanceProcessingService(), reader, new HrEmployeeDirectory(hr), new PunchCompany());

    private Guid Hire(string code, int punch, DateTime joined, string status = "Active", DateTime? lastDay = null, string separation = "Approved")
    {
        using var hr = Hr();
        var id = Guid.NewGuid();
        hr.Employees.Add(new HrEmployeeEntity { Id = id, CompanyId = Company, EmployeeID = code, PunchNumber = punch, FullName = code, JoinDate = joined, Status = status });
        if (lastDay is { } last)
            hr.EmployeeSeparations.Add(new HrEmployeeSeparationEntity { Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = id, LastWorkingDate = last, Status = separation });
        hr.SaveChanges();
        return id;
    }

    private void Punch(int number, DateTime time) => punches.Add(new PunchRecordRow(Guid.NewGuid(), 1, number, "D1", time));

    private async Task<ProcessRangeResult> ProcessAsync(DateTime from, DateTime to, params string[] ids)
    {
        await using var db = Db();
        await using var hr = Hr();
        return await new ProcessDailyAttendanceRangeHandler(Orchestrator(db, hr), db)
            .Handle(new ProcessDailyAttendanceRangeCommand(Company, from, to, ids), default);
    }

    private async Task<string[]> DaysAsync(Guid employee)
    {
        await using var db = Db();
        return await db.DailyAttendances.Where(a => a.EmployeeId == employee).OrderBy(a => a.AttendanceDate)
            .Select(a => a.AttendanceDate.Day.ToString()).ToArrayAsync();
    }

    [Fact]
    public async Task Processes_from_the_joining_date_to_the_separation_date()
    {
        var whole = Hire("A", 1, Dec1.AddYears(-1));
        var joiner = Hire("B", 2, Dec1.AddDays(2));
        var leaver = Hire("C", 3, Dec1.AddYears(-1), "Resigned", Dec1.AddDays(1));
        var longGone = Hire("D", 4, Dec1.AddYears(-3), "Resigned", Dec1.AddYears(-1));

        var result = await ProcessAsync(Dec1, Dec1.AddDays(3));

        Assert.Empty(result.Errors);
        Assert.Equal(["1", "2", "3", "4"], await DaysAsync(whole));
        Assert.Equal(["3", "4"], await DaysAsync(joiner));
        Assert.Equal(["1", "2"], await DaysAsync(leaver));
        Assert.Empty(await DaysAsync(longGone));
        Assert.Equal(8, result.RecordsProcessed);
    }

    [Theory]
    [InlineData("Inactive", null, "Approved", false)]   // left, last day unknown
    [InlineData("DidNotJoin", "2026-12-20", "Approved", false)]
    [InlineData("Active", "2026-11-20", "Pending", true)] // a request that was not approved ends nothing
    [InlineData("Active", "2026-11-20", "Completed", false)]
    [InlineData("On Leave", null, "Approved", true)]
    [InlineData("Probation", null, "Approved", true)]
    public async Task Status_and_separation_decide_who_is_employed(string status, string? lastDay, string separation, bool processed)
    {
        var employee = Hire("A", 1, Dec1.AddYears(-1), status, lastDay is null ? null : DateTime.Parse(lastDay), separation);

        await ProcessAsync(Dec1, Dec1);

        Assert.Equal(processed ? 1 : 0, (await DaysAsync(employee)).Length);
    }

    [Fact]
    public async Task A_separation_before_a_rejoin_is_ignored()
    {
        var employee = Hire("A", 1, Dec1.AddDays(-10), "Active", Dec1.AddYears(-1));
        await ProcessAsync(Dec1, Dec1);
        Assert.Single(await DaysAsync(employee));
    }

    [Fact]
    public async Task Employee_filter_applies_and_only_an_unknown_id_is_an_error()
    {
        var a = Hire("KNT-1", 12, Dec1.AddYears(-1));
        var b = Hire("KNT-2", 13, Dec1.AddYears(-1));
        Hire("KNT-3", 14, Dec1.AddYears(-2), "Resigned", Dec1.AddYears(-1));

        await ProcessAsync(Dec1, Dec1, " emp-0012 ");
        Assert.Single(await DaysAsync(a));
        Assert.Empty(await DaysAsync(b));

        var left = await ProcessAsync(Dec1, Dec1, "KNT-3");
        Assert.Empty(left.Errors);
        Assert.Equal(0, left.RecordsProcessed);

        Assert.Single((await ProcessAsync(Dec1, Dec1, "NOBODY")).Errors);
    }

    [Fact]
    public async Task A_range_reads_punches_once_and_gives_the_same_rows_as_day_by_day()
    {
        var day = Hire("A", 1, Dec1.AddYears(-1));
        var night = Hire("B", 2, Dec1.AddYears(-1));
        shifts.Night.Add(night);
        for (var d = 0; d < 5; d++)
        {
            Punch(1, Dec1.AddDays(d).AddHours(8.9));
            Punch(1, Dec1.AddDays(d).AddHours(18.2));
            Punch(2, Dec1.AddDays(d).AddHours(16.9));
            Punch(2, Dec1.AddDays(d + 1).AddHours(8.1));
        }

        await ProcessAsync(Dec1, Dec1.AddDays(4));
        Assert.Equal(1, reader.Reads);
        var range = await RowsAsync();
        Assert.Equal(10, range.Count);
        Assert.All(range, r => Assert.Contains("present", r.ToLowerInvariant()));

        // The same days one at a time change nothing.
        for (var d = 0; d < 5; d++)
        {
            await using var db = Db();
            await using var hr = Hr();
            var again = await Orchestrator(db, hr).ProcessDayAsync(Company, Dec1.AddDays(d));
            Assert.Equal((0, 0), (again.CreatedCount, again.UpdatedCount));
        }

        Assert.Equal(range, await RowsAsync());
    }

    private async Task<List<string>> RowsAsync()
    {
        await using var db = Db();
        return (await db.DailyAttendances.AsNoTracking().ToListAsync())
            .Select(a => $"{a.EmployeeID} {a.AttendanceDate:dd} {a.InTime:dd HH:mm} {a.OutTime:dd HH:mm} {a.Status}").Order().ToList();
    }

    [Fact]
    public async Task Daily_report_and_summary_show_active_employees_only()
    {
        var active = Hire("A", 1, Dec1.AddYears(-1));
        var left = Hire("B", 2, Dec1.AddYears(-1), "Resigned", Dec1.AddDays(5));
        await ProcessAsync(Dec1, Dec1);
        Assert.Single(await DaysAsync(left)); // the attendance is kept, only the report leaves it out

        await using var db = Db();
        await using var hr = Hr();
        var query = new AttendanceEmployeeQuery(hr);
        var filter = new AttendanceFilterDto(Company, Dec1, Dec1);

        var rows = await new GetDailyReportQueryHandler(db, query, new HrEmployeeDirectory(hr), shifts).Handle(new GetDailyReportQuery(filter), default);
        Assert.Equal("A", Assert.Single(rows).EmployeeId);

        var summary = await new GetDailySummaryReportQueryHandler(db, query).Handle(new GetDailySummaryReportQuery(filter), default);
        Assert.Equal(1, summary.OverallSummary.TotalHeadcount);
        Assert.NotEqual(active, left);
    }

    [Theory]
    [InlineData("Active", new[] { "A" })]
    [InlineData("Resigned", new[] { "B" })]
    [InlineData(null, new[] { "A", "B" })]
    public async Task Job_card_list_follows_the_status_filter(string? status, string[] expected)
    {
        Hire("A", 1, Dec1.AddYears(-1));
        Hire("B", 2, Dec1.AddYears(-1), "Resigned", Dec1);
        await using var hr = Hr();
        await using var db = Db();

        var roster = await new GetJobCardRosterQueryHandler(db, new AttendanceEmployeeQuery(hr))
            .Handle(new GetJobCardRosterQuery(new AttendanceFilterDto(Company, Dec1, Dec1, EmployeeStatus: status), 1, 10), default);

        Assert.Equal(expected, roster.Items.Select(i => i.EmployeeId));
        Assert.Equal(expected.Length, roster.TotalCount);
    }

    [Fact]
    public async Task Job_card_list_follows_the_line_group_and_shift_filters()
    {
        var a = Hire("A", 1, Dec1.AddYears(-1));
        var b = Hire("B", 2, Dec1.AddYears(-1));
        Guid worker = Guid.NewGuid(), staff = Guid.NewGuid(), day = Guid.NewGuid(), night = Guid.NewGuid();
        await using var db = Db();
        await using var hr = Hr();
        hr.EmployeeJobInfos.AddRange(
            new HrEmployeeJobInfoEntity { Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = a, IsCurrent = true, GroupId = worker, WorkLocation = "Line 1" },
            new HrEmployeeJobInfoEntity { Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = b, IsCurrent = true, GroupId = staff, WorkLocation = "Line 2" });
        await hr.SaveChangesAsync();
        DailyAttendance Row(Guid employee, DateTime date, Guid shift) =>
            new() { Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = employee, EmployeeID = "x", AttendanceDate = date, ShiftId = shift };
        db.DailyAttendances.AddRange(Row(a, Dec1, day), Row(a, Dec1.AddDays(1), night), Row(b, Dec1, day), Row(b, Dec1.AddDays(5), night));
        await db.SaveChangesAsync();

        async Task<string> ListAsync(AttendanceFilterDto filter) =>
            string.Join(",", (await new GetJobCardRosterQueryHandler(db, new AttendanceEmployeeQuery(hr))
                .Handle(new GetJobCardRosterQuery(filter, 1, 10), default)).Items.Select(i => i.EmployeeId));

        var period = new AttendanceFilterDto(Company, Dec1, Dec1.AddDays(2));
        Assert.Equal("A,B", await ListAsync(period));
        Assert.Equal("A", await ListAsync(period with { GroupId = worker }));
        Assert.Equal("B", await ListAsync(period with { LineName = "Line 2" }));
        Assert.Equal("A,B", await ListAsync(period with { ShiftId = day }));
        Assert.Equal("A", await ListAsync(period with { ShiftId = night })); // B's night is after the period
        Assert.Equal("", await ListAsync(period with { ShiftId = Guid.NewGuid() }));
    }

    [Theory]
    [InlineData(true, "Grade 4")]  // the employee's own grade
    [InlineData(false, "Grade 3")] // else the designation's
    public async Task Job_card_shows_the_joining_date_and_grade(bool ownGrade, string expected)
    {
        var id = Hire("A", 1, new DateTime(2024, 3, 5));
        Guid three = Guid.NewGuid(), four = Guid.NewGuid(), operatorId = Guid.NewGuid();
        await using var db = Db();
        await using var hr = Hr();
        hr.Grades.AddRange(new HrGradeEntity { Id = three, Name = "Grade 3" }, new HrGradeEntity { Id = four, Name = "Grade 4" });
        hr.Designations.Add(new HrDesignationEntity { Id = operatorId, Name = "Operator", GradeId = three });
        hr.EmployeeJobInfos.Add(new HrEmployeeJobInfoEntity
        {
            Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = id, IsCurrent = true, DesignationId = operatorId, GradeId = ownGrade ? four : null,
        });
        await hr.SaveChangesAsync();

        var card = await new GetJobCardQueryHandler(db, new AttendanceEmployeeQuery(hr), new HrEmployeeDirectory(hr), shifts)
            .Handle(new GetJobCardQuery(new AttendanceFilterDto(Company, Dec1, Dec1), null, "A"), default);

        Assert.Equal(("2024-03-05", expected), (card!.Employee.JoiningDate, card.Employee.Grade));
    }

    [Theory]
    [InlineData(null, false, "A,B")]
    [InlineData("InTime", false, "A")]
    [InlineData("OutTime", false, "B")]
    [InlineData(null, true, "B")]
    [InlineData("InTime", true, "")]
    public async Task Missing_punches_follow_the_type_and_group_filters(string? type, bool byGroup, string expected)
    {
        var a = Hire("A", 1, Dec1.AddYears(-1));
        var b = Hire("B", 2, Dec1.AddYears(-1));
        var c = Hire("C", 3, Dec1.AddYears(-1));
        var group = Guid.NewGuid();
        await using var db = Db();
        await using var hr = Hr();
        hr.EmployeeJobInfos.AddRange(new[] { b, c }.Select(id =>
            new HrEmployeeJobInfoEntity { Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = id, IsCurrent = true, GroupId = group }));
        await hr.SaveChangesAsync();
        DailyAttendance Row(Guid id, string code, DateTime? inTime, DateTime? outTime) =>
            new() { Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = id, EmployeeID = code, AttendanceDate = Dec1, InTime = inTime, OutTime = outTime };
        db.DailyAttendances.AddRange(
            Row(a, "A", null, Dec1.AddHours(17)),
            Row(b, "B", Dec1.AddHours(8), null),
            Row(c, "C", Dec1.AddHours(8), Dec1.AddHours(17)));
        await db.SaveChangesAsync();

        var report = await new GetMissingEntriesQueryHandler(db, new AttendanceEmployeeQuery(hr))
            .Handle(new GetMissingEntriesQuery(new AttendanceFilterDto(Company, Dec1, Dec1, GroupId: byGroup ? group : null), type), default);

        Assert.Equal(expected, string.Join(",", report.Entries.Select(e => e.EmployeeId).Order()));
        Assert.Equal(report.Entries.Count, report.Summary.TotalMissing);
    }

    [Fact]
    public void Punch_index_finds_both_ends_of_a_window()
    {
        var index = new PunchIndex(new[] { 9, 8, 10, 12, 10 }.Select(h => new PunchRecordRow(Guid.NewGuid(), 1, 7, "D", Dec1.AddHours(h))));
        Assert.Equal([9, 10, 10], index.Between(7, Dec1.AddHours(9), Dec1.AddHours(10)).ToArray().Select(p => p.PunchTime.Hour));
        Assert.Equal(0, index.Between(7, Dec1.AddHours(13), Dec1.AddHours(20)).Length);
        Assert.Equal(0, index.Between(8, Dec1, Dec1.AddDays(1)).Length);
    }

    private sealed class PunchCompany : IPunchCompanyIdResolver
    {
        public int? Resolve(Guid companyId) => 1;
    }

    private sealed class Punches(List<PunchRecordRow> rows) : IPunchRecordReader
    {
        public int Reads { get; private set; }

        public Task<IReadOnlyList<PunchRecordRow>> GetForCompanyAndDateAsync(int company, DateTime date, CancellationToken ct = default) =>
            GetForCompanyAndRangeAsync(company, date, date.AddDays(1), ct);

        public Task<IReadOnlyList<PunchRecordRow>> GetForCompanyAndRangeAsync(int company, DateTime from, DateTime to, CancellationToken ct = default)
        {
            Reads++;
            return Task.FromResult<IReadOnlyList<PunchRecordRow>>(rows.Where(p => p.PunchTime >= from && p.PunchTime < to).ToList());
        }
    }

    private sealed class Shifts : IShiftServiceClient
    {
        public HashSet<Guid> Night { get; } = [];

        public Task<ShiftEvaluationDto?> GetShiftEvaluationAsync(Guid companyId, Guid employeeId, DateTime date, CancellationToken ct = default) =>
            Task.FromResult<ShiftEvaluationDto?>(Evaluate(companyId, employeeId, date));

        public Task<IReadOnlyList<ShiftEvaluationDto>> GetShiftEvaluationsAsync(Guid companyId, IReadOnlyCollection<Guid> ids, DateTime date, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<ShiftEvaluationDto>>(ids.Select(id => Evaluate(companyId, id, date)).ToList());

        public Task<IReadOnlyDictionary<Guid, ShiftDto>> GetShiftsAsync(Guid companyId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyDictionary<Guid, ShiftDto>>(new Dictionary<Guid, ShiftDto>());

        private ShiftEvaluationDto Evaluate(Guid companyId, Guid id, DateTime date)
        {
            var day = ShiftEvaluationFallback.Create(companyId, id, date);
            return Night.Contains(id)
                ? day with
                {
                    ShiftName = "Night", ShiftCategory = "Night", IsCrossDay = true,
                    ShiftStart = date.AddHours(17), ShiftEnd = date.AddHours(32),
                    PunchWindowStart = date.AddHours(16), PunchWindowEnd = date.AddHours(40),
                }
                : day;
        }
    }
}
