using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Application.Features.Attendance.Commands;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using AttendanceService.Infrastructure.Persistence;
using AttendanceService.Infrastructure.Services;
using Erp.BuildingBlocks.SharedKernel;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace AttendanceService.Tests;

/// <summary>Bill sheet processing and the payroll lock on attendance (audit findings 1, 2, 3, 5, 10, 11).</summary>
public class BillAndPayrollLockTests
{
    private static readonly Guid Company = Guid.NewGuid();
    private static readonly Guid Cutting = Guid.NewGuid();
    private static readonly Guid Sewing = Guid.NewGuid();
    private static readonly Guid CuttingEmp = Guid.NewGuid();
    private static readonly Guid SewingEmp = Guid.NewGuid();

    private static AttendanceDbContext NewDb(string name) =>
        new(new DbContextOptionsBuilder<AttendanceDbContext>().UseInMemoryDatabase(name).Options);

    private sealed class Employees : IAttendanceEmployeeQuery
    {
        private readonly Dictionary<Guid, AttendanceEmployeeProfile> all = new()
        {
            [CuttingEmp] = new(CuttingEmp, 1, "C1", "Cutting One", Cutting, "Cutting", null, null, null, "Operator", null),
            [SewingEmp] = new(SewingEmp, 2, "S1", "Sewing One", Sewing, "Sewing", null, null, null, "Operator", null),
        };

