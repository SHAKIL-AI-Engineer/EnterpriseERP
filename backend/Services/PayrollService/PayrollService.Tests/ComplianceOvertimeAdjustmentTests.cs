using Microsoft.EntityFrameworkCore;
using PayrollService.Application;
using PayrollService.Application.Handlers;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;
using PayrollService.Infrastructure.Persistence;
using Xunit;

namespace PayrollService.Tests;

/// <summary>
/// Compliance viewers see daily overtime capped at 2 hours on salary sheets and payslips (like the Job Card),
/// recalculated at the stored OT rate. The adjustment is read-only and never touches the database.
/// </summary>
public sealed class ComplianceOvertimeAdjustmentTests
{
    private static readonly Guid Company = Guid.Parse("44444444-4444-4444-4444-444444444444");
    private static readonly Guid Employee = Guid.Parse("55555555-5555-5555-5555-555555555555");

    [Fact]
    public void Adjustment_recomputes_pay_from_capped_hours_at_the_stored_rate()
    {
        var payroll = Payroll(overtimeHours: 4, overtimeRate: 100, overtimeAmount: 400, totalEarnings: 10400, netSalary: 9900);

        var adjustment = ComplianceOvertimeAdjustment.For(payroll, complianceOvertimeHours: 2);

        Assert.NotNull(adjustment);
        Assert.Equal(2, adjustment.OvertimeHours);
        Assert.Equal(200, adjustment.OvertimeAmount);
        Assert.Equal(10200, adjustment.TotalEarnings);
        Assert.Equal(9700, adjustment.NetSalary);
        Assert.Equal(200, adjustment.OvertimeAmountReduction);
    }

    [Fact]
    public void Adjustment_uses_stored_rate_and_rounds_like_overtime_calculation()
    {
        var payroll = Payroll(overtimeHours: 4, overtimeRate: 58.335m, overtimeAmount: 233.34m, totalEarnings: 10233.34m, netSalary: 9733.34m);

        var adjustment = ComplianceOvertimeAdjustment.For(payroll, complianceOvertimeHours: 2);

        Assert.NotNull(adjustment);
        // 2 * 58.335 = 116.67 (AwayFromZero), stored amount 233.34 -> reduction 116.67.
        Assert.Equal(116.67m, adjustment.OvertimeAmount);
        Assert.Equal(116.67m, adjustment.OvertimeAmountReduction);
        Assert.Equal(10116.67m, adjustment.TotalEarnings);
        Assert.Equal(9616.67m, adjustment.NetSalary);
    }

    [Fact]
    public void Adjustment_is_null_when_attendance_has_no_compliance_cap_source()
    {
        // Older Attendance responses omit ComplianceOvertimeHours (null): keep the stored row untouched.
        var payroll = Payroll(overtimeHours: 4, overtimeRate: 100, overtimeAmount: 400, totalEarnings: 10400, netSalary: 9900);

        Assert.Null(ComplianceOvertimeAdjustment.For(payroll, complianceOvertimeHours: null));
    }

    [Fact]
    public void Adjustment_is_null_when_overtime_is_already_within_the_cap()
    {
        var payroll = Payroll(overtimeHours: 2, overtimeRate: 100, overtimeAmount: 200, totalEarnings: 10200, netSalary: 9700);

        Assert.Null(ComplianceOvertimeAdjustment.For(payroll, complianceOvertimeHours: 2));
    }

    [Fact]
    public void Adjustment_never_increases_pay_if_stored_amount_is_below_capped_rate()
    {
        var payroll = Payroll(overtimeHours: 4, overtimeRate: 100, overtimeAmount: 150, totalEarnings: 10150, netSalary: 9650);

        var adjustment = ComplianceOvertimeAdjustment.For(payroll, complianceOvertimeHours: 2);

        Assert.NotNull(adjustment);
        Assert.Equal(2, adjustment.OvertimeHours);
        Assert.Equal(150, adjustment.OvertimeAmount);
        Assert.Equal(0, adjustment.OvertimeAmountReduction);
        Assert.Equal(10150, adjustment.TotalEarnings);
        Assert.Equal(9650, adjustment.NetSalary);
    }

