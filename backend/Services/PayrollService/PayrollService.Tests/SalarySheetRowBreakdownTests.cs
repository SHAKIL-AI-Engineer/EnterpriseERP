using PayrollService.Application;
using PayrollService.Domain.Entities;
using Xunit;

namespace PayrollService.Tests;

public class SalarySheetRowBreakdownTests
{
    [Fact]
    public void Row_carries_every_earning_and_deduction_for_the_payslip()
    {
        var payroll = new EmployeePayroll
        {
            EmployeeId = Guid.NewGuid(), GrossSalary = 15300, BasicSalary = 8566.67m, HouseRent = 4283.33m,
            MedicalAllowance = 750, FoodAllowance = 1250, ConveyanceAllowance = 450, AttendanceBonusAmount = 500,
            OvertimeAmount = 6095.38m, AbsentDeduction = 1020, AdvanceDeduction = 2000, OtherDeduction = 10,
            WorkingDays = 26, LeaveDays = 1, LateDays = 2, Status = "Processed",
        };
        var employee = new EmployeeSnapshot(payroll.EmployeeId, Guid.NewGuid(), new DateOnly(2021, 3, 1), true,
            BankAccountNo: "0123456789", BankName: "Dutch-Bangla", EmployeeCode: "PIN009608", EmployeeName: "Sima",
            SectionName: "Sewing", LineName: "Line 4");

        var row = PayrollEnrichmentHelper.ToSalarySheetRow(payroll, employee);

        Assert.Equal(4283.33m, row.HouseRent);
        Assert.Equal(750, row.MedicalAllowance);
        Assert.Equal(1250, row.FoodAllowance);
        Assert.Equal(450, row.ConveyanceAllowance);
        Assert.Equal(500, row.AttendanceBonusAmount);
        Assert.Equal(1020, row.AbsentDeduction);
        Assert.Equal(2000, row.AdvanceDeduction);
        Assert.Equal(10, row.OtherDeduction);
        Assert.Equal(26, row.WorkingDays);
        Assert.Equal(new DateOnly(2021, 3, 1), row.JoinDate);
        Assert.Equal("0123456789", row.BankAccountNo);
        Assert.Equal("Sewing", row.SectionName);
    }

    [Fact]
    public void Row_without_hr_details_leaves_them_empty()
    {
        var row = PayrollEnrichmentHelper.ToSalarySheetRow(new EmployeePayroll { EmployeeId = Guid.NewGuid(), HouseRent = 100 }, null);

        Assert.Null(row.JoinDate);
        Assert.Null(row.BankAccountNo);
        Assert.Equal(100, row.HouseRent);
    }
}
