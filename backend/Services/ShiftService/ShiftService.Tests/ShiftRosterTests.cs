using Microsoft.EntityFrameworkCore;
using ShiftService.Application.Features.Shifts;
using ShiftService.Domain.Entities;
using ShiftService.Infrastructure.Persistence;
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
}
