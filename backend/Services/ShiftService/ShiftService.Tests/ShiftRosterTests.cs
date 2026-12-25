using Microsoft.EntityFrameworkCore;
using ShiftService.Application.Common.Interfaces;
using ShiftService.Application.Features.Shifts;
using ShiftService.Application.Features.Shifts.Commands;
using ShiftService.Application.Features.Shifts.Queries;
using ShiftService.Domain.Entities;
using ShiftService.Infrastructure.Persistence;
using ShiftService.Infrastructure.Services;
using Xunit;

namespace ShiftService.Tests;

public class ShiftRosterTests
{
    private static readonly Guid Company = Guid.NewGuid();
    private static readonly Guid Emp = Guid.NewGuid();
    private static readonly Guid Day = Guid.NewGuid();
    private static readonly Guid Night = Guid.NewGuid();
    private static readonly Guid General = Guid.NewGuid();
    private static readonly DateTime Mon = new(2026, 12, 14);

    private static ShiftDbContext NewDb(string name) =>
        new(new DbContextOptionsBuilder<ShiftDbContext>().UseInMemoryDatabase(name).Options);

    private static async Task<string> SeedAsync()
    {
        var name = Guid.NewGuid().ToString();
        await using var db = NewDb(name);
        db.Shifts.AddRange(
            new Shift { Id = General, CompanyId = Company, ShiftName = "General", StartTime = new(8, 0, 0), EndTime = new(17, 0, 0), IsDefault = true },
            new Shift { Id = Day, CompanyId = Company, ShiftName = "Day", StartTime = new(7, 0, 0), EndTime = new(15, 0, 0) },
            new Shift { Id = Night, CompanyId = Company, ShiftName = "Night", StartTime = new(22, 0, 0), EndTime = new(6, 0, 0), IsCrossDay = true });
        db.EmployeeShiftAssignments.Add(new EmployeeShiftAssignment
        {
            Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = Emp, ShiftId = Day, EffectiveFrom = Mon.AddDays(2), IsCurrent = true,
        });
        await db.SaveChangesAsync();
        return name;
    }

    [Fact]
    public async Task Shift_list_keeps_the_saved_order_and_new_shifts_go_last()
    {
        var name = await SeedAsync();
        await using var db = NewDb(name);
        var other = new Shift { Id = Guid.NewGuid(), CompanyId = Guid.NewGuid(), ShiftName = "Other company" };
        db.Shifts.Add(other);
        await db.SaveChangesAsync();
        async Task<string> ListAsync() =>
            string.Join(",", (await new GetShiftsByCompanyQueryHandler(db).Handle(new GetShiftsByCompanyQuery(Company), default)).Select(s => s.ShiftName));
        Task Reorder(params Guid[] ids) => new ReorderShiftsCommandHandler(db).Handle(new ReorderShiftsCommand(Company, ids), default);

        Assert.Equal("Day,General,Night", await ListAsync()); // never moved: by name

        await Reorder(Night, Day, General);
        Assert.Equal("Night,Day,General", await ListAsync());

        await new CreateShiftCommandHandler(db).Handle(new CreateShiftCommand(Company, "Added", "Day",
            ShiftService.Domain.Enums.ShiftCategory.Day, new(6, 0, 0), new(14, 0, 0), false, false, false), default);
        Assert.Equal("Night,Day,General,Added", await ListAsync());

        await Reorder(General); // the others keep their order after it
        Assert.Equal("General,Night,Day,Added", await ListAsync());

        await Assert.ThrowsAsync<ArgumentException>(() => Reorder(General, other.Id));
        Assert.Equal(0, other.SortOrder);
    }

    [Fact]
    public async Task Roster_shows_temporary_then_regular_then_default_and_save_changes_days()
    {
        var name = await SeedAsync();
        await using (var db = NewDb(name))
        {
            var result = await new ShiftRosterHandlers(db).Handle(new SaveShiftRosterCommand(new SaveShiftRosterRequest(Company,
                [new ShiftRosterChange(Emp, Mon.AddDays(3), Night), new ShiftRosterChange(Emp, Mon, null)], "Line 4 night"), null), default);
            Assert.Equal(1, result.Created);
            Assert.Equal(1, result.Unchanged); // Monday had no temporary shift to remove
        }

        await using (var db = NewDb(name))
        {
            var roster = await new ShiftRosterHandlers(db).Handle(new GetShiftRosterQuery(new GetShiftRosterRequest(Company, Mon, Mon.AddDays(4), [Emp])), default);
            var days = Assert.Single(roster.Employees).Days;
            Assert.Equal(5, days.Count);
            Assert.Equal(("Default", General), (days[0].Source, days[0].ShiftId!.Value)); // before the regular shift starts
            Assert.Equal(("Regular", Day), (days[2].Source, days[2].ShiftId!.Value));
            Assert.Equal(("Temporary", Night), (days[3].Source, days[3].ShiftId!.Value));
            Assert.Equal("Line 4 night", days[3].Reason);
        }

        await using (var db = NewDb(name))
        {
            // Back to regular removes the temporary shift.
            var result = await new ShiftRosterHandlers(db).Handle(new SaveShiftRosterCommand(new SaveShiftRosterRequest(Company,
                [new ShiftRosterChange(Emp, Mon.AddDays(3), null)], null), null), default);
            Assert.Equal(1, result.Removed);
            Assert.Empty(db.TemporaryShiftAssignments);
        }
    }

