using ComplianceService.Application;
using ComplianceService.Domain;
using Xunit;

namespace ComplianceService.Tests;

internal static class F
{
    public static readonly Guid Company = Guid.Parse("11111111-1111-1111-1111-111111111111");
    public static readonly Guid Emp = Guid.Parse("22222222-2222-2222-2222-222222222222");

    public static EmployeeFact Employee(Guid? id = null, string? gender = "Male", DateOnly? dob = null) =>
        new(id ?? Emp, "E001", 1001, "Test Worker", gender, dob ?? new DateOnly(1995, 1, 1), new DateOnly(2020, 1, 1),
            "Sewing", "Operator", "Unit-1", "Active", 6700, 12500);

    /// <summary>A day with punches from inHour to outHour (break 60 min).</summary>
    public static DayFact Day(DateOnly date, double inHour, double outHour, bool rest = false, int manualExtra = 0,
        int recordedOt = 0, Guid? emp = null) =>
        new(Guid.NewGuid(), emp ?? Emp, date, date.ToDateTime(TimeOnly.MinValue).AddHours(inHour),
            date.ToDateTime(TimeOnly.MinValue).AddHours(outHour), 60, rest ? "WeeklyOffPresent" : "Present", rest, false,
            0, recordedOt, manualExtra, 0, 0, false, false, false, null, 0);

    public static DayFact MissingOut(DateOnly date, Guid? emp = null) =>
        new(Guid.NewGuid(), emp ?? Emp, date, date.ToDateTime(new TimeOnly(8, 0)), null, 60, "MissingPunch", false, false,
            0, 0, 0, 0, 0, false, false, false, null, 0);

    public static FactBundle Bundle(DateOnly from, DateOnly to, IEnumerable<DayFact>? days = null, IEnumerable<PayrollFact>? payroll = null,
        IEnumerable<EmployeeFact>? employees = null, IEnumerable<LeaveFact>? leaves = null, CompanyCalendar? calendar = null,
        DateOnly? today = null) => new()
        {
            CompanyId = Company, From = from, To = to, Today = today ?? to.AddDays(60),
            Employees = (employees ?? [Employee()]).ToList(),
            Days = (days ?? []).ToList(), Payroll = (payroll ?? []).ToList(), Leaves = (leaves ?? []).ToList(),
            Calendar = calendar ?? CompanyCalendar.Unknown,
        };

    public static ActiveRule Rule(string kind, string json, string severity = Severity.High, DateOnly? from = null, DateOnly? to = null,
        DateOnly? versionFrom = null)
    {
        var set = new RuleSet { Id = Guid.NewGuid(), Code = "TEST", Name = "Test", Category = RuleCategory.Legal };
        var version = new RuleSetVersion { Id = Guid.NewGuid(), RuleSetId = set.Id, VersionNo = 1, Status = RuleSetVersionStatus.Published,
            EffectiveFrom = versionFrom ?? new DateOnly(2000, 1, 1) };
        var rule = new RuleDefinition { Id = Guid.NewGuid(), Code = kind.ToUpperInvariant(), Name = kind, Kind = kind, ParametersJson = json,
            Severity = severity, EffectiveFrom = from, EffectiveTo = to, VerificationStatus = VerificationStatus.Verified };
        return new ActiveRule(set, version, rule);
    }

    public static PayrollFact Payroll(int year, int month, decimal basic, decimal gross, decimal otHours, decimal otRate,
        decimal net = 15000, decimal paid = 15000, DateOnly? paidOn = null, Guid? emp = null)
    {
        var start = new DateOnly(year, month, 1);
        var end = start.AddMonths(1).AddDays(-1);
        return new PayrollFact(emp ?? Emp, year, month, start, end, "Approved", basic, gross, 26, 0, 0, otHours, otRate,
            Math.Round(otHours * otRate, 2), net, 0, net, paid, paidOn, paidOn, DateTime.Now, 0);
    }

    public static EvaluationResult Run(FactBundle facts, params ActiveRule[] rules) => ComplianceEngine.CreateDefault().Evaluate(rules, facts);
}

public class DailyAndWeeklyHoursTests
{
    private static readonly DateOnly Sat = new(2026, 11, 7); // a Saturday

