using Microsoft.EntityFrameworkCore;
using PayrollService.Domain.Entities;
using PayrollService.Infrastructure.Persistence;
using Xunit;

namespace PayrollService.Tests;

public class PayrollRecordHistoryTests
{
    [Fact]
    public async Task Reprocessing_keeps_the_previous_payroll_values()
    {
        await using var db = new PayrollDbContext(new DbContextOptionsBuilder<PayrollDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var row = new EmployeePayroll
        {
            CompanyId = Guid.NewGuid(), EmployeeId = Guid.NewGuid(), PayrollRunId = Guid.NewGuid(), YearNo = 2026, MonthNo = 10,
            ProcessingMode = "Standard", SalaryCalculationType = "Monthly", BasicSalary = 6700, GrossSalary = 12500,
            OvertimeHours = 52, OvertimeRate = 64.42m, OvertimeAmount = 3349.84m, NetSalary = 15849.84m,
        };
        db.EmployeePayrolls.Add(row);
        await db.SaveChangesAsync();
        Assert.Empty(db.PayrollRecordHistory);

        row.OvertimeHours = 20;
        await db.SaveChangesAsync();
        db.EmployeePayrolls.Remove(row); // reprocessing deletes and re-adds
        await db.SaveChangesAsync();

        var history = await db.PayrollRecordHistory.OrderBy(h => h.Id).ToListAsync();
        Assert.Equal(2, history.Count);
        Assert.Equal("Updated", history[0].ChangeType);
        Assert.Contains("52", history[0].BeforeJson);
        Assert.Equal("Deleted", history[1].ChangeType);
        Assert.Equal("Reprocess", history[1].Source);
        Assert.Contains("NetSalary", history[1].BeforeJson);
    }
}
