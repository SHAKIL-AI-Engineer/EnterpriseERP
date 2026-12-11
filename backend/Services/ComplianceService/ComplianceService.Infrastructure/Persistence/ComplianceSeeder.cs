using ComplianceService.Domain;
using Microsoft.EntityFrameworkCore;

namespace ComplianceService.Infrastructure.Persistence;

/// <summary>
/// Seeds the five standards with version 1 as a DRAFT whose rules are all UNVERIFIED. The engine only
/// evaluates published versions, so nothing here takes effect until a compliance administrator has checked
/// each rule against the official text, marked it verified and published the version. The values are what
/// secondary sources reported in December 2026; each rule's VerificationNote says what is still uncertain.
/// Existing rule sets are never modified.
/// </summary>
public static class ComplianceSeeder
{
    private const string BlaUrl = "http://bdlaws.minlaw.gov.bd/act-952.html";

    private sealed record SeedRule(string Code, string Name, string Kind, string Json, string Severity, string Citation,
        string Note, DateOnly? From = null, DateOnly? To = null, string? Url = null);

    private sealed record SeedSet(string Code, string Name, string Category, string Description, string? ScopeNote,
        string SourceUrl, DateOnly EffectiveFrom, SeedRule[] Rules);

    private static readonly SeedSet[] Sets =
    [
        new("BD_LABOUR", "Bangladesh Labour Act 2006 and Rules", RuleCategory.Legal,
            "Statutory requirements: Bangladesh Labour Act 2006 as amended (incl. Ordinance No. 65 of 2025 / Act No. 43 of 2026), Bangladesh Labour Rules 2015 and minimum wage gazettes.",
            "Government exemptions (e.g. extra OT hours for export-oriented RMG factories, granted for 6-month periods in 2020 and 2022) are NOT included. Add one as an effective-dated rule only with its gazette reference.",
            BlaUrl, new DateOnly(2006, 10, 11),
            [
                new("BLA-HOURS-DAILY", "Daily working hours", "DailyHoursMax", """{"maxHours":10}""", Severity.High,
                    "BLA 2006 s.100, s.108", "8 normal hours; up to 10 with overtime. Check whether an RMG overtime exemption gazette is in force."),
                new("BLA-HOURS-WEEKLY", "Weekly working hours", "WeeklyHoursMax", """{"maxHours":60,"weekStartsOn":"Saturday"}""", Severity.High,
                    "BLA 2006 s.102", "48 normal hours; total including overtime not above 60. Confirm the factory's week start day."),
                new("BLA-HOURS-ANNUAL-AVG", "Annual average weekly hours", "AnnualAverageWeeklyHoursMax",
                    """{"maxHours":56,"weekStartsOn":"Saturday","minWeeks":52}""", Severity.Medium,
                    "BLA 2006 s.102", "Average of 56 h/week in a year. Needs a full year of data."),
                new("BLA-WEEKLY-HOLIDAY", "Weekly holiday", "MaxConsecutiveWorkDays", """{"maxDays":6}""", Severity.High,
                    "BLA 2006 s.103", "One full day's holiday a week in factories. Substituted holidays (s.104) are not modelled."),
                new("BLA-OT-RATE", "Overtime rate", "OvertimeRateMin", """{"multiplier":2,"monthlyHoursDivisor":208}""", Severity.High,
                    "BLA 2006 s.108", "Twice the ordinary rate of basic wage + dearness + ad-hoc/interim wage. The ÷208 hourly divisor is industry practice, not statute: confirm the factory's basis."),
                new("BLA-OT-UNPAID", "Overtime worked but not paid", "UnpaidOvertime", """{"dailyRegularHours":8,"toleranceHours":1}""", Severity.High,
                    "BLA 2006 s.108", "All overtime worked must be paid. Tolerance absorbs rounding."),
                new("BLA-WAGE-PAYMENT", "Wage payment deadline", "WagePaymentDeadline", """{"workingDaysAfterPeriodEnd":7}""", Severity.High,
                    "BLA 2006 s.123(1)", "Before the end of the 7th working day after the wage period. Final settlement (s.123(2), 30 working days) is not evaluated."),
                new("BLA-MIN-WAGE-RMG-2023", "RMG minimum wage (2023 gazette)", "MinimumWage", """{"minGross":12500}""", Severity.Critical,
                    "Minimum wage gazette for RMG workers, Nov 2023", "Effective 1 Dec 2023. Sources disagree on the entry grade's basic (৳6,700 vs ৳6,900) and grade numbering, so only gross is set. Add per-grade basics after checking the gazette.",
                    From: new DateOnly(2023, 12, 1)),
                new("BLA-MATERNITY-112", "Maternity leave (before 17 Nov 2025)", "MaternityLeaveMinDays", """{"minDays":112,"leaveCodes":["ML"]}""", Severity.High,
                    "BLA 2006 s.46 (original)", "8 weeks before + 8 weeks after delivery. Set leaveCodes to the factory's maternity leave type code.",
                    To: new DateOnly(2025, 11, 16)),
                new("BLA-MATERNITY-120", "Maternity leave (from 17 Nov 2025)", "MaternityLeaveMinDays", """{"minDays":120,"leaveCodes":["ML"]}""", Severity.High,
                    "BLA 2006 s.46 as amended by Ordinance No. 65 of 2025 (now Act No. 43 of 2026)", "Reported as 60 days before + 60 after; gazetted 17 Nov 2025. Confirm the commencement date and the maternity pay basis.",
                    From: new DateOnly(2025, 11, 17)),
                new("BLA-NIGHT-WORK-WOMEN", "Night work by women", "NightWorkWomen", """{"startTime":"22:00","endTime":"06:00"}""", Severity.Medium,
                    "BLA 2006 s.109", "Allowed only with the worker's written consent; consent records are not in the ERP."),
                new("BLA-CHILD-LABOUR", "Child labour", "AgeBelow", """{"belowYears":14,"mode":"Prohibited"}""", Severity.Critical,
                    "BLA 2006 s.34", "No child (under 14) may be employed."),
                new("BLA-ADOLESCENT", "Adolescent workers", "AgeBelow", """{"belowYears":18,"mode":"Conditional"}""", Severity.Medium,
                    "BLA 2006 s.34, s.37, s.41", "Adolescents (14–17) need a fitness certificate and have reduced hour limits."),
            ]),
        new("AMFORI_BSCI", "amfori BSCI Code of Conduct", RuleCategory.Buyer,
            "Buyer code: amfori BSCI. Where national law is stricter, the legal rule set applies as well.",
            "Values are from the earlier BSCI code text and auditor guidance; the current amfori Code wording was not retrieved. Verify against the buyer's current code before publishing.",
            "https://www.amfori.org", new DateOnly(2024, 1, 1),
            [
                new("BSCI-REGULAR-48", "Regular hours per week", "WeeklyRegularHoursMax", """{"maxHours":48,"weekStartsOn":"Saturday","dailyRegularHours":8}""", Severity.Medium,
                    "amfori BSCI – decent working hours", "Regular working hours not above 48 per week."),
                new("BSCI-OT-12", "Overtime per week", "WeeklyOvertimeMax", """{"maxHours":12,"weekStartsOn":"Saturday","dailyRegularHours":8}""", Severity.High,
                    "amfori BSCI – decent working hours", "Overtime not above 12 hours per week; voluntary and exceptional."),
                new("BSCI-TOTAL-60", "Total hours per week", "WeeklyHoursMax", """{"maxHours":60,"weekStartsOn":"Saturday"}""", Severity.High,
                    "amfori BSCI – decent working hours", "48 regular + 12 overtime."),
                new("BSCI-REST-DAY", "Rest day", "MaxConsecutiveWorkDays", """{"maxDays":6}""", Severity.High,
                    "amfori BSCI – decent working hours", "At least one day off after six consecutive working days."),
                new("BSCI-OT-PREMIUM", "Overtime premium", "OvertimeRateMin", """{"multiplier":2,"monthlyHoursDivisor":208}""", Severity.High,
                    "amfori BSCI – fair remuneration", "Premium as required by national law (2× in Bangladesh)."),
            ]),
        new("WRAP", "WRAP 12 Principles", RuleCategory.Buyer,
            "Buyer certification programme: Worldwide Responsible Accredited Production.",
            "WRAP defers to local law for limits. Exact current principle wording was not retrieved.",
            "https://wrapcompliance.org", new DateOnly(2024, 1, 1),
            [
                new("WRAP-P5-WAGES", "Compensation and benefits", "MinimumWage", """{"minGross":12500}""", Severity.Critical,
                    "WRAP Principle 5", "At least the legal minimum wage.", From: new DateOnly(2023, 12, 1)),
                new("WRAP-P6-HOURS", "Hours of work", "WeeklyHoursMax", """{"maxHours":60,"weekStartsOn":"Saturday"}""", Severity.High,
                    "WRAP Principle 6", "Hours not above legal limits."),
                new("WRAP-P6-DAY-OFF", "Day off in seven", "MaxConsecutiveWorkDays", """{"maxDays":6}""", Severity.High,
                    "WRAP Principle 6", "At least one day off in every seven-day period."),
                new("WRAP-P7-OT-PAY", "Overtime compensation", "OvertimeRateMin", """{"multiplier":2,"monthlyHoursDivisor":208}""", Severity.High,
                    "WRAP Principle 7", "Overtime paid at the legally required premium."),
            ]),
        new("SLCP", "SLCP Converged Assessment Framework", RuleCategory.Buyer,
            "Social & Labor Convergence Program: verified data collection. SLCP sets no thresholds and gives no pass/fail.",
            "These rules check data readiness for SLCP verification only (completeness and traceability). Buyers compare SLCP data against their own codes.",
            "https://slcp.zendesk.com", new DateOnly(2024, 1, 1),
            [
                new("SLCP-DATA-MISSING-PUNCH", "Attendance without both punches", "MissingPunch", "{}", Severity.Low,
                    "SLCP CAF – working hours data", "Records the verifier cannot reconcile with time records."),
                new("SLCP-DATA-UNEXPLAINED-CORRECTION", "Corrections without a reason", "UnexplainedCorrection", "{}", Severity.Medium,
                    "SLCP CAF – data accuracy", "Every correction should carry a documented reason."),
                new("SLCP-DATA-PAYROLL-COVERAGE", "Attendance without payroll", "PayrollCoverage", "{}", Severity.Medium,
                    "SLCP CAF – wages data", "Every worker with attendance should appear in payroll."),
            ]),
        new("RSC", "RMG Sustainability Council (Accord)", RuleCategory.Buyer,
            "Building, fire, electrical and boiler safety; OSH committees and the safety complaints mechanism.",
            "Not assessable from HR, attendance or payroll data. Track RSC inspection findings and remediation in the RSC platform. This rule set intentionally has no rules.",
            "https://www.rsc-bd.org", new DateOnly(2024, 1, 1), []),
    ];