    [Fact]
    public async Task Save_rejects_a_shift_from_another_company()
    {
        var name = await SeedAsync();
        await using var db = NewDb(name);
        await Assert.ThrowsAsync<ShiftRosterValidationException>(() => new ShiftRosterHandlers(db).Handle(
            new SaveShiftRosterCommand(new SaveShiftRosterRequest(Company, [new ShiftRosterChange(Emp, Mon, Guid.NewGuid())], null), null), default));
    }

    private static async Task<AssignPermanentShiftResult> PermanentAsync(string name, Guid shift, DateTime from, bool removeTemporary, params Guid[] employees)
    {
        await using var db = NewDb(name);
        return await new ShiftRosterHandlers(db).Handle(
            new AssignPermanentShiftCommand(new AssignPermanentShiftRequest(Company, employees, shift, from, removeTemporary), null), default);
    }

    private static async Task<List<string?>> SourcesAsync(string name, DateTime from, int days, Guid employee)
    {
        await using var db = NewDb(name);
        var roster = await new ShiftRosterHandlers(db).Handle(
            new GetShiftRosterQuery(new GetShiftRosterRequest(Company, from, from.AddDays(days - 1), [employee])), default);
        return Assert.Single(roster.Employees).Days.Select(d => d.ShiftName).ToList();
    }

    [Fact]
    public async Task Permanent_shift_has_no_end_and_keeps_the_old_shift_before_it()
    {
        var name = await SeedAsync(); // Day shift from Wednesday
        var second = Guid.NewGuid();
        var start = Mon.AddDays(4);

        var result = await PermanentAsync(name, Night, start, false, Emp, second, Emp);

        Assert.Equal((2, 0), (result.Assigned, result.Unchanged));
        Assert.Equal(["General", "General", "Day", "Day", "Night", "Night"], await SourcesAsync(name, Mon, 6, Emp));
        Assert.Equal(["General", "Night"], await SourcesAsync(name, start.AddDays(-1), 2, second));
        Assert.Equal(["Night"], await SourcesAsync(name, start.AddYears(10), 1, Emp));

        // Attendance resolves the same shifts, one employee at a time and in bulk.
        await using var db = NewDb(name);
        var selection = new ShiftSelectionService(db);
        var evaluation = new ShiftEvaluationService(db, selection, new NoCalendar());
        foreach (var (day, shift) in new[] { (Mon, "General"), (start.AddDays(-1), "Day"), (start, "Night"), (start.AddYears(10), "Night") })
        {
            Assert.Equal(shift, (await selection.GetApplicableShiftAsync(Company, Emp, day))!.ShiftName);
            Assert.Equal(shift, Assert.Single(await evaluation.EvaluateManyAsync(Company, [Emp], day)).ShiftName);
        }

        Assert.Equal(2, await db.EmployeeShiftAssignments.CountAsync(a => a.IsCurrent && a.EffectiveTo == null));
        Assert.Equal((0, 2), await PermanentAsync(name, Night, start.AddDays(3), false, Emp, second) is var again ? (again.Assigned, again.Unchanged) : default);
    }

    [Fact]
    public async Task Permanent_shift_can_start_before_the_one_it_replaces()
    {
        var name = await SeedAsync();
        await PermanentAsync(name, Night, Mon, false, Emp);
        Assert.Equal(["General", "Night", "Night", "Night", "Night"], await SourcesAsync(name, Mon.AddDays(-1), 5, Emp));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Permanent_shift_keeps_or_removes_later_temporary_shifts(bool remove)
    {
        var name = await SeedAsync();
        await using (var db = NewDb(name))
            await new ShiftRosterHandlers(db).Handle(new SaveShiftRosterCommand(new SaveShiftRosterRequest(Company,
                [new ShiftRosterChange(Emp, Mon, General), new ShiftRosterChange(Emp, Mon.AddDays(3), General)], null), null), default);

        var result = await PermanentAsync(name, Night, Mon.AddDays(1), remove, Emp);

        Assert.Equal(1, result.TemporaryDays); // Monday's is before the start date and never touched
        Assert.Equal(["General", "Night", "Night", remove ? "Night" : "General", "Night"], await SourcesAsync(name, Mon, 5, Emp));
    }

    [Fact]
    public async Task Permanent_shift_rejects_no_employees_or_an_unknown_shift()
    {
        var name = await SeedAsync();
        await Assert.ThrowsAsync<ShiftRosterValidationException>(() => PermanentAsync(name, Night, Mon, false));
        await Assert.ThrowsAsync<ShiftRosterValidationException>(() => PermanentAsync(name, Guid.NewGuid(), Mon, false, Emp));
    }

    private sealed class NoCalendar : ILeaveCalendarProvider
    {
        public Task<bool> IsWeeklyOffAsync(Guid companyId, DateTime date, CancellationToken cancellationToken = default) => Task.FromResult(false);
        public Task<bool> IsHolidayAsync(Guid companyId, DateTime date, CancellationToken cancellationToken = default) => Task.FromResult(false);
    }
}
