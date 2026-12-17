using Microsoft.EntityFrameworkCore;
using PayrollService.Application;
using PayrollService.Application.Handlers;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;
using PayrollService.Infrastructure.Persistence;
using PayrollService.Infrastructure.Services;
using Xunit;

namespace PayrollService.Tests;

/// <summary>Allowance bills, OT-hour and absent-day deductions, and punishment fines.</summary>
public sealed class DeductionPunishmentTests
{
    private static readonly Guid Company = Guid.Parse("55555555-5555-5555-5555-555555555555");
    private static readonly Guid EmpA = Guid.NewGuid();
    private static readonly Guid EmpB = Guid.NewGuid();

    private static readonly List<EmployeeSnapshot> People =
    [
        new(EmpA, Company, new DateOnly(2025, 1, 1), true, EmployeeCode: "A1", EmployeeName: "Rahim", DepartmentId: 1, SectionId: 10, Status: "Active"),
        new(EmpB, Company, new DateOnly(2025, 1, 1), true, EmployeeCode: "B2", EmployeeName: "Karim", DepartmentId: 2, SectionId: 20, Status: "Active"),
    ];

    private static PayrollDbContext CreateDb() =>
        new(new DbContextOptionsBuilder<PayrollDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);

    private static DeductionPunishmentHandlers Handlers(PayrollDbContext db) => new(db, new Roster(People));

    [Fact]
    public async Task Salary_deducts_ot_hours_absent_days_and_approved_fines_as_separate_lines()
    {
        await using var db = await SeedPayrollAsync();
        db.PayrollDeductionEntries.AddRange(
            new PayrollDeductionEntry { CompanyId = Company, EmployeeId = EmpA, DeductionType = "OT", Quantity = 5, YearNo = 2026, MonthNo = 1 },
            new PayrollDeductionEntry { CompanyId = Company, EmployeeId = EmpA, DeductionType = "Absent", Quantity = 2, YearNo = 2026, MonthNo = 1 },
            new PayrollDeductionEntry { CompanyId = Company, EmployeeId = EmpA, DeductionType = "Other", Amount = 100, YearNo = 2026, MonthNo = 1 });
        db.Punishments.AddRange(
            new Punishment { CompanyId = Company, EmployeeId = EmpA, PunishmentNo = "P1", PunishmentType = "Fine", Reason = "x", FineAmount = 300, DeductYear = 2026, DeductMonth = 1, Status = "Approved" },
            new Punishment { CompanyId = Company, EmployeeId = EmpA, PunishmentNo = "P2", PunishmentType = "Fine", Reason = "x", FineAmount = 999, DeductYear = 2026, DeductMonth = 1, Status = "Pending" });
        await db.SaveChangesAsync();

        var result = await Process(db);
        Assert.True(result.Success, result.Message);

        var pay = db.EmployeePayrolls.ToDictionary(p => p.EmployeeId);
        var a = pay[EmpA];
        var b = pay[EmpB];
        Assert.True(a.OvertimeRate > 0);
        var ot = decimal.Round(5 * a.OvertimeRate, 2);
        var otEntry = db.PayrollDeductionEntries.Single(x => x.DeductionType == "OT");
        var absentEntry = db.PayrollDeductionEntries.Single(x => x.DeductionType == "Absent");
        Assert.Equal(ot, otEntry.Amount);
        Assert.Equal(a.OvertimeRate, otEntry.Rate);
        Assert.True(absentEntry.Rate > 0);
        Assert.Equal(decimal.Round(2 * absentEntry.Rate!.Value, 2), absentEntry.Amount);

        var extra = ot + absentEntry.Amount + 300 + 100;
        Assert.Equal(extra, a.OtherDeduction);
        Assert.Equal(b.NetSalary - extra, a.NetSalary);
        Assert.Equal(b.TotalDeduction + extra, a.TotalDeduction);

        var lines = db.PayrollDeductions.Where(x => x.EmployeePayrollId == a.Id).ToDictionary(x => x.DeductionCode, x => x.Amount);
        Assert.Equal(ot, lines["OTDeduction"]);
        Assert.Equal(absentEntry.Amount, lines["AbsentManual"]);
        Assert.Equal(300, lines["Punishment"]);
        Assert.Equal(100, lines["Other"]);
    }

    [Fact]
    public async Task Ot_deduction_never_takes_more_than_the_ot_earned()
    {
        await using var db = await SeedPayrollAsync();
        db.PayrollDeductionEntries.Add(new PayrollDeductionEntry { CompanyId = Company, EmployeeId = EmpA, DeductionType = "OT", Quantity = 300, YearNo = 2026, MonthNo = 1 });
        await db.SaveChangesAsync();

        Assert.True((await Process(db)).Success);
        var a = db.EmployeePayrolls.Single(x => x.EmployeeId == EmpA);
        Assert.Equal(a.OvertimeAmount, a.OtherDeduction);
    }

