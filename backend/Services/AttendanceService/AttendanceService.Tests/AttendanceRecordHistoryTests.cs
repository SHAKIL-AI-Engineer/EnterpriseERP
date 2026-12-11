using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using AttendanceService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace AttendanceService.Tests;

public class AttendanceRecordHistoryTests
{
    private static AttendanceDbContext NewDb(string name) =>
        new(new DbContextOptionsBuilder<AttendanceDbContext>().UseInMemoryDatabase(name).Options);

    [Fact]
    public async Task Every_correction_keeps_the_original_values()
    {
        var name = Guid.NewGuid().ToString();
        var day = new DateTime(2026, 11, 7);
        var id = Guid.NewGuid();
        await using (var db = NewDb(name))
        {
            db.DailyAttendances.Add(new DailyAttendance
            {
                Id = id, CompanyId = Guid.NewGuid(), EmployeeId = Guid.NewGuid(), EmployeeID = "E001", PunchNumber = 1, AttendanceDate = day,
                InTime = day.AddHours(8), OutTime = day.AddHours(21), Status = AttendanceStatus.Present, OvertimeMinutes = 300,
            });
            await db.SaveChangesAsync();
            Assert.Empty(db.AttendanceRecordHistory); // creating the record is not a correction
        }

        await using (var db = NewDb(name))
        {
            var a = await db.DailyAttendances.SingleAsync(x => x.Id == id);
            a.OutTime = day.AddHours(19);
            a.OvertimeMinutes = 120;
            a.IsManualAdjusted = true;
            a.Remarks = "Out punch corrected from gate register";
            await db.SaveChangesAsync();

            a.Remarks = a.Remarks; // no real change
            await db.SaveChangesAsync();
        }

        await using (var db = NewDb(name))
        {
            var h = Assert.Single(await db.AttendanceRecordHistory.ToListAsync());
            Assert.Equal("Updated", h.ChangeType);
            Assert.Equal(id, h.DailyAttendanceId);
            Assert.Contains("OutTime", h.ChangedFields);
            Assert.Contains("OvertimeMinutes", h.ChangedFields);
            Assert.Contains("300", h.BeforeJson);
            Assert.Contains("120", h.AfterJson);
            Assert.Equal("Out punch corrected from gate register", h.Reason);
        }
    }

    [Fact]
    public async Task Deleting_a_record_keeps_a_full_snapshot()
    {
        var name = Guid.NewGuid().ToString();
        var day = new DateTime(2026, 11, 8);
        await using var db = NewDb(name);
        var a = new DailyAttendance
        {
            Id = Guid.NewGuid(), CompanyId = Guid.NewGuid(), EmployeeId = Guid.NewGuid(), EmployeeID = "E002", PunchNumber = 2,
            AttendanceDate = day, InTime = day.AddHours(8), Status = AttendanceStatus.MissingPunch,
        };
        db.DailyAttendances.Add(a);
        await db.SaveChangesAsync();
        db.DailyAttendances.Remove(a);
        await db.SaveChangesAsync();
        var h = Assert.Single(await db.AttendanceRecordHistory.ToListAsync());
        Assert.Equal("Deleted", h.ChangeType);
        Assert.Contains("InTime", h.BeforeJson);
    }
}