    [Fact]
    public async Task Salary_sheet_compliance_caps_overtime_and_recomputes_pay_without_writing()
    {
        var dbName = await SeedAsync();
        await using var db = CreateDb(dbName);
        var attendance = new FakeAttendanceClient(complianceOvertimeHours: 2);
        var handler = Handler(db, attendance);

        var response = await handler.Handle(
            new GetSalarySheetQuery(Company, 2026, 1, IsCompliance: true), CancellationToken.None);

        Assert.True(response.Success, response.Message);
        var row = Assert.Single(response.Data!);
        Assert.Equal(2, row.OvertimeHours);
        Assert.Equal(200, row.OvertimeAmount);
        Assert.Equal(10200, row.TotalEarnings);
        Assert.Equal(500, row.TotalDeduction);
        Assert.Equal(9700, row.NetSalary);
        Assert.Equal(100, row.OvertimeRate);
        Assert.Equal(1, attendance.BulkCalls);
        Assert.Equal(0, attendance.SingleCalls);
        var window = Assert.Single(attendance.Windows);
        Assert.Equal(new DateOnly(2026, 1, 1), window.From);
        Assert.Equal(new DateOnly(2026, 1, 31), window.To);

        await using var verify = CreateDb(dbName);
        var stored = await verify.EmployeePayrolls.SingleAsync();
        Assert.Equal(4, stored.OvertimeHours);
        Assert.Equal(400, stored.OvertimeAmount);
        Assert.Equal(10400, stored.TotalEarnings);
        Assert.Equal(9900, stored.NetSalary);
        Assert.Equal(400, (await verify.PayrollEarnings.SingleAsync(e => e.EarningCode == "Overtime")).Amount);
    }

    [Fact]
    public async Task Salary_sheet_non_compliance_keeps_stored_overtime()
    {
        var dbName = await SeedAsync();
        await using var db = CreateDb(dbName);
        var attendance = new FakeAttendanceClient(complianceOvertimeHours: 2);
        var handler = Handler(db, attendance);

        var response = await handler.Handle(
            new GetSalarySheetQuery(Company, 2026, 1, IsCompliance: false), CancellationToken.None);

        var row = Assert.Single(response.Data!);
        Assert.Equal(4, row.OvertimeHours);
        Assert.Equal(400, row.OvertimeAmount);
        Assert.Equal(10400, row.TotalEarnings);
        Assert.Equal(9900, row.NetSalary);
        Assert.Equal(0, attendance.BulkCalls);
        Assert.Equal(0, attendance.SingleCalls);
    }

    [Fact]
    public async Task Payslip_compliance_caps_overtime_and_recomputes_earnings_and_period_summary()
    {
        var dbName = await SeedAsync();
        await using var db = CreateDb(dbName);
        var attendance = new FakeAttendanceClient(complianceOvertimeHours: 2);
        var handler = Handler(db, attendance);

        var response = await handler.Handle(
            new GetPayslipQuery(Company, 2026, 1, Employee, IsCompliance: true), CancellationToken.None);

        Assert.True(response.Success, response.Message);
        var payroll = response.Data!.Payroll;
        Assert.Equal(2, payroll.OvertimeHours);
        Assert.Equal(200, payroll.OvertimeAmount);
        Assert.Equal(10200, payroll.TotalEarnings);
        Assert.Equal(500, payroll.TotalDeduction);
        Assert.Equal(9700, payroll.NetSalary);
        Assert.Equal(200, payroll.Earnings.Single(e => e.EarningCode == "Overtime").Amount);
        Assert.Equal(10000, payroll.Earnings.Single(e => e.EarningCode == "Basic").Amount);

        var summary = response.Data.PeriodSummary;
        Assert.Equal(10300, summary.GrossSalary);
        Assert.Equal(10200, summary.TotalEarnings);
        Assert.Equal(500, summary.TotalDeduction);
        Assert.Equal(9700, summary.NetSalary);
        Assert.Equal(1, attendance.BulkCalls);
    }