    [Fact]
    public async Task Deduction_rules_need_hours_or_days_and_respect_the_month_lock()
    {
        await using var db = CreateDb();
        var h = Handlers(db);

        var noHours = await h.Handle(new CreateDeductionCommand(new CreateDeductionRequest(Company, EmpA, "OT", 0, 2026, 1, null)), default);
        Assert.False(noHours.Success);

        var halfDay = await h.Handle(new CreateDeductionCommand(new CreateDeductionRequest(Company, EmpA, "absent", 0, 2026, 1, null, 1.5m)), default);
        Assert.True(halfDay.Success, halfDay.Message);
        Assert.Equal("Absent", halfDay.Data!.DeductionType);
        Assert.Equal(0, halfDay.Data.Amount);

        var oddDays = await h.Handle(new CreateDeductionCommand(new CreateDeductionRequest(Company, EmpA, "Absent", 0, 2026, 1, null, 1.3m)), default);
        Assert.False(oddDays.Success);

        db.EmployeePayrolls.Add(new EmployeePayroll { CompanyId = Company, EmployeeId = EmpB, YearNo = 2026, MonthNo = 2, Status = "Approved" });
        await db.SaveChangesAsync();
        var locked = await h.Handle(new CreateDeductionCommand(new CreateDeductionRequest(Company, EmpA, "Loan", 500, 2026, 2, null)), default);
        Assert.False(locked.Success);
        Assert.Contains("February 2026", locked.Message);

        var list = await h.Handle(new ListDeductionsQuery(new DeductionListQuery(Company, 2026, 1, Employee: new PayrollEmployeeFilter(Search: "rahim"))), default);
        Assert.Equal("A1", Assert.Single(list.Data!.Items).EmployeeCode);
        var none = await h.Handle(new ListDeductionsQuery(new DeductionListQuery(Company, 2026, 1, Employee: new PayrollEmployeeFilter(EmployeeIds: [EmpB]))), default);
        Assert.Empty(none.Data!.Items);
    }

    [Fact]
    public async Task Allowance_bill_amount_is_quantity_times_rate_and_duplicates_are_refused()
    {
        await using var db = CreateDb();
        var h = Handlers(db);
        var date = new DateOnly(2026, 1, 15);

        var created = await h.Handle(new CreateAllowanceBillCommand(new AllowanceBillRequest(Company, EmpA, "tiffinbill", date, 3, 45, 999999, null)), default);
        Assert.True(created.Success, created.Message);
        Assert.Equal(135, created.Data!.Amount);
        Assert.Equal("TiffinBill", created.Data.AllowanceType);

        var duplicate = await h.Handle(new CreateAllowanceBillCommand(new AllowanceBillRequest(Company, EmpA, "TiffinBill", date, 1, 45, 45, null)), default);
        Assert.False(duplicate.Success);

        var noReason = await h.Handle(new BulkReviewAllowanceBillsCommand(new BulkReviewRequest([created.Data.Id], false, null), null), default);
        Assert.Equal(0, noReason.Data!.Done);

        var approved = await h.Handle(new BulkReviewAllowanceBillsCommand(new BulkReviewRequest([created.Data.Id], true, null), null), default);
        Assert.Equal(1, approved.Data!.Done);

        var list = await h.Handle(new ListAllowanceBillsQuery(new AllowanceBillListQuery(Company, new DateOnly(2026, 1, 1), new DateOnly(2026, 1, 31))), default);
        Assert.Equal(135, list.Data!.ApprovedAmount);
        Assert.Equal("Rahim", Assert.Single(list.Data.Items).EmployeeName);
    }

    [Fact]
    public async Task Punishment_numbers_fines_and_review()
    {
        await using var db = CreateDb();
        var h = Handlers(db);
        var incident = new DateOnly(2026, 1, 10);

        var noMonth = await h.Handle(new CreatePunishmentCommand(new PunishmentRequest(Company, EmpA, incident, "Fine", "Late again", null, 500, null, null, null, null), null), default);
        Assert.False(noMonth.Success);

        var fine = await h.Handle(new CreatePunishmentCommand(new PunishmentRequest(Company, EmpA, incident, "Fine", "Late again", null, 500, 2026, 1, null, null), null), default);
        Assert.True(fine.Success, fine.Message);
        Assert.Equal("PUN-202601-0001", fine.Data!.PunishmentNo);

        var warning = await h.Handle(new CreatePunishmentCommand(new PunishmentRequest(Company, EmpB, incident, "Warning", "Rude to supervisor", null, 0, 2026, 1, null, null), null), default);
        Assert.Equal("PUN-202601-0002", warning.Data!.PunishmentNo);
        Assert.Null(warning.Data.DeductMonth); // no fine, no salary month

        var review = await h.Handle(new ReviewPunishmentsCommand(new BulkReviewRequest([fine.Data.Id, warning.Data.Id], true, null), null), default);
        Assert.Equal(2, review.Data!.Done);

        var cantDelete = await h.Handle(new DeletePunishmentCommand(fine.Data.Id), default);
        Assert.False(cantDelete.Success);

        var list = await h.Handle(new ListPunishmentsQuery(new PunishmentListQuery(Company, new DateOnly(2026, 1, 1), new DateOnly(2026, 1, 31))), default);
        Assert.Equal(2, list.Data!.Approved);
        Assert.Equal(500, list.Data.ApprovedFines);
    }

