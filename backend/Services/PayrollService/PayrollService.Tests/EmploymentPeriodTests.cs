using System.Net;
using System.Text;
using Microsoft.EntityFrameworkCore;
using PayrollService.Application;
using PayrollService.Application.Handlers;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;
using PayrollService.Domain.Enums;
using PayrollService.Infrastructure.ExternalServices;
using PayrollService.Infrastructure.Persistence;
using PayrollService.Infrastructure.Services;
using Xunit;

namespace PayrollService.Tests;

/// <summary>Salary eligibility and proration by employment period (salary period: January 2026).</summary>
public sealed class EmploymentPeriodTests
{
    private static readonly DateOnly Jan1 = new(2026, 1, 1);
    private static readonly DateOnly Jan31 = new(2026, 1, 31);
    private static readonly Guid Company = Guid.NewGuid();

    private static EmployeeSnapshot Employee(string code, DateOnly join, DateOnly? separation, string status = "Active") =>
        new(Guid.NewGuid(), Company, join, status == "Active", EmployeeCode: code, SeparationDate: separation, Status: status);

    /// <summary>The scenario table from the requirement.</summary>
    public static TheoryData<string, DateOnly, DateOnly?, string, bool> Scenarios => new()
    {
        { "A: joined previous year, still employed", new DateOnly(2025, 3, 1), null, "Active", true },
        { "B: joined January 10", new DateOnly(2026, 1, 10), null, "Active", true },
        { "C: separated January 15", new DateOnly(2025, 3, 1), new DateOnly(2026, 1, 15), "Resigned", true },
        { "D: separated December 20", new DateOnly(2025, 3, 1), new DateOnly(2025, 12, 20), "Resigned", false },
        { "E: joins February 5", new DateOnly(2026, 2, 5), null, "Active", false },
        { "F: joined Jan 20, separated Jan 25", new DateOnly(2026, 1, 20), new DateOnly(2026, 1, 25), "Terminated", true },
    };

    [Theory]
    [MemberData(nameof(Scenarios))]
    public void Eligibility_follows_employment_dates_not_status(string name, DateOnly join, DateOnly? separation, string status, bool expected)
    {
        Assert.True(expected == EmploymentPeriod.IsEligible(Employee(name, join, separation, status), Jan1, Jan31), name);
    }

    [Theory]
    [InlineData("A", 2025, 3, 1, null, 1, 31, 31)]
    [InlineData("B", 2026, 1, 10, null, 10, 31, 22)]
    [InlineData("C", 2025, 3, 1, 15, 1, 15, 15)]
    [InlineData("F", 2026, 1, 20, 25, 20, 25, 6)]
    public void Window_is_overlap_of_employment_and_period(
        string name, int joinYear, int joinMonth, int joinDay, int? separatedJanDay, int startDay, int endDay, int payableDays)
    {
        var separation = separatedJanDay is { } d ? new DateOnly(2026, 1, d) : (DateOnly?)null;
        var window = EmploymentPeriod.Resolve(
            Employee(name, new DateOnly(joinYear, joinMonth, joinDay), separation, separation is null ? "Active" : "Resigned"), Jan1, Jan31)!;

        Assert.Equal(new DateOnly(2026, 1, startDay), window.EffectiveStart);
        Assert.Equal(new DateOnly(2026, 1, endDay), window.EffectiveEnd);
        Assert.Equal(payableDays, window.PayableCalendarDays);
        Assert.Equal(31, window.PeriodCalendarDays);
        Assert.Equal(payableDays < 31, window.IsPartial);
    }

    [Fact]
    public void Separated_on_first_day_of_period_is_paid_for_that_day()
    {
        var window = EmploymentPeriod.Resolve(Employee("G", new DateOnly(2025, 1, 1), Jan1, "Resigned"), Jan1, Jan31)!;

        Assert.Equal(1, window.PayableCalendarDays);
    }

    [Fact]
    public void Did_not_join_is_never_paid()
    {
        Assert.False(EmploymentPeriod.IsEligible(Employee("H", new DateOnly(2026, 1, 5), null, "DidNotJoin"), Jan1, Jan31));
    }

    [Fact]
    public void Separated_status_without_a_separation_date_is_not_paid()
    {
        // No date means no known end of employment: paying them could pay someone who left years ago.
        Assert.False(EmploymentPeriod.IsEligible(Employee("I", new DateOnly(2020, 1, 1), null, "Resigned"), Jan1, Jan31));
    }