    [Fact]
    public async Task Payslip_compliance_off_keeps_stored_overtime()
    {
        var dbName = await SeedAsync();
        await using var db = CreateDb(dbName);
        var attendance = new FakeAttendanceClient(complianceOvertimeHours: 2);
        var handler = Handler(db, attendance);

        var response = await handler.Handle(
            new GetPayslipQuery(Company, 2026, 1, Employee, IsCompliance: false), CancellationToken.None);

        var payroll = response.Data!.Payroll;
        Assert.Equal(4, payroll.OvertimeHours);
        Assert.Equal(400, payroll.OvertimeAmount);
        Assert.Equal(10400, payroll.TotalEarnings);
        Assert.Equal(9900, payroll.NetSalary);
        Assert.Equal(400, payroll.Earnings.Single(e => e.EarningCode == "Overtime").Amount);
        Assert.Equal(10400, response.Data.PeriodSummary.TotalEarnings);
        Assert.Equal(9900, response.Data.PeriodSummary.NetSalary);
        Assert.Equal(0, attendance.BulkCalls);
    }

    [Fact]
    public async Task Payslip_old_attendance_response_without_capped_hours_keeps_stored_overtime()
    {
        var dbName = await SeedAsync();
        await using var db = CreateDb(dbName);
        var attendance = new FakeAttendanceClient(complianceOvertimeHours: null);
        var handler = Handler(db, attendance);

        var response = await handler.Handle(
            new GetPayslipQuery(Company, 2026, 1, Employee, IsCompliance: true), CancellationToken.None);

        var payroll = response.Data!.Payroll;
        Assert.Equal(4, payroll.OvertimeHours);
        Assert.Equal(400, payroll.OvertimeAmount);
        Assert.Equal(10400, payroll.TotalEarnings);
        Assert.Equal(9900, payroll.NetSalary);
        Assert.Equal(400, payroll.Earnings.Single(e => e.EarningCode == "Overtime").Amount);
        Assert.Equal(10400, response.Data.PeriodSummary.TotalEarnings);
        Assert.Equal(9900, response.Data.PeriodSummary.NetSalary);
    }

    [Fact]
    public async Task Employee_payroll_compliance_caps_overtime_and_recomputes_earnings_line()
    {
        var dbName = await SeedAsync();
        await using var db = CreateDb(dbName);
        var attendance = new FakeAttendanceClient(complianceOvertimeHours: 2);
        var handler = Handler(db, attendance);

        var response = await handler.Handle(
            new GetEmployeePayrollQuery(Company, 2026, 1, null, IsCompliance: true), CancellationToken.None);

        Assert.True(response.Success, response.Message);
        var payroll = Assert.Single(response.Data!);
        Assert.Equal(2, payroll.OvertimeHours);
        Assert.Equal(200, payroll.OvertimeAmount);
        Assert.Equal(10200, payroll.TotalEarnings);
        Assert.Equal(9700, payroll.NetSalary);
        Assert.Equal(200, payroll.Earnings.Single(e => e.EarningCode == "Overtime").Amount);
    }

    private static EmployeePayroll Payroll(
        decimal overtimeHours,
        decimal overtimeRate,
        decimal overtimeAmount,
        decimal totalEarnings,
        decimal netSalary) => new()
    {
        Id = Guid.NewGuid(),
        CompanyId = Company,
        EmployeeId = Employee,
        YearNo = 2026,
        MonthNo = 1,
        GrossSalary = 10300,
        BasicSalary = 10000,
        OvertimeHours = overtimeHours,
        OvertimeRate = overtimeRate,
        OvertimeAmount = overtimeAmount,
        TotalEarnings = totalEarnings,
        TotalDeduction = 500,
        NetSalary = netSalary,
        Status = "Processed",
    };

    private static async Task<string> SeedAsync()
    {
        var dbName = Guid.NewGuid().ToString();
        await using var db = CreateDb(dbName);
        var payroll = new EmployeePayroll
        {
            Id = Guid.NewGuid(),
            CompanyId = Company,
            EmployeeId = Employee,
            YearNo = 2026,
            MonthNo = 1,
            PayrollRunId = Guid.NewGuid(),
            GrossSalary = 10300,
            BasicSalary = 10000,
            WorkingDays = 26,
            PresentDays = 26,
            TotalOvertimeMinutes = 240,
            OvertimeHours = 4,
            OvertimeRate = 100,
            OvertimeAmount = 400,
            TotalEarnings = 10400,
            TotalDeduction = 500,
            NetSalary = 9900,
            Status = "Processed",
            EmploymentStartDate = new DateOnly(2026, 1, 1),
            EmploymentEndDate = new DateOnly(2026, 1, 31),
            PayableCalendarDays = 31,
        };
        db.EmployeePayrolls.Add(payroll);
        db.PayrollEarnings.AddRange(
            new PayrollEarning { Id = Guid.NewGuid(), CompanyId = Company, EmployeePayrollId = payroll.Id, EarningCode = "Basic", EarningName = "Basic", Amount = 10000 },
            new PayrollEarning { Id = Guid.NewGuid(), CompanyId = Company, EmployeePayrollId = payroll.Id, EarningCode = "Overtime", EarningName = "Overtime", Amount = 400 });
        await db.SaveChangesAsync();
        return dbName;
    }