    [Fact]
    public async Task Advance_is_validated_scheduled_deducted_and_its_balance_follows_salary()
    {
        await using var db = await SeedPayrollAsync();
        var h = new SalaryAdvanceHandlers(db, new NoPublisher(), new Roster(People));
        var date = new DateOnly(2025, 12, 20);
        SalaryAdvanceRequest Req(Guid emp, decimal amount, decimal inst, int y = 2026, int m = 1) => new(Company, emp, "", amount, date, m, y, inst, null, "Medical");

        Assert.False((await h.Handle(new CreateSalaryAdvanceCommand(Req(EmpA, 1000, 2000)), default)).Success); // installment > amount
        Assert.False((await h.Handle(new CreateSalaryAdvanceCommand(Req(EmpA, 1000, 100, 2025, 11)), default)).Success); // starts before the advance
        Assert.False((await h.Handle(new CreateSalaryAdvanceCommand(Req(EmpA, 100000, 100)), default)).Success); // too many installments
        Assert.False((await h.Handle(new CreateSalaryAdvanceCommand(Req(Guid.NewGuid(), 1000, 500)), default)).Success); // unknown employee

        var created = await h.Handle(new CreateSalaryAdvanceCommand(Req(EmpA, 2500, 1000)), default);
        Assert.True(created.Success, created.Message);
        Assert.StartsWith("ADV-", created.Data!.AdvanceNo);
        Assert.False((await h.Handle(new CreateSalaryAdvanceCommand(Req(EmpA, 500, 500)), default)).Success); // one open advance each

        var plan = await h.Handle(new GetSalaryAdvanceInstallmentsQuery(created.Data.Id), default);
        Assert.Equal([1000m, 1000m, 500m], plan.Data!.Select(x => x.InstallmentAmount));
        Assert.All(plan.Data!, x => Assert.Equal("Planned", x.Status));

        Assert.False((await h.Handle(new ReviewSalaryAdvancesCommand(new BulkReviewRequest([created.Data.Id], false, " "), null), default)).Success);
        var review = await h.Handle(new ReviewSalaryAdvancesCommand(new BulkReviewRequest([created.Data.Id], true, null), null), default);
        Assert.Equal(1, review.Data!.Done);
        Assert.Equal(3, db.SalaryAdvanceInstallments.Count());
        Assert.False((await h.Handle(new UpdateSalaryAdvanceCommand(created.Data.Id, new UpdateSalaryAdvanceRequest(Company, 100, date, 1, 2026, 100, null)), default)).Success);

        Assert.True((await Process(db)).Success);
        var advance = db.SalaryAdvances.Single();
        Assert.Equal("Running", advance.Status);
        Assert.Equal(1000, advance.PaidAmount);
        Assert.Equal(1500, advance.BalanceAmount);
        Assert.Equal(1000, db.EmployeePayrolls.Single(p => p.EmployeeId == EmpA).AdvanceDeduction);

        // Reprocessing the month takes the installment once, not twice.
        var again = await new ProcessPayrollHandler(
                db, new PolicyResolver(db), new SalaryStructureCalculator(),
                new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService()),
                new Roster(People), new OtAttendance(), new NoLeave(), new NoPublisher())
            .Handle(new ReprocessPayrollCommand(new ProcessPayrollRequest(Company, 2026, 1, null)), CancellationToken.None);
        Assert.True(again.Success, again.Message);
        Assert.Equal(1500, db.SalaryAdvances.Single().BalanceAmount);

        var list = await h.Handle(new SearchSalaryAdvancesQuery(new SalaryAdvanceListQuery(Company, Employee: new PayrollEmployeeFilter(null, "rahim"))), default);
        var row = Assert.Single(list.Data!.Items);
        Assert.Equal("A1", row.EmployeeCode);
        Assert.Equal((3, 1, 2026, 2), (row.InstallmentCount, row.InstallmentsPaid, row.NextDueYear!.Value, row.NextDueMonth!.Value));
        Assert.Equal(1500, list.Data.TotalBalance);

