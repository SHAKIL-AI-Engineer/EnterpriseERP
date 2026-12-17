using Xunit;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PayrollService.Application;
using PayrollService.Application.Handlers;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;
using PayrollService.Infrastructure.Persistence;

namespace PayrollService.Tests;

public sealed class PayrollPolicyEditorTests
{
    private static PayrollDbContext CreateDb()
    {
        var db = new PayrollDbContext(new DbContextOptionsBuilder<PayrollDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        db.PayrollPolicyTemplates.AddRange(PayrollPolicyTemplateSeed.CreateTemplates());
        db.SaveChanges();
        return db;
    }

    private static PayrollPolicyEditorHandlers Handlers(PayrollDbContext db) =>
        new(db, new SalaryStructureCalculator(), new PayrollCalculationService(new OvertimeCalculationService(), new BonusCalculationService()));

    private static UpsertPayrollPolicyTemplateRequest Request(string code = "UNITY_CUSTOM_V1") => new(
        code, "Unity custom", "Test policy", "NonCompliance",
        FixedMedical: 750, FixedFood: 1250, FixedConveyance: 450, BasicDivisor: 1.5m,
        MonthDayCalculationType: "CalendarDays", FixedMonthDays: null,
        OtBase: "Gross", OtDivisor: 208, OtMultiplier: 2,
        AbsentBase: "Gross", AbsentDayDivisor: "CalendarDays", FixedAbsentDays: null,
        RequireAttendanceApproval: false, AllowAbsentDeduction: true, AllowLateDeduction: false, AllowOvertime: true,
        AllowTiffinBill: false, AllowNightBill: false, AllowAttendanceBonus: true, AllowEarnLeaveEncashment: false,
        AllowFestivalBonus: true, AttendanceBonusAmount: 700, AllowedLateDaysForBonus: 2, TiffinRatePerDay: 60, NightBillRatePerDay: 120);

    [Fact]
    public async Task Create_saves_version_1_and_history()
    {
        await using var db = CreateDb();
        var userId = Guid.NewGuid();

        var result = await Handlers(db).Handle(new CreatePayrollPolicyTemplateCommand(Request("unity custom v1"), userId), default);

        Assert.True(result.Success, result.Message);
        Assert.Equal("UNITY_CUSTOM_V1", result.Data!.PolicyCode);
        Assert.Equal(1, result.Data.Version);
        Assert.Equal(700, result.Data.AttendanceBonusAmount);
        var history = Assert.Single(db.PayrollPolicyTemplateHistory);
        Assert.Equal("Created", history.Action);
        Assert.Equal(userId, history.ChangedBy);
    }

    [Fact]
    public async Task Create_rejects_duplicate_code_and_invalid_values()
    {
        await using var db = CreateDb();
        var handlers = Handlers(db);

        var duplicate = await handlers.Handle(new CreatePayrollPolicyTemplateCommand(Request("BDT_COMPLIANCE_V1"), null), default);
        Assert.False(duplicate.Success);
        Assert.Contains("already exists", duplicate.Message);

        var invalid = await handlers.Handle(new CreatePayrollPolicyTemplateCommand(
            Request() with { OtBase = "Weird", MonthDayCalculationType = "FixedDays", FixedMonthDays = 40, BasicDivisor = 0 }, null), default);
        Assert.False(invalid.Success);
        Assert.Contains(invalid.Errors, e => e.Contains("OT base"));
        Assert.Contains(invalid.Errors, e => e.Contains("Fixed month days"));
        Assert.Contains(invalid.Errors, e => e.Contains("Basic divisor"));
    }

    [Fact]
    public async Task Update_bumps_version_keeps_code_and_checks_expected_version()
    {
        await using var db = CreateDb();
        var handlers = Handlers(db);
        var id = PayrollPolicyTemplateSeed.NonComplianceGrossOtId;

        var saved = await handlers.Handle(new UpdatePayrollPolicyTemplateCommand(id,
            Request("IGNORED_CODE") with { OtDivisor = 240, ExpectedVersion = 1 }, null), default);
        Assert.True(saved.Success, saved.Message);
        Assert.Equal(2, saved.Data!.Version);
        Assert.Equal("BDT_NONCOMPLIANCE_GROSS_OT_V1", saved.Data.PolicyCode);
        Assert.Equal(240, saved.Data.OtDivisor);

        var stale = await handlers.Handle(new UpdatePayrollPolicyTemplateCommand(id,
            Request() with { OtDivisor = 200, ExpectedVersion = 1 }, null), default);
        Assert.False(stale.Success);
        Assert.Contains("changed by someone else", stale.Message);

        var noChange = await handlers.Handle(new UpdatePayrollPolicyTemplateCommand(id,
            Request() with { OtDivisor = 240, ExpectedVersion = 2 }, null), default);
        Assert.True(noChange.Success);
        Assert.Equal(2, noChange.Data!.Version);
        Assert.Single(db.PayrollPolicyTemplateHistory);
    }

    [Fact]
    public async Task Bonus_update_changes_only_bonus_and_bills_and_keeps_the_version()
    {
        await using var db = CreateDb();
        var handlers = Handlers(db);
        var id = PayrollPolicyTemplateSeed.NonComplianceGrossOtId;
        var before = db.PayrollPolicyTemplates.Single(x => x.Id == id);
        var (version, otDivisor, name) = (before.Version, before.OtDivisor, before.PolicyName);

        var result = await handlers.Handle(new UpdatePayrollPolicyBonusCommand(id,
            Request() with
            {
                OtDivisor = 999, // not a bonus setting: must be ignored
                AttendanceBonusAmount = 900,
                NightBillRatePerDay = 75,
                HolidayBillRatePerDay = 250,
                HolidayBillPayMode = "Salary",
                DesignationRates = [new DesignationRateDto("Operator", 1000, 80, null)],
                ExpectedVersion = version,
            }, null), default);

        Assert.True(result.Success, result.Message);
        Assert.Equal(version, result.Data!.Version);
        var t = db.PayrollPolicyTemplates.Single(x => x.Id == id);
        Assert.Equal(version, t.Version);
        Assert.Equal(900, t.AttendanceBonusAmount);
        Assert.Equal(75, t.NightBillRatePerDay);
        Assert.Equal(250, t.HolidayBillRatePerDay);
        Assert.Equal("Salary", t.HolidayBillPayMode);
        Assert.Equal(1000, Assert.Single(PayrollPolicyRules.DesignationRates(t)).AttendanceBonus);
        Assert.Equal(otDivisor, t.OtDivisor);
        Assert.Equal(name, t.PolicyName);
        var history = Assert.Single(db.PayrollPolicyTemplateHistory);
        Assert.Equal("Bonus updated", history.Action);
        Assert.Equal(version, history.Version);

        // Saving the same values again changes nothing.
        var again = await handlers.Handle(new UpdatePayrollPolicyBonusCommand(id,
            Request() with { AttendanceBonusAmount = 900, NightBillRatePerDay = 75, HolidayBillRatePerDay = 250, HolidayBillPayMode = "Salary",
                DesignationRates = [new DesignationRateDto("Operator", 1000, 80, null)] }, null), default);
        Assert.True(again.Success);
        Assert.Single(db.PayrollPolicyTemplateHistory);
    }

    [Fact]
    public async Task Cannot_deactivate_assigned_policy_but_can_deactivate_unused_one()
    {
        await using var db = CreateDb();
        db.CompanyPayrollPolicyAssignments.Add(new CompanyPayrollPolicyAssignment
        {
            CompanyId = Guid.NewGuid(), PolicyTemplateId = PayrollPolicyTemplateSeed.ComplianceId,
            EffectiveFrom = new DateOnly(2026, 1, 1), IsActive = true,
        });
        db.SaveChanges();
        var handlers = Handlers(db);

        var blocked = await handlers.Handle(new SetPayrollPolicyTemplateStatusCommand(PayrollPolicyTemplateSeed.ComplianceId, "Inactive", null), default);
        Assert.False(blocked.Success);
        Assert.Contains("assigned to 1 company", blocked.Message);

        var ok = await handlers.Handle(new SetPayrollPolicyTemplateStatusCommand(PayrollPolicyTemplateSeed.NonComplianceGross240OtId, "inactive", null), default);
        Assert.True(ok.Success, ok.Message);
        Assert.Equal("Inactive", ok.Data!.Status);
        Assert.Equal("Deactivated", db.PayrollPolicyTemplateHistory.Single().Action);
    }

    [Fact]
    public async Task Switching_to_fixed_ot_requires_company_rates()
    {
        await using var db = CreateDb();
        db.CompanyPayrollPolicyAssignments.Add(new CompanyPayrollPolicyAssignment
        {
            CompanyId = Guid.NewGuid(), PolicyTemplateId = PayrollPolicyTemplateSeed.NonComplianceGrossOtId,
            EffectiveFrom = new DateOnly(2026, 1, 1), IsActive = true,
        });
        db.SaveChanges();

        var result = await Handlers(db).Handle(new UpdatePayrollPolicyTemplateCommand(
            PayrollPolicyTemplateSeed.NonComplianceGrossOtId, Request() with { OtBase = "Fixed" }, null), default);

        Assert.False(result.Success);
        Assert.Contains("fixed OT rate", result.Message);
    }

    [Fact]
    public async Task Preview_uses_unsaved_rules_and_policy_bonus()
    {
        await using var db = CreateDb();
        // Gross 31000, Gross / 208 x 2 OT, 10 OT hours, no absence: bonus 700 from the policy.
        var result = await Handlers(db).Handle(new PreviewPayrollPolicyCalculationQuery(
            new PolicyPreviewRequest(Request(), 31000, 10, 0, 0, 2026, 1)), default);

        Assert.True(result.Success, result.Message);
        var r = result.Data!;
        Assert.Equal(298.08m, r.OvertimeRate);
        Assert.Equal(2980.80m, r.OvertimeAmount);
        Assert.Equal(700, r.AttendanceBonus);
        Assert.Equal(31000 + 2980.80m + 700, r.TotalEarnings);
        Assert.Equal(r.BasicSalary + r.HouseRent + r.MedicalAllowance + r.FoodAllowance + r.ConveyanceAllowance, r.GrossSalary);
    }

    [Fact]
    public void Run_inputs_and_snapshot_come_from_the_policy()
    {
        var template = PayrollPolicyRules.FromRequest(Request());
        var inputs = PayrollPolicyRules.Inputs(template);
        Assert.Equal(700, inputs.AttendanceBonusAmount);
        Assert.Equal(2, inputs.AllowedLateLimit);
        Assert.Equal(60, inputs.TiffinRate);
        Assert.Equal(120, inputs.NightBillRate);

        var snapshot = JsonDocument.Parse(PolicyResolver.BuildSnapshotJson(template, new CompanyPayrollPolicyAssignment { FixedOvertimeRate = 55 }));
        Assert.Equal("UNITY_CUSTOM_V1", snapshot.RootElement.GetProperty("Policy").GetProperty("policyCode").GetString());
        Assert.Equal(700, snapshot.RootElement.GetProperty("Policy").GetProperty("attendanceBonusAmount").GetDecimal());
        Assert.Equal(55, snapshot.RootElement.GetProperty("FixedOvertimeRate").GetDecimal());
    }

    [Fact]
    public void Seeded_policies_keep_todays_rates()
    {
        foreach (var t in PayrollPolicyTemplateSeed.CreateTemplates())
        {
            var inputs = PayrollPolicyRules.Inputs(t);
            var defaults = new PayrollCalculationInputs();
            Assert.Equal(defaults.AttendanceBonusAmount, inputs.AttendanceBonusAmount);
            Assert.Equal(defaults.AllowedLateLimit, inputs.AllowedLateLimit);
            Assert.Equal(defaults.TiffinRate, inputs.TiffinRate);
            Assert.Equal(defaults.NightBillRate, inputs.NightBillRate);
        }
    }
}
