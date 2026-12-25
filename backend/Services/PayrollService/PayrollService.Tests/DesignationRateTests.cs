using Microsoft.EntityFrameworkCore;
using PayrollService.Application;
using PayrollService.Application.Handlers;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;
using PayrollService.Infrastructure.Persistence;
using PayrollService.Infrastructure.Services;
using Xunit;

namespace PayrollService.Tests;

/// <summary>Attendance bonus by designation, and night/holiday bills paid daily or through salary.</summary>
public sealed class DesignationRateTests
{
    private static readonly Guid Company = Guid.Parse("44444444-4444-4444-4444-444444444444");

    [Fact]
    public void Rate_card_uses_designation_overrides_and_falls_back_to_policy_defaults()
    {
        var template = new PayrollPolicyTemplate { AttendanceBonusAmount = 500, NightBillRatePerDay = 100, HolidayBillRatePerDay = 150 };
        PayrollPolicyRules.Apply(Request() with
        {
            AttendanceBonusAmount = 500,
            DesignationRates =
            [
                new DesignationRateDto("Sewing Operator", AttendanceBonus: 800, NightBillRate: 120),
                new DesignationRateDto("  supervisor ", AttendanceBonus: 1200, HolidayBillRate: 300),
            ],
        }, template);

        var card = PayrollPolicyRules.RateCard(template);
        Assert.Equal(800, card.AttendanceBonusFor("SEWING  OPERATOR"));
        Assert.Equal(120, card.NightBillRateFor("Sewing Operator"));
        Assert.Equal(150, card.HolidayBillRateFor("Sewing Operator"));
        Assert.Equal(1200, card.AttendanceBonusFor("Supervisor"));
        Assert.Equal(300, card.HolidayBillRateFor("Supervisor"));
        Assert.Equal(500, card.AttendanceBonusFor("Helper"));
        Assert.Equal(500, card.AttendanceBonusFor(null));
        Assert.False(card.NightBillInSalary);
        Assert.False(template.AllowNightBill);
    }

    [Fact]
    public async Task Company_policy_summary_returns_the_bill_rates_that_are_paid()
    {
        await using var db = new PayrollDbContext(new DbContextOptionsBuilder<PayrollDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var template = new PayrollPolicyTemplate { Id = Guid.NewGuid(), Status = "Active" };
        PayrollPolicyRules.Apply(Request() with
        {
            NightBillRatePerDay = 110,
            HolidayBillRatePerDay = 160,
            NightBillPayMode = "Salary",
            DesignationRates =
            [
                new DesignationRateDto("Operator", NightBillRate: 120),
                new DesignationRateDto("Helper", AttendanceBonus: 700), // no bill rate: not listed
            ],
        }, template);
        db.PayrollPolicyTemplates.Add(template);
        db.CompanyPayrollPolicyAssignments.Add(new CompanyPayrollPolicyAssignment
        {
            Id = Guid.NewGuid(), CompanyId = Company, PolicyTemplateId = template.Id, IsActive = true, EffectiveFrom = new DateOnly(2020, 1, 1),
        });
        await db.SaveChangesAsync();

        var result = await new PayrollPolicyAdminHandlers(db, new SalaryStructureCalculator(),
            new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService())).Handle(new GetCompanyPayrollPolicySummaryQuery(Company), default);

        var rates = result.Data!.BillRates!;
        Assert.Equal(110, rates.NightRate);
        Assert.Equal(160, rates.HolidayRate);
        Assert.Equal("Salary", rates.NightPayMode);
        Assert.Equal("Daily", rates.HolidayPayMode);
        Assert.Equal(new DesignationBillRateDto("Operator", 120, null), Assert.Single(rates.Designations));
    }

    [Fact]
    public void Validation_rejects_duplicate_designations_negative_rates_and_unknown_pay_modes()
    {
        var errors = PayrollPolicyRules.Validate(Request() with
        {
            NightBillPayMode = "Weekly",
            DesignationRates = [new DesignationRateDto("Operator", 100), new DesignationRateDto("operator", 200), new DesignationRateDto("Helper", -5)],
        }, isCreate: true);

        Assert.Contains(errors, e => e.Contains("Night bill payment"));
        Assert.Contains(errors, e => e.Contains("more than once"));
        Assert.Contains(errors, e => e.Contains("cannot be negative"));
    }

