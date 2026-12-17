using PayrollService.Application;
using PayrollService.Domain.Entities;
using Xunit;

namespace PayrollService.Tests;

/// <summary>The payslip lists what a joiner or leaver was paid, and the days it was paid for.</summary>
public sealed class SalarySheetEarnedTests
{
    [Fact]
    public void Joiner_row_carries_earned_lines_and_paid_days()
    {
        // Joined 20 Jan 2026: 12 of 31 days, 12,500 gross (the PIN009958 payslip).
        var payroll = new EmployeePayroll
        {
            Id = Guid.NewGuid(), EmployeeId = Guid.NewGuid(), YearNo = 2026, MonthNo = 1,
            GrossSalary = 12500, BasicSalary = 6700, HouseRent = 3350, MedicalAllowance = 750, FoodAllowance = 1250, ConveyanceAllowance = 450,
            PayableCalendarDays = 12, EmploymentStartDate = new DateOnly(2026, 1, 20), EmploymentEndDate = new DateOnly(2026, 1, 31),
            TotalEarnings = 5563.71m, AttendanceBonusAmount = 725,
        };
        PayrollEarning Line(string code, decimal amount) => new() { EmployeePayrollId = payroll.Id, EarningCode = code, Amount = amount };
        var lines = new[]
        {
            Line("Basic", 2593.55m), Line("HouseRent", 1296.77m), Line("Medical", 290.32m), Line("Food", 483.87m), Line("Conveyance", 174.20m),
            Line("AttendanceBonus", 725m),
        };

        var row = PayrollEnrichmentHelper.ToSalarySheetRow(payroll, null, lines);

        Assert.Equal(31, row.PeriodCalendarDays);
        Assert.Equal(12, row.PayableCalendarDays);
        Assert.Equal(new DateOnly(2026, 1, 20), row.EmploymentStartDate);
        Assert.Equal(2593.55m, row.EarnedBasic);
        Assert.Equal(1296.77m, row.EarnedHouseRent);
        Assert.Equal(6700, row.BasicSalary); // monthly rate stays available
        Assert.Equal(payroll.TotalEarnings,
            row.EarnedBasic + row.EarnedHouseRent + row.EarnedMedical + row.EarnedFood + row.EarnedConveyance + row.AttendanceBonusAmount);
    }

    [Fact]
    public void Row_without_earning_lines_leaves_earned_empty()
    {
        var row = PayrollEnrichmentHelper.ToSalarySheetRow(new EmployeePayroll { EmployeeId = Guid.NewGuid(), YearNo = 2017, MonthNo = 2 }, null);
        Assert.Null(row.EarnedBasic);
        Assert.Equal(28, row.PeriodCalendarDays);
    }
}
