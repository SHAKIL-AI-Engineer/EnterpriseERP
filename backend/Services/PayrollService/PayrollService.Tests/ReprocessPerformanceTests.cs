using Microsoft.EntityFrameworkCore;
using PayrollService.Application;
using PayrollService.Application.Handlers;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;
using PayrollService.Infrastructure.Persistence;
using PayrollService.Infrastructure.Services;
using Xunit;

namespace PayrollService.Tests;

/// <summary>Salary processing loads its inputs in bulk; these pin down the results it must keep.</summary>
public sealed class ReprocessPerformanceTests
{
    private static readonly Guid Company = Guid.Parse("33333333-3333-3333-3333-333333333333");

    [Fact]
    public async Task Reprocess_deducts_the_advance_again_and_calls_attendance_once()
    {
        var options = new DbContextOptionsBuilder<PayrollDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new PayrollDbContext(options);
        foreach (var template in PayrollPolicyTemplateSeed.CreateTemplates())
        {
            db.PayrollPolicyTemplates.Add(template);
        }

        db.CompanyPayrollPolicyAssignments.Add(new CompanyPayrollPolicyAssignment
        {
            CompanyId = Company,
            PolicyTemplateId = PayrollPolicyTemplateSeed.NonComplianceGrossOtId,
            EffectiveFrom = new DateOnly(2025, 1, 1),
            IsActive = true,
        });

        var roster = Enumerable.Range(1, 25)
            .Select(i => new EmployeeSnapshot(Guid.NewGuid(), Company, new DateOnly(2025, 1, 1), true, EmployeeCode: $"E{i:000}", Status: "Active"))
            .ToList();
        foreach (var e in roster)
        {
            db.EmployeeSalaries.Add(new EmployeeSalary
            {
                CompanyId = Company, EmployeeId = e.EmployeeId, GrossSalary = 20000, BasicSalary = 12000,
                EffectiveFrom = new DateOnly(2025, 1, 1), IsCurrent = true,
            });
        }

        var withAdvance = roster[3].EmployeeId;
        db.SalaryAdvanceInstallments.Add(new SalaryAdvanceInstallment
        {
            CompanyId = Company, SalaryAdvanceId = Guid.NewGuid(), EmployeeId = withAdvance,
            YearNo = 2026, MonthNo = 1, InstallmentAmount = 1500, Status = "Pending",
        });
        db.PayrollDeductionEntries.Add(new PayrollDeductionEntry
        {
            CompanyId = Company, EmployeeId = roster[5].EmployeeId, YearNo = 2026, MonthNo = 1,
            DeductionType = "Loan", Amount = 700, Status = "Approved",
        });
        await db.SaveChangesAsync();

        var attendance = new CountingAttendance();
        var handler = new ProcessPayrollHandler(
            db, new PolicyResolver(db), new SalaryStructureCalculator(),
            new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService()),
            new Roster(roster), attendance, new NoLeave(), new NoPublisher());
        var request = new ProcessPayrollRequest(Company, 2026, 1, null);

        var first = await handler.Handle(new ProcessPayrollCommand(request), CancellationToken.None);
        Assert.True(first.Success, first.Message);
        var firstNet = db.EmployeePayrolls.ToDictionary(p => p.EmployeeId, p => p.NetSalary);

        var second = await handler.Handle(new ReprocessPayrollCommand(request), CancellationToken.None);
        Assert.True(second.Success, second.Message);

        // One bulk attendance request per run, never one per employee.
        Assert.Equal(2, attendance.BulkCalls);
        Assert.Equal(0, attendance.SingleCalls);

        var payslips = db.EmployeePayrolls.ToList();
        Assert.Equal(25, payslips.Count);
        var advancePayslip = payslips.Single(p => p.EmployeeId == withAdvance);
        Assert.Equal(1500, advancePayslip.AdvanceDeduction);
        Assert.Equal(700, payslips.Single(p => p.EmployeeId == roster[5].EmployeeId).LoanDeduction);

        var installment = db.SalaryAdvanceInstallments.Single();
        Assert.Equal("Deducted", installment.Status);
        Assert.Equal(advancePayslip.Id, installment.EmployeePayrollId);

        // Reprocessing the same inputs gives the same pay, and leaves no orphaned lines behind.
        Assert.All(payslips, p => Assert.Equal(firstNet[p.EmployeeId], p.NetSalary));
        var ids = payslips.Select(p => p.Id).ToHashSet();
        Assert.All(db.PayrollEarnings.ToList(), e => Assert.Contains(e.EmployeePayrollId, ids));
    }

    private sealed class CountingAttendance : IAttendanceServiceClient
    {
        public int BulkCalls { get; private set; }
        public int SingleCalls { get; private set; }

        public Task<AttendanceSummary?> GetApprovedMonthlySummaryAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default, DateOnly? from = null, DateOnly? to = null)
        {
            SingleCalls++;
            return Task.FromResult<AttendanceSummary?>(null);
        }

        public Task<IReadOnlyDictionary<Guid, AttendanceSummary>> GetApprovedMonthlySummariesAsync(
            Guid companyId, int year, int month, IReadOnlyList<AttendanceWindowRequest> employees, CancellationToken cancellationToken = default)
        {
            BulkCalls++;
            return Task.FromResult<IReadOnlyDictionary<Guid, AttendanceSummary>>(new Dictionary<Guid, AttendanceSummary>());
        }

        public Task<bool> IsMonthlyAttendanceApprovedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
            Task.FromResult(true);
    }

    private sealed class Roster(IReadOnlyList<EmployeeSnapshot> roster) : IEmployeeServiceClient
    {
        public Task<IReadOnlyList<EmployeeSnapshot>> GetActiveEmployeesAsync(Guid companyId, CancellationToken cancellationToken = default) => Task.FromResult(roster);
        public Task<EmployeeSnapshot?> GetEmployeeByIdAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default) =>
            Task.FromResult(roster.FirstOrDefault(e => e.EmployeeId == employeeId));
        public Task<DateOnly?> GetEmployeeJoinDateAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default) => Task.FromResult<DateOnly?>(null);
        public Task<IReadOnlyList<EmployeeSnapshot>> GetEmployeesEmployedBetweenAsync(Guid companyId, DateOnly periodStart, DateOnly periodEnd, CancellationToken cancellationToken = default) => Task.FromResult(roster);
        public Task<IReadOnlyList<EmployeeSnapshot>> GetResignedEmployeesAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<EmployeeSnapshot>>([]);
        public Task<EmployeeSalary?> TryResolveHrSalaryAsync(Guid companyId, Guid employeeId, DateOnly periodStart, DateOnly periodEnd, CancellationToken cancellationToken = default) =>
            Task.FromResult<EmployeeSalary?>(null);
    }

    private sealed class NoLeave : ILeaveServiceClient
    {
        public Task<decimal> GetApprovedLeaveEncashmentAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default) => Task.FromResult(0m);
    }

    private sealed class NoPublisher : IIntegrationEventPublisher
    {
        public Task PublishAsync<TEvent>(TEvent integrationEvent, CancellationToken cancellationToken = default) where TEvent : IntegrationEvent => Task.CompletedTask;
    }
}