        public Task<IReadOnlyDictionary<Guid, AttendanceEmployeeProfile>> GetProfilesAsync(AttendanceEmployeeFilter filter, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyDictionary<Guid, AttendanceEmployeeProfile>>(all.Values
                .Where(p => filter.DepartmentId is null || p.DepartmentId == filter.DepartmentId)
                .ToDictionary(p => p.Id));

        public Task<IReadOnlyDictionary<Guid, EmployeeEmployment>> GetEmploymentAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<HashSet<Guid>> GetEmployeeIdsMatchingFilterAsync(AttendanceEmployeeFilter filter, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<PagedJobCardRosterDto> GetPagedRosterAsync(AttendanceEmployeeFilter filter, int page, int pageSize, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class Locks(params (int Year, int Month)[] locked) : IPayrollLockQuery
    {
        public Task<bool> IsMonthLockedAsync(Guid companyId, int year, int month, CancellationToken ct = default) =>
            Task.FromResult(locked.Contains((year, month)));
    }

    private sealed class Rates(string nightPayMode) : IBillRateProvider
    {
        public Task<BillRateCard> GetAsync(Guid companyId, DateOnly date, CancellationToken ct = default) =>
            Task.FromResult(BillRateCard.Defaults with { NightPayMode = nightPayMode, NightRate = date.Month == 1 ? 120 : 100 });
    }

    private static DailyAttendance Day(Guid employee, DateTime date, DateTime? outTime) => new()
    {
        Id = Guid.NewGuid(), CompanyId = Company, EmployeeId = employee, EmployeeID = employee == CuttingEmp ? "C1" : "S1",
        PunchNumber = 1, AttendanceDate = date, Status = AttendanceStatus.Present,
        InTime = date.AddHours(8), OutTime = outTime,
    };

    private static async Task<string> SeedAsync(params DailyAttendance[] days)
    {
        var name = Guid.NewGuid().ToString();
        await using var db = NewDb(name);
        db.DailyAttendances.AddRange(days);
        await db.SaveChangesAsync();
        return name;
    }

    private static readonly DateTime Dec1 = new(2026, 12, 1);

    [Fact]
    public async Task Processing_one_department_keeps_other_departments_bills()
    {
        var name = await SeedAsync(Day(CuttingEmp, Dec1, Dec1.AddHours(21)), Day(SewingEmp, Dec1, Dec1.AddHours(21)));
        await using (var db = NewDb(name))
            await new AttendanceBillService(db, new Employees()).ProcessAsync("night", new ProcessBillsRequest(Company, Dec1, Dec1));

        await using (var db = NewDb(name))
            await new AttendanceBillService(db, new Employees()).ProcessAsync("night", new ProcessBillsRequest(Company, Dec1, Dec1, DepartmentId: Cutting));

        await using (var check = NewDb(name))
        {
            var owners = await check.AttendanceBillRecords.Select(b => b.EmployeeId).ToListAsync();
            Assert.Equal(2, owners.Count);
            Assert.Contains(SewingEmp, owners);
        }
    }

    [Theory]
    [InlineData(17, 30, false)] // 30 minutes of OT ending 17:30 is not a night
    [InlineData(20, 0, true)]   // the cut-off
    [InlineData(26, 0, true)]   // out at 02:00 the next day
    public async Task Night_bill_needs_an_out_punch_at_or_after_the_cut_off(int outHour, int outMinute, bool expected)
    {
        var day = Day(CuttingEmp, Dec1, Dec1.AddHours(outHour).AddMinutes(outMinute));
        day.OvertimeMinutes = 30;
        var name = await SeedAsync(day);

        await using var db = NewDb(name);
        var created = await new AttendanceBillService(db, new Employees()).ProcessAsync("night", new ProcessBillsRequest(Company, Dec1, Dec1));
        Assert.Equal(expected ? 1 : 0, created);
    }

    [Theory]
    [InlineData(23, 44, false)]
    [InlineData(23, 45, true)]
    [InlineData(26, 0, true)]   // out at 02:00 the next day
    public async Task Night_bill_uses_the_companys_own_cut_off(int outHour, int outMinute, bool expected)
    {
        var name = await SeedAsync(Day(CuttingEmp, Dec1, Dec1.AddHours(outHour).AddMinutes(outMinute)));

        await using var db = NewDb(name);
        var service = new AttendanceBillService(db, new Employees());
        // Another company's setting must not apply here, and saving twice updates the same row.
        await service.UpdateSettingsAsync(new UpdateBillSettingsRequest(Guid.NewGuid(), "12:00"), "Admin");
        await service.UpdateSettingsAsync(new UpdateBillSettingsRequest(Company, "22:00"), "Admin");
        await service.UpdateSettingsAsync(new UpdateBillSettingsRequest(Company, "23:45"), "Admin");

        Assert.Equal("23:45", (await service.GetSettingsAsync(Company)).NightBillCutoff);
        Assert.Equal(expected ? 1 : 0, await service.ProcessAsync("night", new ProcessBillsRequest(Company, Dec1, Dec1)));
    }

    [Theory]
    [InlineData("08:00")]
    [InlineData("24:00")]
    [InlineData("")]
    [InlineData(null)]
    public async Task Bill_settings_default_to_20_00_and_reject_invalid_cut_offs(string? value)
    {
        await using var db = NewDb(Guid.NewGuid().ToString());
        var service = new AttendanceBillService(db, new Employees());
        await Assert.ThrowsAsync<BusinessRuleException>(() => service.UpdateSettingsAsync(new UpdateBillSettingsRequest(Company, value!), null));

        var settings = await service.GetSettingsAsync(Company);
        Assert.Equal("20:00", settings.NightBillCutoff);
        Assert.Null(settings.UpdatedAt);
    }

    [Fact]
    public async Task Each_month_of_a_range_uses_its_own_rates()
    {
        var dec31 = new DateTime(2026, 12, 31);
        var jan1 = new DateTime(2027, 1, 1);
        var name = await SeedAsync(Day(CuttingEmp, dec31, dec31.AddHours(21)), Day(CuttingEmp, jan1, jan1.AddHours(21)));

        await using var db = NewDb(name);
        await new AttendanceBillService(db, new Employees(), new Rates("Daily")).ProcessAsync("night", new ProcessBillsRequest(Company, dec31, jan1));

        var amounts = await db.AttendanceBillRecords.OrderBy(b => b.BillDate).Select(b => b.Amount).ToListAsync();
        Assert.Equal([100m, 120m], amounts);
    }

    [Fact]
    public async Task Salary_paid_bills_are_locked_once_salary_is_final_but_daily_bills_are_not()
    {
        var name = await SeedAsync(Day(CuttingEmp, Dec1, Dec1.AddHours(21)));
        var locked = new Locks((2026, 12));

        await using (var db = NewDb(name))
        {
            var salaryMode = new AttendanceBillService(db, new Employees(), new Rates("Salary"), locked);
            var ex = await Assert.ThrowsAsync<BusinessRuleException>(() =>
                salaryMode.ProcessAsync("night", new ProcessBillsRequest(Company, Dec1, Dec1)));
            Assert.Contains("December 2026", ex.Message);
        }

        await using (var db = NewDb(name))
        {
            var dailyMode = new AttendanceBillService(db, new Employees(), new Rates("Daily"), locked);
            Assert.Equal(1, await dailyMode.ProcessAsync("night", new ProcessBillsRequest(Company, Dec1, Dec1)));
            Assert.Equal(1, await dailyMode.ProcessAsync("tiffin", new ProcessBillsRequest(Company, Dec1, Dec1)));
        }
    }

    [Fact]
    public async Task A_processed_sheet_with_no_bills_still_counts_as_processed()
    {
        var name = await SeedAsync(Day(CuttingEmp, Dec1, Dec1.AddHours(17))); // nobody worked late

        await using var db = NewDb(name);
        var service = new AttendanceBillService(db, new Employees());
        Assert.Equal(0, await service.ProcessAsync("night", new ProcessBillsRequest(Company, Dec1, Dec1.AddDays(30))));

        var totals = await service.GetMonthlyTotalsAsync(Company, 2026, 12, ["Night", "Holiday"]);
        Assert.Empty(totals.Totals);
        Assert.Equal(["Night"], totals.ProcessedTypes);
    }

    [Fact]
    public async Task Month_approval_cannot_be_revoked_once_salary_is_final()
    {
        var day = Day(CuttingEmp, Dec1, Dec1.AddHours(17));
        day.IsApproved = true;
        var name = await SeedAsync(day);

        await using var db = NewDb(name);
        await Assert.ThrowsAsync<BusinessRuleException>(() =>
            new MonthApprovalHandlers(db, new Locks((2026, 12))).Handle(new RevokeAttendanceMonthApprovalCommand(Company, 2026, 12), default));
        Assert.True((await db.DailyAttendances.SingleAsync()).IsApproved);

        // An open month can still be revoked.
        var open = await new MonthApprovalHandlers(db, new Locks()).Handle(new RevokeAttendanceMonthApprovalCommand(Company, 2026, 12), default);
        Assert.Equal(1, open.Changed);
    }
}