    private static PayrollDbContext CreateDb(string dbName) =>
        new(new DbContextOptionsBuilder<PayrollDbContext>().UseInMemoryDatabase(dbName).Options);

    private static PayrollQueryHandlers Handler(PayrollDbContext db, FakeAttendanceClient attendance) =>
        new(db, new FakeEmployeeClient(), attendance);

    private sealed class FakeEmployeeClient : IEmployeeServiceClient
    {
        private static EmployeeSnapshot Snapshot() =>
            new(Employee, Company, new DateOnly(2025, 1, 1), true,
                EmployeeCode: "E001", EmployeeName: "Compliance Test",
                DepartmentName: "Sewing", DesignationName: "Operator");

        public Task<IReadOnlyList<EmployeeSnapshot>> GetActiveEmployeesAsync(Guid companyId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<EmployeeSnapshot>>([Snapshot()]);

        public Task<EmployeeSnapshot?> GetEmployeeByIdAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default) =>
            Task.FromResult<EmployeeSnapshot?>(Snapshot());

        public Task<DateOnly?> GetEmployeeJoinDateAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default) =>
            Task.FromResult<DateOnly?>(new DateOnly(2025, 1, 1));

        public Task<IReadOnlyList<EmployeeSnapshot>> GetEmployeesEmployedBetweenAsync(
            Guid companyId, DateOnly periodStart, DateOnly periodEnd, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<EmployeeSnapshot>>([Snapshot()]);

        public Task<IReadOnlyList<EmployeeSnapshot>> GetResignedEmployeesAsync(
            Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<EmployeeSnapshot>>([]);

        public Task<EmployeeSalary?> TryResolveHrSalaryAsync(
            Guid companyId, Guid employeeId, DateOnly periodStart, DateOnly periodEnd, CancellationToken cancellationToken = default) =>
            Task.FromResult<EmployeeSalary?>(null);
    }

    private sealed class FakeAttendanceClient(int? complianceOvertimeHours) : IAttendanceServiceClient
    {
        public int BulkCalls { get; private set; }
        public int SingleCalls { get; private set; }
        public List<AttendanceWindowRequest> Windows { get; } = [];

        public Task<AttendanceSummary?> GetApprovedMonthlySummaryAsync(
            Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default,
            DateOnly? from = null, DateOnly? to = null)
        {
            SingleCalls++;
            Windows.Add(new AttendanceWindowRequest(employeeId, from, to));
            return Task.FromResult<AttendanceSummary?>(Summary(companyId, employeeId, year, month));
        }

        public Task<IReadOnlyDictionary<Guid, AttendanceSummary>> GetApprovedMonthlySummariesAsync(
            Guid companyId, int year, int month, IReadOnlyList<AttendanceWindowRequest> employees,
            CancellationToken cancellationToken = default)
        {
            BulkCalls++;
            Windows.AddRange(employees);
            IReadOnlyDictionary<Guid, AttendanceSummary> result = employees
                .GroupBy(e => e.EmployeeId)
                .ToDictionary(g => g.Key, g => Summary(companyId, g.Key, year, month));
            return Task.FromResult(result);
        }

        public Task<bool> IsMonthlyAttendanceApprovedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
            Task.FromResult(true);

        private AttendanceSummary Summary(Guid companyId, Guid employeeId, int year, int month) =>
            new(companyId, employeeId, year, month, true,
                TotalDays: 31, WorkingDays: 26, PresentDays: 26, AbsentDays: 0, LeaveDays: 0, LeaveWithoutPayDays: 0,
                LateDays: 0, HolidayPresentDays: 0, WeeklyOffPresentDays: 0, OvertimeMinutes: 240, OvertimeHours: 4,
                ApprovedTiffinDays: 0, ApprovedNightDutyDays: 0, MissingPunchDays: 0,
                ComplianceOvertimeHours: complianceOvertimeHours);
    }
}