    [Fact]
    public void Daily_limit_breach_from_punches_is_confirmed()
    {
        var facts = F.Bundle(Sat, Sat, [F.Day(Sat, 8, 21)]); // 13 h − 1 h break = 12 h
        var r = F.Run(facts, F.Rule("DailyHoursMax", """{"maxHours":10}"""));
        var f = Assert.Single(r.Findings);
        Assert.Equal(Confidence.Confirmed, f.Confidence);
        Assert.Equal(12m, f.Observed);
    }

    [Fact]
    public void Breach_only_with_manual_extra_ot_is_indicative()
    {
        var facts = F.Bundle(Sat, Sat, [F.Day(Sat, 8, 18, manualExtra: 120)]); // 9 h punched + 2 h manual
        var f = Assert.Single(F.Run(facts, F.Rule("DailyHoursMax", """{"maxHours":10}""")).Findings);
        Assert.Equal(Confidence.Indicative, f.Confidence);
    }

    [Fact]
    public void Day_with_missing_punch_is_skipped_not_guessed()
    {
        var facts = F.Bundle(Sat, Sat, [F.MissingOut(Sat)]);
        var r = F.Run(facts, F.Rule("DailyHoursMax", """{"maxHours":10}"""));
        Assert.Empty(r.Findings);
        Assert.Equal(1, Assert.Single(r.Coverage).Skipped);
    }

    [Fact]
    public void Weekly_total_lower_bound_breach_is_confirmed_even_with_a_missing_punch()
    {
        // 6 days × 11 h = 66 h measured, plus a 7th day with a missing punch.
        var days = Enumerable.Range(0, 6).Select(i => F.Day(Sat.AddDays(i), 7, 19)).Append(F.MissingOut(Sat.AddDays(6))).ToList();
        var f = Assert.Single(F.Run(F.Bundle(Sat, Sat.AddDays(6), days),
            F.Rule("WeeklyHoursMax", """{"maxHours":60,"weekStartsOn":"Saturday"}""")).Findings);
        Assert.Equal(Confidence.Confirmed, f.Confidence);
        Assert.Contains("or more", f.Message);
    }

    [Fact]
    public void Week_below_limit_with_missing_punch_is_skipped_not_cleared()
    {
        var days = new[] { F.Day(Sat, 8, 17), F.MissingOut(Sat.AddDays(1)) };
        var r = F.Run(F.Bundle(Sat, Sat.AddDays(6), days), F.Rule("WeeklyHoursMax", """{"maxHours":60,"weekStartsOn":"Saturday"}"""));
        Assert.Empty(r.Findings);
        var c = Assert.Single(r.Coverage);
        Assert.Equal(0, c.Evaluated);
        Assert.Equal(1, c.Skipped);
    }

    [Fact]
    public void Rest_day_hours_count_as_overtime()
    {
        // 6 days of 10 h worked (2 h OT each = 12 h) + 8 h on the weekly off = 20 h OT.
        var days = Enumerable.Range(0, 6).Select(i => F.Day(Sat.AddDays(i), 8, 19)).Append(F.Day(Sat.AddDays(6), 8, 17, rest: true)).ToList();
        var f = Assert.Single(F.Run(F.Bundle(Sat, Sat.AddDays(6), days),
            F.Rule("WeeklyOvertimeMax", """{"maxHours":12,"weekStartsOn":"Saturday","dailyRegularHours":8}""")).Findings);
        Assert.Equal(20m, f.Observed);
    }

    [Fact]
    public void Consecutive_days_run_is_found_and_a_missing_record_ends_it()
    {
        var run = Enumerable.Range(0, 8).Select(i => F.Day(Sat.AddDays(i), 8, 17)).ToList();
        var f = Assert.Single(F.Run(F.Bundle(Sat, Sat.AddDays(20), run), F.Rule("MaxConsecutiveWorkDays", """{"maxDays":6}""")).Findings);
        Assert.Equal(8m, f.Observed);

        var broken = run.Where(d => d.Date != Sat.AddDays(4)).ToList(); // no record on day 5
        Assert.Empty(F.Run(F.Bundle(Sat, Sat.AddDays(20), broken), F.Rule("MaxConsecutiveWorkDays", """{"maxDays":6}""")).Findings);
    }
}

public class ConfigurationTests
{
    [Theory]
    [InlineData("DailyHoursMax", "{}")]
    [InlineData("WeeklyHoursMax", """{"maxHours":60}""")]
    [InlineData("MinimumWage", """{"minBasic":6700}""")]
    [InlineData("MaternityLeaveMinDays", """{"minDays":120}""")]
    [InlineData("AgeBelow", """{"belowYears":14}""")]
    public void Thresholds_are_never_defaulted(string kind, string json)
    {
        var day = new DateOnly(2026, 1, 1);
        Assert.Throws<RuleConfigurationException>(() => F.Run(F.Bundle(day, day), F.Rule(kind, json)));
    }