    public static async Task SeedAsync(ComplianceDbContext db, CancellationToken ct = default)
    {
        var existing = await db.RuleSets.Select(s => s.Code).ToListAsync(ct);
        var now = DateTime.UtcNow;
        foreach (var s in Sets.Where(s => !existing.Contains(s.Code)))
        {
            var set = new RuleSet
            {
                Id = Guid.NewGuid(), Code = s.Code, Name = s.Name, Category = s.Category, Description = s.Description,
                ScopeNote = s.ScopeNote, SourceUrl = s.SourceUrl, CreatedAt = now,
            };
            var version = new RuleSetVersion
            {
                Id = Guid.NewGuid(), RuleSetId = set.Id, VersionNo = 1, Status = RuleSetVersionStatus.Draft,
                EffectiveFrom = s.EffectiveFrom, CreatedBy = "seed", CreatedAt = now,
                Notes = "Seeded draft. Verify every rule against the official text, then publish.",
            };
            foreach (var r in s.Rules)
                version.Rules.Add(new RuleDefinition
                {
                    Id = Guid.NewGuid(), RuleSetVersionId = version.Id, Code = r.Code, Name = r.Name, Kind = r.Kind,
                    ParametersJson = r.Json, Severity = r.Severity, Citation = r.Citation, SourceUrl = r.Url ?? s.SourceUrl,
                    EffectiveFrom = r.From, EffectiveTo = r.To, IsEnabled = true,
                    VerificationStatus = VerificationStatus.Unverified, VerificationNote = r.Note,
                });
            set.Versions.Add(version);
            db.RuleSets.Add(set);
        }
        await db.SaveChangesAsync(ct);
    }
}
