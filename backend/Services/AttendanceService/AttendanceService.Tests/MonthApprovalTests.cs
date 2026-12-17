using AttendanceService.Application.Features.Attendance.Commands;
using AttendanceService.Application.Features.Attendance.Queries;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using AttendanceService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace AttendanceService.Tests;

public class MonthApprovalTests
{
    private static readonly Guid Company = Guid.NewGuid();
    private static readonly Guid OtherCompany = Guid.NewGuid();

    private static AttendanceDbContext NewDb(string name) =>
        new(new DbContextOptionsBuilder<AttendanceDbContext>().UseInMemoryDatabase(name).Options);

    private static DailyAttendance Row(Guid company, DateTime day, bool approved = false, bool locked = false) => new()
    {
        Id = Guid.NewGuid(), CompanyId = company, EmployeeId = Guid.NewGuid(), EmployeeID = "E1", PunchNumber = 1,
        AttendanceDate = day, Status = AttendanceStatus.Present, IsApproved = approved, IsPayrollLocked = locked,
    };

    private static async Task<string> SeedAsync(int octoberRows)
    {
        var name = Guid.NewGuid().ToString();
        await using var db = NewDb(name);
        for (var i = 0; i < octoberRows; i++) db.DailyAttendances.Add(Row(Company, new DateTime(2026, 10, 1 + i % 31)));
        db.DailyAttendances.Add(Row(Company, new DateTime(2026, 9, 30)));      // previous month
        db.DailyAttendances.Add(Row(Company, new DateTime(2026, 11, 1)));      // next month
        db.DailyAttendances.Add(Row(OtherCompany, new DateTime(2026, 10, 5))); // other company
        await db.SaveChangesAsync();
        return name;
    }

    [Fact]
    public async Task Approve_month_approves_only_that_company_and_month_across_batches()
    {
        var rows = MonthApprovalHandlers.BatchSize + 5; // forces more than one batch
        var name = await SeedAsync(rows);
        var admin = Guid.NewGuid();

        await using (var db = NewDb(name))
        {
            var result = await new MonthApprovalHandlers(db).Handle(
                new ApproveAttendanceMonthCommand(Company, 2026, 10) { ApprovedBy = admin }, default);

            Assert.Equal(rows, result.Changed);
            Assert.True(result.Status.IsFullyApproved);
            Assert.Equal(rows, result.Status.Approved);
        }

        await using (var db = NewDb(name))
        {
            var october = await db.DailyAttendances.Where(a => a.CompanyId == Company && a.AttendanceDate.Month == 10).ToListAsync();
            Assert.All(october, a => { Assert.True(a.IsApproved); Assert.Equal(admin, a.ApprovedBy); Assert.NotNull(a.ApprovedAt); });
            Assert.Equal(3, await db.DailyAttendances.CountAsync(a => !a.IsApproved)); // Sept, Nov and the other company untouched
            Assert.True(await db.AttendanceRecordHistory.AnyAsync()); // approval is kept in the record history
        }
    }

    [Fact]
    public async Task Payroll_sees_the_month_as_approved_after_approve_month()
    {
        var name = await SeedAsync(10);
        await using var db = NewDb(name);
        var payrollCheck = new IsMonthlyAttendanceApprovedQuery(Company, 2026, 10);

        Assert.False(await new PayrollMonthlyAttendanceQueryHandlers(db, null!).Handle(payrollCheck, default));
        await new MonthApprovalHandlers(db).Handle(new ApproveAttendanceMonthCommand(Company, 2026, 10), default);
        Assert.True(await new PayrollMonthlyAttendanceQueryHandlers(db, null!).Handle(payrollCheck, default));
    }

    [Fact]
    public async Task Revoke_keeps_payroll_locked_days_approved()
    {
        var name = Guid.NewGuid().ToString();
        await using (var db = NewDb(name))
        {
            db.DailyAttendances.Add(Row(Company, new DateTime(2026, 10, 1), approved: true));
            db.DailyAttendances.Add(Row(Company, new DateTime(2026, 10, 2), approved: true, locked: true));
            await db.SaveChangesAsync();
        }

        await using (var db = NewDb(name))
        {
            var result = await new MonthApprovalHandlers(db).Handle(new RevokeAttendanceMonthApprovalCommand(Company, 2026, 10), default);
            Assert.Equal(1, result.Changed);
            Assert.Equal(1, result.Status.Approved);
            Assert.Equal(1, result.Status.PayrollLocked);
            Assert.False(result.Status.IsFullyApproved);
        }
    }

    [Fact]
    public async Task Empty_month_is_not_approved()
    {
        await using var db = NewDb(Guid.NewGuid().ToString());
        var status = await new MonthApprovalHandlers(db).Handle(new GetMonthApprovalStatusQuery(Company, 2026, 10), default);
        Assert.Equal(0, status.Total);
        Assert.False(status.IsFullyApproved);
    }
}