    [Fact]
    public void Unknown_kind_is_rejected() =>
        Assert.Throws<RuleConfigurationException>(() => ComplianceEngine.CreateDefault().Get("NoSuchRule"));

    [Fact]
    public void Rule_effective_dates_select_the_maternity_entitlement_by_leave_start()
    {
        var mother = F.Employee(gender: "Female");
        var before = new LeaveFact(F.Emp, "ML", "Maternity", new DateOnly(2025, 6, 1), new DateOnly(2025, 6, 1).AddDays(111), 112, "Approved");
        var after = new LeaveFact(F.Emp, "ML", "Maternity", new DateOnly(2026, 1, 1), new DateOnly(2026, 1, 1).AddDays(111), 112, "Approved");
        var old = F.Rule("MaternityLeaveMinDays", """{"minDays":112,"leaveCodes":["ML"]}""", to: new DateOnly(2025, 11, 16));
        var current = F.Rule("MaternityLeaveMinDays", """{"minDays":120,"leaveCodes":["ML"]}""", from: new DateOnly(2025, 11, 17));
        var facts = F.Bundle(new DateOnly(2025, 1, 1), new DateOnly(2026, 6, 30), employees: [mother], leaves: [before, after],
            today: new DateOnly(2026, 12, 1));
        var f = Assert.Single(F.Run(facts, old, current).Findings);
        Assert.Equal(new DateOnly(2026, 1, 1), f.From);
        Assert.Equal(Confidence.Indicative, f.Confidence); // may be split across leave types: never confirmed
    }

    [Fact]
    public void Version_effective_window_limits_the_rule()
    {
        var day = new DateOnly(2026, 3, 1);
        var facts = F.Bundle(day, day, [F.Day(day, 7, 21)]);
        Assert.Empty(F.Run(facts, F.Rule("DailyHoursMax", """{"maxHours":10}""", versionFrom: new DateOnly(2026, 4, 1))).Findings);
    }
}

public class PayRulesTests
{
    [Fact]
    public void Ot_paid_below_twice_basic_hourly_is_confirmed()
    {
        // 6700 / 208 × 2 = 64.42
        var facts = F.Bundle(new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), payroll: [F.Payroll(2026, 10, 6700, 12500, 40, 50)]);
        var f = Assert.Single(F.Run(facts, F.Rule("OvertimeRateMin", """{"multiplier":2,"monthlyHoursDivisor":208}""")).Findings);
        Assert.Equal(64.42m, f.Threshold);
        Assert.Equal(Confidence.Confirmed, f.Confidence);
    }

    [Fact]
    public void Unpaid_overtime_is_found_when_payroll_pays_fewer_hours_than_punched()
    {
        var oct = new DateOnly(2026, 10, 3);
        // 10 days × 12 h worked → 4 h OT/day = 40 h; payroll paid 20 h (2 h/day cap).
        var days = Enumerable.Range(0, 10).Select(i => F.Day(oct.AddDays(i), 7, 20, recordedOt: 120)).ToList();
        var facts = F.Bundle(new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), days, [F.Payroll(2026, 10, 6700, 12500, 20, 64.42m)]);
        var f = Assert.Single(F.Run(facts, F.Rule("UnpaidOvertime", """{"dailyRegularHours":8,"toleranceHours":1}""")).Findings);
        Assert.Equal(Confidence.Confirmed, f.Confidence);
        Assert.Equal(20m, f.Observed);
    }

    [Fact]
    public void Late_full_payment_is_confirmed_with_a_configured_calendar_and_indicative_without()
    {
        var friday = new CompanyCalendar(new HashSet<DayOfWeek> { DayOfWeek.Friday }, new HashSet<DateOnly>(), true);
        // October 2026 ends Saturday 31st; 7 working days excluding Fridays → Sunday 8 Nov.
        var pay = F.Payroll(2026, 10, 6700, 12500, 0, 0, paidOn: new DateOnly(2026, 11, 10));
        var rule = F.Rule("WagePaymentDeadline", """{"workingDaysAfterPeriodEnd":7}""");
        var confirmed = Assert.Single(F.Run(F.Bundle(new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), payroll: [pay], calendar: friday), rule).Findings);
        Assert.Equal(Confidence.Confirmed, confirmed.Confidence);
        Assert.Contains("2026-11-08", confirmed.Message);

        var unknown = Assert.Single(F.Run(F.Bundle(new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), payroll: [pay]), rule).Findings);
        Assert.Equal(Confidence.Indicative, unknown.Confidence);
    }

    [Fact]
    public void Missing_payment_record_is_never_confirmed()
    {
        var pay = F.Payroll(2026, 10, 6700, 12500, 0, 0, paid: 0);
        var f = Assert.Single(F.Run(F.Bundle(new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), payroll: [pay]),
            F.Rule("WagePaymentDeadline", """{"workingDaysAfterPeriodEnd":7}""")).Findings);
        Assert.Equal(Confidence.Indicative, f.Confidence);
    }

    [Fact]
    public void Minimum_wage_checks_gross_and_optional_basic()
    {
        var facts = F.Bundle(new DateOnly(2026, 10, 1), new DateOnly(2026, 10, 31), payroll: [F.Payroll(2026, 10, 6000, 12000, 0, 0)]);
        Assert.Single(F.Run(facts, F.Rule("MinimumWage", """{"minGross":12500}""")).Findings);
        Assert.Equal(2, F.Run(facts, F.Rule("MinimumWage", """{"minGross":12500,"minBasic":6700}""")).Findings.Count);
    }
}