        // An approved salary month blocks new installments in it.
        foreach (var p in db.EmployeePayrolls) p.Status = "Approved";
        await db.SaveChangesAsync();
        var locked = await h.Handle(new BatchCreateSalaryAdvanceCommand(new BatchSalaryAdvanceRequest(Company, [EmpB], 1000, date, 1, 2026, 500, null)), default);
        Assert.False(locked.Success);
        Assert.Contains("January 2026", locked.Message);
        var batch = await h.Handle(new BatchCreateSalaryAdvanceCommand(new BatchSalaryAdvanceRequest(Company, [EmpA, EmpB], 1000, date, 2, 2026, 500, null)), default);
        Assert.False(batch.Success); // EmpA still has an open advance
        Assert.Contains("A1", batch.Message);
    }

    private static async Task<PayrollDbContext> SeedPayrollAsync()
    {
        var db = CreateDb();
        foreach (var t in PayrollPolicyTemplateSeed.CreateTemplates()) db.PayrollPolicyTemplates.Add(t);
        db.CompanyPayrollPolicyAssignments.Add(new CompanyPayrollPolicyAssignment
        {
            CompanyId = Company, PolicyTemplateId = PayrollPolicyTemplateSeed.NonComplianceGrossOtId,
            EffectiveFrom = new DateOnly(2025, 1, 1), IsActive = true,
        });
        foreach (var e in People)
        {
            db.EmployeeSalaries.Add(new EmployeeSalary
            {
                CompanyId = Company, EmployeeId = e.EmployeeId, GrossSalary = 20000, BasicSalary = 12000,
                EffectiveFrom = new DateOnly(2025, 1, 1), IsCurrent = true,
            });
        }

        await db.SaveChangesAsync();
        return db;
    }

    private static Task<ApiResponse<PayrollSummaryDto>> Process(PayrollDbContext db) =>
        new ProcessPayrollHandler(
                db, new PolicyResolver(db), new SalaryStructureCalculator(),
                new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService()),
                new Roster(People), new OtAttendance(), new NoLeave(), new NoPublisher())
            .Handle(new ProcessPayrollCommand(new ProcessPayrollRequest(Company, 2026, 1, null)), CancellationToken.None);

    /// <summary>Full month present with 20 OT hours.</summary>
    private sealed class OtAttendance : IAttendanceServiceClient
    {
        public Task<AttendanceSummary?> GetApprovedMonthlySummaryAsync(Guid companyId, Guid employeeId, int year, int month, CancellationToken cancellationToken = default, DateOnly? from = null, DateOnly? to = null) =>
            Task.FromResult<AttendanceSummary?>(Summary(companyId, employeeId, year, month));

        public Task<IReadOnlyDictionary<Guid, AttendanceSummary>> GetApprovedMonthlySummariesAsync(
            Guid companyId, int year, int month, IReadOnlyList<AttendanceWindowRequest> employees, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<Guid, AttendanceSummary>>(employees.ToDictionary(e => e.EmployeeId, e => Summary(companyId, e.EmployeeId, year, month)));

        public Task<AttendanceBillTotals> GetMonthlyBillTotalsAsync(Guid companyId, int year, int month, IReadOnlyList<string> billTypes, CancellationToken cancellationToken = default) =>
            Task.FromResult(new AttendanceBillTotals([], billTypes.ToList()));

        public Task<bool> IsMonthlyAttendanceApprovedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) => Task.FromResult(true);

        private static AttendanceSummary Summary(Guid companyId, Guid employeeId, int year, int month) =>
            new(companyId, employeeId, year, month, IsApproved: true, TotalDays: 31, WorkingDays: 27, PresentDays: 27, AbsentDays: 0,
                LeaveDays: 0, LeaveWithoutPayDays: 0, LateDays: 0, HolidayPresentDays: 0, WeeklyOffPresentDays: 0,
                OvertimeMinutes: 1200, OvertimeHours: 20, ApprovedTiffinDays: 0, ApprovedNightDutyDays: 0, MissingPunchDays: 0);
    }

    private sealed class Roster(IReadOnlyList<EmployeeSnapshot> roster) : IEmployeeServiceClient
    {
        public Task<IReadOnlyList<EmployeeSnapshot>> GetActiveEmployeesAsync(Guid companyId, CancellationToken cancellationToken = default) => Task.FromResult(roster);
        public Task<EmployeeSnapshot?> GetEmployeeByIdAsync(Guid companyId, Guid employeeId, CancellationToken cancellationToken = default) =>
            Task.FromResult(roster.FirstOrDefault(e => e.EmployeeId == employeeId && e.CompanyId == companyId));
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