    [Fact]
    public void Separation_before_rejoining_belongs_to_the_earlier_employment()
    {
        var rejoined = Employee("J", new DateOnly(2026, 1, 12), new DateOnly(2024, 6, 30), "Active");

        var window = EmploymentPeriod.Resolve(rejoined, Jan1, Jan31)!;

        Assert.Equal(new DateOnly(2026, 1, 12), window.EffectiveStart);
        Assert.Equal(Jan31, window.EffectiveEnd);
    }

    [Theory]
    [InlineData("FixedDays", 15, 7650)]        // 15300 / 30 x 15
    [InlineData("FixedDays", 30, 15300)]       // 30 of 31 days on a fixed 30-day month = full month
    [InlineData("CalendarDays", 22, 10858.06)] // 15300 / 31 x 22
    [InlineData("CalendarDays", 31, 15300)]    // full month
    public void Earned_gross_is_prorated_by_policy_month_days(string monthDayType, int payable, decimal expected)
    {
        var settings = SalaryProcessingModeProfiles.ForMode(SalaryProcessingMode.FullCompliance) with
        {
            MonthDayCalculationType = monthDayType,
            FixedMonthDays = 30,
            // The policy's own month-days setting (non-compliance policies); compliance is tested below.
            ProratePartialMonthByCalendarDays = false,
        };

        var earned = PayrollCalculationService.EarnedMonthlyGross(
            settings, 15300, new PayrollCalculationInputs(PayableCalendarDays: payable, PeriodCalendarDays: 31));

        Assert.Equal(expected, earned);
    }

    [Fact]
    public void Monthly_salary_for_a_mid_month_joiner_pays_only_days_employed()
    {
        var service = new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService());
        var settings = SalaryProcessingModeProfiles.ForMode(SalaryProcessingMode.FullCompliance);
        var salary = new EmployeeSalary { GrossSalary = 15300, BasicSalary = 8567 };
        // Attendance already narrowed to the employment window: 15 days, no absences.
        var attendance = new AttendanceSummary(Company, Guid.NewGuid(), 2026, 1, true, 31, 13, 13, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);

        var full = service.Calculate(settings, salary, attendance, new PayrollCalculationInputs());
        var partial = service.Calculate(settings, salary, attendance,
            new PayrollCalculationInputs(PayableCalendarDays: 15, PeriodCalendarDays: 31));