    [Fact]
    public void Hundreds_of_designations_save_and_blank_rows_are_not_counted_or_stored()
    {
        // "Add all designations" lists every HR designation (358 today); most rows stay blank.
        var rows = Enumerable.Range(1, 400)
            .Select(i => new DesignationRateDto($"Designation {i}", AttendanceBonus: i <= 350 ? 600 + i : null))
            .Append(new DesignationRateDto("designation  1")) // same name, blank: ignored, not a duplicate
            .ToList();
        var request = Request() with { DesignationRates = rows };

        Assert.Empty(PayrollPolicyRules.Validate(request, isCreate: true));

        var template = new PayrollPolicyTemplate();
        PayrollPolicyRules.Apply(request, template);
        Assert.Equal(350, PayrollPolicyRules.DesignationRates(template).Count);
        Assert.Equal(601, PayrollPolicyRules.RateCard(template).AttendanceBonusFor("DESIGNATION 1"));
    }

    [Fact]
    public async Task Salary_pays_designation_bonus_and_only_the_bills_set_to_salary()
    {
        var options = new DbContextOptionsBuilder<PayrollDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new PayrollDbContext(options);
        foreach (var t in PayrollPolicyTemplateSeed.CreateTemplates())
        {
            db.PayrollPolicyTemplates.Add(t);
        }

        db.CompanyPayrollPolicyAssignments.Add(new CompanyPayrollPolicyAssignment
        {
            CompanyId = Company,
            PolicyTemplateId = PayrollPolicyTemplateSeed.NonComplianceGrossOtId,
            EffectiveFrom = new DateOnly(2025, 1, 1),
            IsActive = true,
        });
        await db.SaveChangesAsync();

        var template = db.PayrollPolicyTemplates.Single(x => x.Id == PayrollPolicyTemplateSeed.NonComplianceGrossOtId);
        template.AllowAttendanceBonus = true;
        template.AttendanceBonusAmount = 500;
        template.AllowedLateDaysForBonus = 0;
        template.NightBillPayMode = "Salary";
        template.HolidayBillPayMode = "Daily";
        template.DesignationRatesJson =
            """[{"designation":"Operator","attendanceBonus":800},{"designation":"Supervisor","attendanceBonus":1200}]""";

        var operatorId = Guid.NewGuid();
        var supervisorId = Guid.NewGuid();
        var helperId = Guid.NewGuid();
        var roster = new List<EmployeeSnapshot>
        {
            new(operatorId, Company, new DateOnly(2025, 1, 1), true, EmployeeCode: "E1", DesignationName: "Operator", Status: "Active"),
            new(supervisorId, Company, new DateOnly(2025, 1, 1), true, EmployeeCode: "E2", DesignationName: "Supervisor", Status: "Active"),
            new(helperId, Company, new DateOnly(2025, 1, 1), true, EmployeeCode: "E3", DesignationName: "Helper", Status: "Active"),
        };
        foreach (var e in roster)
        {
            db.EmployeeSalaries.Add(new EmployeeSalary
            {
                CompanyId = Company, EmployeeId = e.EmployeeId, GrossSalary = 20000, BasicSalary = 12000,
                EffectiveFrom = new DateOnly(2025, 1, 1), IsCurrent = true,
            });
        }

        await db.SaveChangesAsync();

        var attendance = new FullAttendance(
            [new AttendanceBillTotal(operatorId, "Night", 3, 300), new AttendanceBillTotal(operatorId, "Holiday", 1, 200)],
            ["Night", "Holiday"]);
        var handler = new ProcessPayrollHandler(
            db, new PolicyResolver(db), new SalaryStructureCalculator(),
            new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService()),
            new Roster(roster), attendance, new NoLeave(), new NoPublisher());

        var result = await handler.Handle(new ProcessPayrollCommand(new ProcessPayrollRequest(Company, 2026, 1, null)), CancellationToken.None);
        Assert.True(result.Success, result.Message);

        // Only the bill set to salary is asked for; the holiday bill stays on the daily sheet.
        Assert.Equal(["Night"], attendance.RequestedBillTypes);

        var pay = db.EmployeePayrolls.ToDictionary(p => p.EmployeeId);
        Assert.Equal(800, pay[operatorId].AttendanceBonusAmount);
        Assert.Equal(1200, pay[supervisorId].AttendanceBonusAmount);
        Assert.Equal(500, pay[helperId].AttendanceBonusAmount);