public class PeopleRulesTests
{
    private static readonly DateOnly Day = new(2026, 11, 7);

    [Fact]
    public void Night_work_by_women_is_always_indicative()
    {
        var facts = F.Bundle(Day, Day, [F.Day(Day, 14, 23.5)], employees: [F.Employee(gender: "Female")]);
        var f = Assert.Single(F.Run(facts, F.Rule("NightWorkWomen", """{"startTime":"22:00","endTime":"06:00"}""")).Findings);
        Assert.Equal(Confidence.Indicative, f.Confidence);
    }

    [Fact]
    public void Prohibited_age_is_confirmed_and_missing_birth_date_is_skipped()
    {
        var child = F.Employee(dob: new DateOnly(2013, 1, 1));
        var r = F.Run(F.Bundle(Day, Day, [F.Day(Day, 8, 17)], employees: [child]),
            F.Rule("AgeBelow", """{"belowYears":14,"mode":"Prohibited"}""", Severity.Critical));
        Assert.Equal(Confidence.Confirmed, Assert.Single(r.Findings).Confidence);

        var unknown = F.Employee() with { DateOfBirth = null };
        var r2 = F.Run(F.Bundle(Day, Day, [F.Day(Day, 8, 17)], employees: [unknown]),
            F.Rule("AgeBelow", """{"belowYears":14,"mode":"Prohibited"}"""));
        Assert.Empty(r2.Findings);
        Assert.Equal(1, Assert.Single(r2.Coverage).Skipped);
    }
}

public class ReportIntegrityTests
{
    [Fact]
    public void Job_card_shows_actual_overtime_uncapped_next_to_the_recorded_value()
    {
        var day = new DateOnly(2026, 11, 7);
        var composer = new ReportComposer(new ComplianceReportOptions { DailyRegularHours = 8 });
        // Punched 13 h net; the system recorded only 2 h of OT.
        var row = composer.Day(F.Day(day, 7, 21, recordedOt: 120));
        Assert.Equal(13m, row.WorkedHours);
        Assert.Equal(5m, row.OvertimeHours);
        Assert.Equal(2m, row.RecordedOvertimeHours);
    }

    [Fact]
    public void Attendance_summary_keeps_every_employee_and_sums_every_day()
    {
        var other = Guid.NewGuid();
        var sat = new DateOnly(2026, 11, 7);
        var facts = F.Bundle(sat, sat.AddDays(6),
            [F.Day(sat, 8, 17), F.Day(sat.AddDays(1), 8, 22), F.Day(sat, 8, 17, emp: other)],
            employees: [F.Employee(), F.Employee(other) with { EmployeeCode = "E002" }]);
        var rows = new ReportComposer(new ComplianceReportOptions()).AttendanceSummary(facts, []);
        Assert.Equal(2, rows.Count);
        Assert.Equal(8m + 13m, rows.Single(r => r.Employee.EmployeeCode == "E001").WorkedHours);
    }
}