        Assert.Equal(15300, full.PayableSalary);
        // Full Compliance: 15,300 / 31 calendar days x 15 days employed.
        Assert.Equal(7403.23m, partial.PayableSalary);
    }

    [Theory]
    // January, joined/left so 12 days employed (the PIN009722 case): 14,000 / 31 x 12.
    [InlineData(12, 31, 5419.35)]
    // February, half the month: exactly half the gross, not 14,000 / 30 x 14 = 6,533.33.
    [InlineData(14, 28, 7000.00)]
    // Left on the 30th of a 31-day month: one day is not paid (a fixed 30 paid the whole month).
    [InlineData(30, 31, 13548.39)]
    public void Full_compliance_prorates_joiners_and_leavers_by_calendar_days(int employedDays, int monthDays, decimal expected)
    {
        var settings = SalaryProcessingModeProfiles.ForMode(SalaryProcessingMode.FullCompliance);
        var earned = PayrollCalculationService.EarnedMonthlyGross(settings, 14000,
            new PayrollCalculationInputs(PayableCalendarDays: employedDays, PeriodCalendarDays: monthDays));
        Assert.Equal(expected, earned);
    }

    [Fact]
    public void Non_compliance_keeps_the_policy_month_days_for_partial_months()
    {
        var settings = SalaryProcessingModeProfiles.ForMode(SalaryProcessingMode.NonCompliance);
        var earned = PayrollCalculationService.EarnedMonthlyGross(settings, 14000,
            new PayrollCalculationInputs(PayableCalendarDays: 12, PeriodCalendarDays: 31));
        Assert.Equal(5600, earned);
    }

    [Fact]
    public void Prorated_structure_lines_add_up_to_earned_gross()
    {
        var structure = new SalaryStructureResult(15300, 8566.67m, 4283.33m, 750, 1250, 450);

        var earned = ProcessPayrollHandler.ProrateStructure(structure, 10858.06m);

        Assert.Equal(10858.06m, earned.BasicSalary + earned.HouseRent + earned.MedicalAllowance + earned.FoodAllowance + earned.ConveyanceAllowance);
        Assert.Equal(10858.06m, earned.GrossSalary);
        Assert.Same(structure, ProcessPayrollHandler.ProrateStructure(structure, 15300));
    }

    [Fact]
    public async Task Processing_pays_everyone_employed_in_the_period_and_prorates_partial_months()
    {
        var options = new DbContextOptionsBuilder<PayrollDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new PayrollDbContext(options);
        foreach (var template in PayrollPolicyTemplateSeed.CreateTemplates())
        {
            db.PayrollPolicyTemplates.Add(template);
        }

        // Non-compliance policy: calendar-day month, no attendance approval needed.
        db.CompanyPayrollPolicyAssignments.Add(new CompanyPayrollPolicyAssignment
        {
            CompanyId = Company,
            PolicyTemplateId = PayrollPolicyTemplateSeed.NonComplianceGrossOtId,
            EffectiveFrom = new DateOnly(2025, 1, 1),
            IsActive = true,
        });

        var roster = new Dictionary<string, EmployeeSnapshot>
        {
            ["A"] = Employee("A", new DateOnly(2025, 3, 1), null),
            ["B"] = Employee("B", new DateOnly(2026, 1, 10), null),
            ["C"] = Employee("C", new DateOnly(2025, 3, 1), new DateOnly(2026, 1, 15), "Resigned"),
            ["D"] = Employee("D", new DateOnly(2025, 3, 1), new DateOnly(2025, 12, 20), "Resigned"),
            ["E"] = Employee("E", new DateOnly(2026, 2, 5), null),
            ["F"] = Employee("F", new DateOnly(2026, 1, 20), new DateOnly(2026, 1, 25), "Terminated"),
        };
        foreach (var e in roster.Values)
        {
            db.EmployeeSalaries.Add(new EmployeeSalary
            {
                CompanyId = Company, EmployeeId = e.EmployeeId, GrossSalary = 31000, BasicSalary = 16000,
                EffectiveFrom = new DateOnly(2025, 1, 1), IsCurrent = true,
            });
        }

        await db.SaveChangesAsync();
        var attendance = new RecordingAttendance();
        var handler = new ProcessPayrollHandler(
            db, new PolicyResolver(db), new SalaryStructureCalculator(),
            new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService()),
            // The fake returns D and E too: the handler must still leave them out.
            new RosterClient(roster.Values.ToList()), attendance, new NoLeave(), new NoPublisher());

        var response = await handler.Handle(new ProcessPayrollCommand(new ProcessPayrollRequest(Company, 2026, 1, null)), CancellationToken.None);

        Assert.True(response.Success, response.Message);
        var paid = db.EmployeePayrolls.ToDictionary(p => roster.Single(r => r.Value.EmployeeId == p.EmployeeId).Key);
        Assert.Equal(["A", "B", "C", "F"], paid.Keys.Order().ToArray());

        Assert.Null(attendance.Windows[roster["A"].EmployeeId].From);
        Assert.Equal((new DateOnly(2026, 1, 10), Jan31), attendance.Windows[roster["B"].EmployeeId]);
        Assert.Equal((Jan1, new DateOnly(2026, 1, 15)), attendance.Windows[roster["C"].EmployeeId]);

        Assert.Equal(31, paid["A"].PayableCalendarDays);
        Assert.Equal(22, paid["B"].PayableCalendarDays);
        Assert.Equal(new DateOnly(2026, 1, 10), paid["B"].EmploymentStartDate);
        Assert.Equal("Resigned", paid["C"].EmployeeStatus);
        Assert.Equal(new DateOnly(2026, 1, 15), paid["C"].EmploymentEndDate);
        Assert.Equal(6, paid["F"].PayableCalendarDays);

        // Monthly rate stays on the row; earnings lines carry what was earned (31000 / 31 x 22 = 22000).
        Assert.Equal(31000, paid["A"].GrossSalary);
        Assert.Equal(31000, paid["B"].GrossSalary);
        var structureCodes = new[] { "Basic", "HouseRent", "Medical", "Conveyance", "Food" };
        decimal Earned(string key) => db.PayrollEarnings
            .Where(x => x.EmployeePayrollId == paid[key].Id && structureCodes.Contains(x.EarningCode)).Sum(x => x.Amount);
        Assert.Equal(31000, Earned("A"));
        Assert.Equal(22000, Earned("B"));
        Assert.Equal(15000, Earned("C"));
        Assert.Equal(6000, Earned("F"));
    }

    [Fact]
    public async Task Hr_client_asks_for_all_statuses_in_the_period_and_reads_separation_dates()
    {
        var hr = new RosterHr(
            """
            {"success":true,"pagination":{"totalPages":1},"data":[
              {"id":"00000000-0000-0000-0000-000000000001","companyId":"COMPANY","employeeID":"A","fullName":"Still employed","status":"Active","joinDate":"2025-03-01T00:00:00"},
              {"id":"00000000-0000-0000-0000-000000000002","companyId":"COMPANY","employeeID":"C","fullName":"Left mid-month","status":"Resigned","joinDate":"2025-03-01T00:00:00","separationDate":"2026-01-15T00:00:00"},
              {"id":"00000000-0000-0000-0000-000000000003","companyId":"COMPANY","employeeID":"D","fullName":"Left before","status":"Resigned","joinDate":"2025-03-01T00:00:00","separationDate":"2025-12-20T00:00:00"}
            ]}
            """.Replace("COMPANY", Company.ToString()));
        var client = new EmployeeServiceClient(new HttpClient(hr) { BaseAddress = new Uri("http://hr.local") });

        var employees = await client.GetEmployeesEmployedBetweenAsync(Company, Jan1, Jan31);

        var url = Assert.Single(hr.Requests);
        Assert.Contains("status=all", url);
        Assert.Contains("employedFrom=2026-01-01", url);
        Assert.Contains("employedTo=2026-01-31", url);
        // D is dropped by payroll's own check even if HR returned them.
        Assert.Equal(["A", "C"], employees.Select(e => e.EmployeeCode!).Order().ToArray());
        var c = employees.Single(e => e.EmployeeCode == "C");
        Assert.Equal(new DateOnly(2026, 1, 15), c.SeparationDate);
        Assert.Equal("Resigned", c.Status);
    }

    private sealed class RosterHr(string body) : HttpMessageHandler
    {
        public List<string> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request.RequestUri!.PathAndQuery);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json"),
            });
        }
    }

    private sealed class RosterClient(IReadOnlyList<EmployeeSnapshot> roster) : IEmployeeServiceClient
    {
        public Task<IReadOnlyList<EmployeeSnapshot>> GetActiveEmployeesAsync(Guid companyId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<EmployeeSnapshot>>(roster.Where(e => e.IsActive).ToList());

        public Task<IReadOnlyList<EmployeeSnapshot>> GetEmployeesEmployedBetweenAsync(Guid companyId, DateOnly periodStart, DateOnly periodEnd, CancellationToken cancellationToken = default) =>
            Task.FromResult(roster);

        public Task<EmployeeSnapshot?> GetEmployeeByIdAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default) =>
            Task.FromResult(roster.FirstOrDefault(e => e.EmployeeId == employeeId));

        public Task<DateOnly?> GetEmployeeJoinDateAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default) =>
            Task.FromResult(roster.FirstOrDefault(e => e.EmployeeId == employeeId)?.JoinDate);

        public Task<IReadOnlyList<EmployeeSnapshot>> GetResignedEmployeesAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<EmployeeSnapshot>>([]);

        public Task<EmployeeSalary?> TryResolveHrSalaryAsync(Guid companyId, Guid employeeId, DateOnly periodStart, DateOnly periodEnd, CancellationToken cancellationToken = default) =>
            Task.FromResult<EmployeeSalary?>(null);
    }

    private sealed class RecordingAttendance : IAttendanceServiceClient
    {
        public Dictionary<Guid, (DateOnly? From, DateOnly? To)> Windows { get; } = [];

        public Task<AttendanceSummary?> GetApprovedMonthlySummaryAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default, DateOnly? from = null, DateOnly? to = null)
        {
            Windows[employeeId] = (from, to);
            // No absences inside the window, no overtime: earnings are purely the prorated structure.
            return Task.FromResult<AttendanceSummary?>(new AttendanceSummary(companyId, employeeId, year, month, true, 31, 20, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
        }

        public Task<bool> IsMonthlyAttendanceApprovedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
            Task.FromResult(true);
    }

    private sealed class NoLeave : ILeaveServiceClient
    {
        public Task<decimal> GetApprovedLeaveEncashmentAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default) =>
            Task.FromResult(0m);
    }

    private sealed class NoPublisher : IIntegrationEventPublisher
    {
        public Task PublishAsync<TEvent>(TEvent integrationEvent, CancellationToken cancellationToken = default) where TEvent : IntegrationEvent =>
            Task.CompletedTask;
    }
}