        Assert.Equal(300, pay[operatorId].NightBillAmount);
        Assert.Equal(0, pay[operatorId].HolidayBillAmount);
        Assert.Equal(pay[helperId].NetSalary + 300 + (800 - 500), pay[operatorId].NetSalary);
        Assert.Contains(db.PayrollEarnings.ToList(), x => x.EmployeePayrollId == pay[operatorId].Id && x.EarningCode == "NightBill" && x.Amount == 300);
    }

    [Fact]
    public async Task Processing_warns_when_a_salary_bill_sheet_was_never_processed()
    {
        var options = new DbContextOptionsBuilder<PayrollDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new PayrollDbContext(options);
        foreach (var t in PayrollPolicyTemplateSeed.CreateTemplates())
        {
            if (t.Id == PayrollPolicyTemplateSeed.NonComplianceGrossOtId) t.HolidayBillPayMode = "Salary";
            db.PayrollPolicyTemplates.Add(t);
        }

        db.CompanyPayrollPolicyAssignments.Add(new CompanyPayrollPolicyAssignment
        {
            CompanyId = Company, PolicyTemplateId = PayrollPolicyTemplateSeed.NonComplianceGrossOtId,
            EffectiveFrom = new DateOnly(2025, 1, 1), IsActive = true,
        });
        var id = Guid.NewGuid();
        db.EmployeeSalaries.Add(new EmployeeSalary
        {
            CompanyId = Company, EmployeeId = id, GrossSalary = 20000, BasicSalary = 12000,
            EffectiveFrom = new DateOnly(2025, 1, 1), IsCurrent = true,
        });
        await db.SaveChangesAsync();

        var handler = new ProcessPayrollHandler(
            db, new PolicyResolver(db), new SalaryStructureCalculator(),
            new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService()),
            new Roster([new EmployeeSnapshot(id, Company, new DateOnly(2025, 1, 1), true, Status: "Active")]),
            new FullAttendance([], []), new NoLeave(), new NoPublisher());

        var result = await handler.Handle(new ProcessPayrollCommand(new ProcessPayrollRequest(Company, 2026, 1, null)), CancellationToken.None);
        Assert.True(result.Success, result.Message);
        Assert.Contains("holiday bill is paid in salary", result.Message);
    }

    private static UpsertPayrollPolicyTemplateRequest Request() => new(
        "TEST_POLICY", "Test", null, "NonCompliance", 750, 1250, 450, 1.5m, "FixedDays", 30,
        "Gross", 208, 2, "Basic", "FixedDays", 30,
        true, true, false, true, false, false, true, true, true,
        500, 0, 50, 100);

    private sealed class FullAttendance(IReadOnlyList<AttendanceBillTotal> bills, IReadOnlyList<string> processed) : IAttendanceServiceClient
    {
        public List<string> RequestedBillTypes { get; } = [];

        public Task<AttendanceSummary?> GetApprovedMonthlySummaryAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default, DateOnly? from = null, DateOnly? to = null) =>
            Task.FromResult<AttendanceSummary?>(Summary(companyId, employeeId, year, month));

        public Task<IReadOnlyDictionary<Guid, AttendanceSummary>> GetApprovedMonthlySummariesAsync(
            Guid companyId, int year, int month, IReadOnlyList<AttendanceWindowRequest> employees, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<Guid, AttendanceSummary>>(employees.ToDictionary(e => e.EmployeeId, e => Summary(companyId, e.EmployeeId, year, month)));

        public Task<AttendanceBillTotals> GetMonthlyBillTotalsAsync(Guid companyId, int year, int month, IReadOnlyList<string> billTypes, CancellationToken cancellationToken = default)
        {
            RequestedBillTypes.AddRange(billTypes);
            return Task.FromResult(new AttendanceBillTotals(
                bills.Where(b => billTypes.Contains(b.BillType)).ToList(),
                processed.Where(billTypes.Contains).ToList()));
        }

        public Task<bool> IsMonthlyAttendanceApprovedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
            Task.FromResult(true);

        private static AttendanceSummary Summary(Guid companyId, Guid employeeId, int year, int month) =>
            new(companyId, employeeId, year, month, true, 31, 27, 27, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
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
