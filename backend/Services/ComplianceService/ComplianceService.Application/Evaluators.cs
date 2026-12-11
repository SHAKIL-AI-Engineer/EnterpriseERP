using System.Globalization;

namespace ComplianceService.Application;

/// <summary>
/// Rule evaluators. Each is a pure function of the facts and the rule's parameters. No evaluator has a
/// built-in threshold: every limit comes from the rule's ParametersJson and Validate rejects a rule without it.
/// Hours are measured from punches (out − in − break). Days without both punches are never guessed; they are
/// counted as skipped, and a finding that depends on them is at most Indicative.
/// </summary>
public static class Evaluators
{
    public static IReadOnlyList<IRuleEvaluator> All() =>
    [
        new DailyHoursMax(), new WeeklyHoursMax(), new WeeklyRegularHoursMax(), new WeeklyOvertimeMax(),
        new AnnualAverageWeeklyHoursMax(), new MaxConsecutiveWorkDays(), new OvertimeRateMin(), new UnpaidOvertime(),
        new WagePaymentDeadline(), new MinimumWage(), new MaternityLeaveMinDays(), new NightWorkWomen(), new AgeBelow(),
        new MissingPunch(), new UnexplainedCorrection(), new PayrollCoverage(),
    ];

    internal static string H(int minutes) => (minutes / 60m).ToString("0.##", CultureInfo.InvariantCulture) + " h";
    internal static string T(DateTime? t) => t?.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture) ?? "—";
    internal static string Codes(IEnumerable<string?> codes, int max = 20)
    {
        var list = codes.Where(c => !string.IsNullOrEmpty(c)).Distinct().ToList();
        return string.Join(", ", list.Take(max)) + (list.Count > max ? $" … (+{list.Count - max})" : "");
    }

    /// <summary>Days of one employee inside the rule window.</summary>
    internal static IEnumerable<(Guid EmployeeId, List<DayFact> Days)> DaysInWindow(RuleContext ctx) =>
        ctx.Facts.DaysByEmployee.Select(kv => (kv.Key, kv.Value.Where(d => ctx.Applies(d.Date)).ToList()))
            .Where(x => x.Item2.Count > 0);

    internal static int OvertimeMinutes(DayFact d, int dailyRegularMinutes) =>
        d.PunchedMinutes is not { } worked ? 0 : d.IsRestDay ? worked : Math.Max(0, worked - dailyRegularMinutes);
}

public abstract class EvaluatorBase : IRuleEvaluator
{
    public abstract string Kind { get; }
    public abstract string Description { get; }
    public abstract IReadOnlyList<string> ParameterNames { get; }
    public abstract void Validate(RuleParameters p);
    public abstract void Evaluate(RuleContext ctx);
}

/// <summary>Total hours on the job in one day above maxHours.</summary>
public sealed class DailyHoursMax : EvaluatorBase
{
    public override string Kind => nameof(DailyHoursMax);
    public override string Description => "Flags days whose punched hours (out − in − break) exceed maxHours.";
    public override IReadOnlyList<string> ParameterNames => ["maxHours"];
    public override void Validate(RuleParameters p) => p.RequiredDecimal("maxHours", 1, 24);

    public override void Evaluate(RuleContext ctx)
    {
        var limit = (int)(ctx.Parameters.RequiredDecimal("maxHours") * 60);
        foreach (var (emp, days) in Evaluators.DaysInWindow(ctx))
            foreach (var d in days.Where(d => d.Worked))
            {
                if (d.PunchedMinutes is not { } worked) { ctx.Skip("Day has a missing in or out punch"); continue; }
                ctx.Evaluated++;
                var withManual = worked + d.ManualExtraOtMinutes;
                if (withManual <= limit) continue;
                var confirmed = worked > limit;
                ctx.Add(confirmed ? Confidence.Confirmed : Confidence.Indicative, emp, d.Date, d.Date,
                    (confirmed ? worked : withManual) / 60m, limit / 60m, "hours",
                    confirmed
                        ? $"Worked {Evaluators.H(worked)} on {d.Date:yyyy-MM-dd}, above the {Evaluators.H(limit)} daily limit."
                        : $"Punches show {Evaluators.H(worked)}; with {Evaluators.H(d.ManualExtraOtMinutes)} of manual extra OT the day exceeds {Evaluators.H(limit)}.",
                    $"In {Evaluators.T(d.InTime)}, out {Evaluators.T(d.OutTime)}, break {d.BreakMinutes} min, manual extra OT {d.ManualExtraOtMinutes} min");
            }
    }
}

public abstract class WeeklyBase : EvaluatorBase
{
    protected sealed record Week(Guid EmployeeId, DateOnly Start, List<DayFact> Days)
    {
        public int Incomplete => Days.Count(d => d.IsIncompleteAttendance);
        public int Manual => Days.Sum(d => d.ManualExtraOtMinutes);
    }

    protected static IEnumerable<Week> WeeksOf(RuleContext ctx, DayOfWeek start) =>
        Evaluators.DaysInWindow(ctx).SelectMany(x => x.Days.GroupBy(d => Weeks.StartOf(d.Date, start))
            .Select(g => new Week(x.EmployeeId, g.Key, g.OrderBy(d => d.Date).ToList())))
            .Where(w => w.Days.Any(d => d.Worked));

    /// <summary>
    /// Shared decision for weekly totals. measured counts only complete days, so it is a lower bound when
    /// days are incomplete: a breach of the lower bound is Confirmed; without a breach the week is skipped.
    /// </summary>
    protected static void Judge(RuleContext ctx, Week w, int measured, int limit, string what)
    {
        var withManual = measured + w.Manual;
        var end = w.Start.AddDays(6);
        var evidence = $"{w.Days.Count(d => d.HasBothPunches)} complete day(s), {w.Incomplete} with a missing punch, manual extra OT {w.Manual} min";
        if (measured > limit)
        {
            ctx.Evaluated++;
            ctx.Add(Confidence.Confirmed, w.EmployeeId, w.Start, end, measured / 60m, limit / 60m, "hours",
                $"{what} for the week of {w.Start:yyyy-MM-dd} was {Evaluators.H(measured)}{(w.Incomplete > 0 ? " or more" : "")}, above {Evaluators.H(limit)}.",
                evidence);
        }
        else if (withManual > limit)
        {
            ctx.Evaluated++;
            ctx.Add(Confidence.Indicative, w.EmployeeId, w.Start, end, withManual / 60m, limit / 60m, "hours",
                $"{what} for the week of {w.Start:yyyy-MM-dd} exceeds {Evaluators.H(limit)} only when manual extra OT entries are added.",
                evidence);
        }
        else if (w.Incomplete > 0)
        {
            ctx.Skip("Week has days with a missing punch, so its total is unknown");
        }
        else
        {
            ctx.Evaluated++;
        }
    }
}

public sealed class WeeklyHoursMax : WeeklyBase
{
    public override string Kind => nameof(WeeklyHoursMax);
    public override string Description => "Flags weeks whose total punched hours exceed maxHours. Weeks start on weekStartsOn.";
    public override IReadOnlyList<string> ParameterNames => ["maxHours", "weekStartsOn"];
    public override void Validate(RuleParameters p) { p.RequiredDecimal("maxHours", 1, 168); p.RequiredDayOfWeek("weekStartsOn"); }

    public override void Evaluate(RuleContext ctx)
    {
        var limit = (int)(ctx.Parameters.RequiredDecimal("maxHours") * 60);
        foreach (var w in WeeksOf(ctx, ctx.Parameters.RequiredDayOfWeek("weekStartsOn")))
            Judge(ctx, w, w.Days.Sum(d => d.PunchedMinutes ?? 0), limit, "Total hours");
    }
}

public sealed class WeeklyRegularHoursMax : WeeklyBase
{
    public override string Kind => nameof(WeeklyRegularHoursMax);
    public override string Description => "Flags weeks whose regular (non-overtime) hours exceed maxHours. Regular hours per working day are capped at dailyRegularHours; rest-day work is all overtime.";
    public override IReadOnlyList<string> ParameterNames => ["maxHours", "weekStartsOn", "dailyRegularHours"];
    public override void Validate(RuleParameters p) { p.RequiredDecimal("maxHours", 1, 168); p.RequiredDayOfWeek("weekStartsOn"); p.RequiredDecimal("dailyRegularHours", 1, 24); }

    public override void Evaluate(RuleContext ctx)
    {
        var limit = (int)(ctx.Parameters.RequiredDecimal("maxHours") * 60);
        var daily = (int)(ctx.Parameters.RequiredDecimal("dailyRegularHours") * 60);
        foreach (var w in WeeksOf(ctx, ctx.Parameters.RequiredDayOfWeek("weekStartsOn")))
        {
            var regular = w.Days.Where(d => !d.IsRestDay).Sum(d => Math.Min(d.PunchedMinutes ?? 0, daily));
            // Manual extra OT is overtime by definition, so it never counts toward regular hours.
            Judge(ctx, w with { Days = w.Days.Select(d => d with { ManualExtraOtMinutes = 0 }).ToList() }, regular, limit, "Regular hours");
        }
    }
}

public sealed class WeeklyOvertimeMax : WeeklyBase
{
    public override string Kind => nameof(WeeklyOvertimeMax);
    public override string Description => "Flags weeks whose overtime exceeds maxHours. Overtime = punched hours above dailyRegularHours on working days, plus all rest-day hours.";
    public override IReadOnlyList<string> ParameterNames => ["maxHours", "weekStartsOn", "dailyRegularHours"];
    public override void Validate(RuleParameters p) { p.RequiredDecimal("maxHours", 0, 168); p.RequiredDayOfWeek("weekStartsOn"); p.RequiredDecimal("dailyRegularHours", 1, 24); }

    public override void Evaluate(RuleContext ctx)
    {
        var limit = (int)(ctx.Parameters.RequiredDecimal("maxHours") * 60);
        var daily = (int)(ctx.Parameters.RequiredDecimal("dailyRegularHours") * 60);
        foreach (var w in WeeksOf(ctx, ctx.Parameters.RequiredDayOfWeek("weekStartsOn")))
            Judge(ctx, w, w.Days.Sum(d => Evaluators.OvertimeMinutes(d, daily)), limit, "Overtime");
    }
}

public sealed class AnnualAverageWeeklyHoursMax : EvaluatorBase
{
    public override string Kind => nameof(AnnualAverageWeeklyHoursMax);
    public override string Description => "Average weekly punched hours across full weeks in the period. Needs at least minWeeks complete weeks, otherwise reports insufficient data.";
    public override IReadOnlyList<string> ParameterNames => ["maxHours", "weekStartsOn", "minWeeks"];
    public override void Validate(RuleParameters p) { p.RequiredDecimal("maxHours", 1, 168); p.RequiredDayOfWeek("weekStartsOn"); p.RequiredInt("minWeeks", 1, 60); }

    public override void Evaluate(RuleContext ctx)
    {
        var limit = ctx.Parameters.RequiredDecimal("maxHours");
        var start = ctx.Parameters.RequiredDayOfWeek("weekStartsOn");
        var minWeeks = ctx.Parameters.RequiredInt("minWeeks");
        var firstWeek = Weeks.StartOf(ctx.From, start);
        if (firstWeek < ctx.From) firstWeek = firstWeek.AddDays(7);
        var fullWeeks = new List<DateOnly>();
        for (var w = firstWeek; w.AddDays(6) <= ctx.To; w = w.AddDays(7)) fullWeeks.Add(w);
        if (fullWeeks.Count < minWeeks)
        {
            ctx.Skip($"The period has {fullWeeks.Count} full week(s); at least {minWeeks} are needed", Math.Max(1, ctx.Facts.DaysByEmployee.Count));
            return;
        }

        foreach (var (emp, days) in Evaluators.DaysInWindow(ctx))
        {
            var byWeek = days.GroupBy(d => Weeks.StartOf(d.Date, start)).ToDictionary(g => g.Key, g => g.ToList());
            var complete = fullWeeks.Where(w => !byWeek.TryGetValue(w, out var ds) || ds.All(d => !d.IsIncompleteAttendance)).ToList();
            if (complete.Count < minWeeks) { ctx.Skip($"Fewer than {minWeeks} weeks without missing punches"); continue; }
            ctx.Evaluated++;
            var avg = complete.Sum(w => byWeek.TryGetValue(w, out var ds) ? ds.Sum(d => d.PunchedMinutes ?? 0) : 0) / 60m / complete.Count;
            if (avg > limit)
                ctx.Add(Confidence.Confirmed, emp, complete[0], complete[^1].AddDays(6), avg, limit, "hours/week",
                    $"Average of {avg:0.##} h/week over {complete.Count} complete weeks, above {limit:0.##} h.",
                    $"{fullWeeks.Count - complete.Count} week(s) excluded for missing punches");
        }
    }
}

public sealed class MaxConsecutiveWorkDays : EvaluatorBase
{
    public override string Kind => nameof(MaxConsecutiveWorkDays);
    public override string Description => "Flags runs of more than maxDays consecutive days worked (no rest day). A day without an attendance record ends the run, so runs are never invented.";
    public override IReadOnlyList<string> ParameterNames => ["maxDays"];
    public override void Validate(RuleParameters p) => p.RequiredInt("maxDays", 1, 60);

    public override void Evaluate(RuleContext ctx)
    {
        var max = ctx.Parameters.RequiredInt("maxDays");
        foreach (var (emp, days) in Evaluators.DaysInWindow(ctx))
        {
            ctx.Evaluated++;
            var byDate = days.ToDictionary(d => d.Date);
            var run = new List<DayFact>();
            for (var day = ctx.From; day <= ctx.To.AddDays(1); day = day.AddDays(1))
            {
                if (day <= ctx.To && byDate.TryGetValue(day, out var d) && d.Worked) { run.Add(d); continue; }
                if (run.Count > max)
                {
                    var allPunched = run.All(x => x.HasAnyPunch);
                    ctx.Add(allPunched ? Confidence.Confirmed : Confidence.Indicative, emp, run[0].Date, run[^1].Date, run.Count, max, "days",
                        $"Worked {run.Count} consecutive days ({run[0].Date:yyyy-MM-dd} to {run[^1].Date:yyyy-MM-dd}) without a rest day.",
                        allPunched ? $"{run.Count(x => x.IsRestDay)} of these were scheduled rest days" : "Some days are marked present without punches");
                }
                run.Clear();
            }
        }
    }
}

public sealed class OvertimeRateMin : EvaluatorBase
{
    public override string Kind => nameof(OvertimeRateMin);
    public override string Description => "Checks the payroll OT rate and amount against basic ÷ monthlyHoursDivisor × multiplier.";
    public override IReadOnlyList<string> ParameterNames => ["multiplier", "monthlyHoursDivisor"];
    public override void Validate(RuleParameters p) { p.RequiredDecimal("multiplier", 1, 10); p.RequiredDecimal("monthlyHoursDivisor", 1, 744); }

    public override void Evaluate(RuleContext ctx)
    {
        var mult = ctx.Parameters.RequiredDecimal("multiplier");
        var divisor = ctx.Parameters.RequiredDecimal("monthlyHoursDivisor");
        foreach (var p in ctx.Facts.Payroll.Where(p => ctx.Applies(p.PeriodEnd)))
        {
            if (p.OvertimeHours <= 0) { ctx.Evaluated++; continue; }
            if (p.BasicSalary <= 0) { ctx.Skip("Payroll record has no basic salary"); continue; }
            ctx.Evaluated++;
            var expected = Math.Round(p.BasicSalary / divisor * mult, 2);
            var expectedAmount = Math.Round(p.OvertimeHours * expected, 2);
            var rateShort = p.OvertimeRate + 0.01m < expected;
            var amountShort = p.OvertimeAmount + 1m < expectedAmount;
            if (!rateShort && !amountShort) continue;
            ctx.Add(Confidence.Confirmed, p.EmployeeId, p.PeriodStart, p.PeriodEnd, p.OvertimeRate, expected, "BDT/hour",
                $"{p.Year}-{p.Month:00}: OT paid at ৳{p.OvertimeRate:0.00}/h (৳{p.OvertimeAmount:0.00} for {p.OvertimeHours:0.##} h); the rule requires ৳{expected:0.00}/h (৳{expectedAmount:0.00}).",
                $"Basic ৳{p.BasicSalary:0.00} ÷ {divisor} × {mult}");
        }
    }
}

/// <summary>OT worked according to punches but not paid in payroll.</summary>
public sealed class UnpaidOvertime : EvaluatorBase
{
    public override string Kind => nameof(UnpaidOvertime);
    public override string Description => "Compares OT hours paid in payroll with OT derived from punches (hours above dailyRegularHours, plus rest-day hours, plus manual extra OT). Flags a shortfall above toleranceHours.";
    public override IReadOnlyList<string> ParameterNames => ["dailyRegularHours", "toleranceHours"];
    public override void Validate(RuleParameters p) { p.RequiredDecimal("dailyRegularHours", 1, 24); p.RequiredDecimal("toleranceHours", 0, 100); }

    public override void Evaluate(RuleContext ctx)
    {
        var daily = (int)(ctx.Parameters.RequiredDecimal("dailyRegularHours") * 60);
        var tolerance = ctx.Parameters.RequiredDecimal("toleranceHours");
        foreach (var p in ctx.Facts.Payroll.Where(p => ctx.Applies(p.PeriodEnd)))
        {
            if (!ctx.Facts.DaysByEmployee.TryGetValue(p.EmployeeId, out var all)) { ctx.Skip("No attendance records for the payroll month"); continue; }
            var days = all.Where(d => d.Date >= p.PeriodStart && d.Date <= p.PeriodEnd).ToList();
            if (days.Count == 0) { ctx.Skip("No attendance records for the payroll month"); continue; }
            var incomplete = days.Count(d => d.IsIncompleteAttendance);
            var worked = (days.Sum(d => Evaluators.OvertimeMinutes(d, daily)) + days.Sum(d => d.ManualExtraOtMinutes)) / 60m;
            var shortfall = worked - p.OvertimeHours;
            ctx.Evaluated++;
            if (shortfall <= tolerance) continue;
            var manualOnly = worked - days.Sum(d => d.ManualExtraOtMinutes) / 60m <= p.OvertimeHours + tolerance;
            ctx.Add(manualOnly ? Confidence.Indicative : Confidence.Confirmed, p.EmployeeId, p.PeriodStart, p.PeriodEnd, shortfall, tolerance, "hours",
                $"{p.Year}-{p.Month:00}: punches show {worked:0.##} h of overtime but payroll paid {p.OvertimeHours:0.##} h ({shortfall:0.##} h unpaid).",
                $"{incomplete} day(s) with a missing punch were not counted, so the true OT may be higher");
        }
    }
}

public sealed class WagePaymentDeadline : EvaluatorBase
{
    public override string Kind => nameof(WagePaymentDeadline);
    public override string Description => "Wages must be fully paid within workingDaysAfterPeriodEnd working days after the wage period. Uses the company's weekly-off days and holidays.";
    public override IReadOnlyList<string> ParameterNames => ["workingDaysAfterPeriodEnd"];
    public override void Validate(RuleParameters p) => p.RequiredInt("workingDaysAfterPeriodEnd", 0, 60);

    public override void Evaluate(RuleContext ctx)
    {
        var n = ctx.Parameters.RequiredInt("workingDaysAfterPeriodEnd");
        var cal = ctx.Facts.Calendar;
        foreach (var month in ctx.Facts.Payroll.Where(p => ctx.Applies(p.PeriodEnd) && p.NetPayable > 0).GroupBy(p => (p.Year, p.Month)))
        {
            var periodEnd = month.First().PeriodEnd;
            var deadline = cal.AddWorkingDays(periodEnd, n);
            if (ctx.Facts.Today <= deadline && month.Any(p => p.FullyPaidOn is null)) { ctx.Skip("Payment deadline not reached yet", month.Count()); continue; }
            ctx.Evaluated += month.Count();
            var late = month.Where(p => p.FullyPaidOn is { } paid && paid > deadline).ToList();
            var unpaid = month.Where(p => p.FullyPaidOn is null).ToList();
            var calNote = cal.IsConfigured ? "" : " Weekly-off days are not configured, so every day was counted as a working day.";
            if (late.Count > 0)
                ctx.Add(cal.IsConfigured ? Confidence.Confirmed : Confidence.Indicative, null, month.First().PeriodStart, periodEnd, late.Count, n, "employees",
                    $"{month.Key.Year}-{month.Key.Month:00}: {late.Count} employee(s) were fully paid after the deadline of {deadline:yyyy-MM-dd} (latest {late.Max(p => p.FullyPaidOn):yyyy-MM-dd}).{calNote}",
                    "Employees: " + Evaluators.Codes(late.Select(p => ctx.Facts.Employee(p.EmployeeId)?.EmployeeCode)));
            if (unpaid.Count > 0)
                ctx.Add(Confidence.Indicative, null, month.First().PeriodStart, periodEnd, unpaid.Count, n, "employees",
                    $"{month.Key.Year}-{month.Key.Month:00}: no full payment is recorded in the ERP for {unpaid.Count} employee(s) by {deadline:yyyy-MM-dd}. Payments made outside the ERP are not visible here.",
                    "Employees: " + Evaluators.Codes(unpaid.Select(p => ctx.Facts.Employee(p.EmployeeId)?.EmployeeCode)));
        }
    }
}

public sealed class MinimumWage : EvaluatorBase
{
    public override string Kind => nameof(MinimumWage);
    public override string Description => "Gross (and optionally basic) wage must be at least minGross / minBasic. Uses payroll records; falls back to the current salary record for employees without payroll in the period.";
    public override IReadOnlyList<string> ParameterNames => ["minGross", "minBasic (optional)"];
    public override void Validate(RuleParameters p) { p.RequiredDecimal("minGross", 1); _ = p.OptionalDecimal("minBasic"); }

    public override void Evaluate(RuleContext ctx)
    {
        var minGross = ctx.Parameters.RequiredDecimal("minGross");
        var minBasic = ctx.Parameters.OptionalDecimal("minBasic");
        var withPayroll = new HashSet<Guid>();
        foreach (var p in ctx.Facts.Payroll.Where(p => ctx.Applies(p.PeriodEnd)))
        {
            withPayroll.Add(p.EmployeeId);
            ctx.Evaluated++;
            Check(ctx, p.EmployeeId, p.GrossSalary, p.BasicSalary, minGross, minBasic, p.PeriodStart, p.PeriodEnd, $"payroll {p.Year}-{p.Month:00}");
        }
        foreach (var (emp, days) in Evaluators.DaysInWindow(ctx))
        {
            if (withPayroll.Contains(emp) || !days.Any(d => d.Worked)) continue;
            var e = ctx.Facts.Employee(emp);
            if (e?.CurrentGross is not { } gross) { ctx.Skip("No payroll or salary record"); continue; }
            ctx.Evaluated++;
            Check(ctx, emp, gross, e.CurrentBasic ?? 0, minGross, minBasic, days[0].Date, days[^1].Date, "current salary record");
        }
    }

    private static void Check(RuleContext ctx, Guid emp, decimal gross, decimal basic, decimal minGross, decimal? minBasic,
        DateOnly from, DateOnly to, string source)
    {
        if (gross < minGross)
            ctx.Add(Confidence.Confirmed, emp, from, to, gross, minGross, "BDT", $"Gross wage ৳{gross:0.00} is below the minimum ৳{minGross:0.00}.", $"Source: {source}");
        if (minBasic is { } mb && basic < mb)
            ctx.Add(Confidence.Confirmed, emp, from, to, basic, mb, "BDT", $"Basic wage ৳{basic:0.00} is below the minimum ৳{mb:0.00}.", $"Source: {source}");
    }
}

public sealed class MaternityLeaveMinDays : EvaluatorBase
{
    public override string Kind => nameof(MaternityLeaveMinDays);
    public override string Description => "Approved maternity leave (leave types in leaveCodes, adjacent applications joined) should total at least minDays calendar days. The rule's effective dates are matched against the leave start date.";
    public override IReadOnlyList<string> ParameterNames => ["minDays", "leaveCodes"];
    public override void Validate(RuleParameters p) { p.RequiredInt("minDays", 1, 365); p.RequiredStringList("leaveCodes"); }

    public override void Evaluate(RuleContext ctx)
    {
        var min = ctx.Parameters.RequiredInt("minDays");
        var codes = ctx.Parameters.RequiredStringList("leaveCodes").ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var g in ctx.Facts.Leaves.Where(l => codes.Contains(l.LeaveCode) && l.Status == "Approved").GroupBy(l => l.EmployeeId))
        {
            var segments = new List<(DateOnly From, DateOnly To)>();
            foreach (var l in g.OrderBy(l => l.From))
            {
                if (segments.Count > 0 && l.From <= segments[^1].To.AddDays(1))
                    segments[^1] = (segments[^1].From, l.To > segments[^1].To ? l.To : segments[^1].To);
                else segments.Add((l.From, l.To));
            }
            foreach (var (from, to) in segments.Where(s => ctx.Applies(s.From)))
            {
                if (to >= ctx.Facts.Today) { ctx.Skip("Maternity leave still in progress"); continue; }
                ctx.Evaluated++;
                var days = to.DayNumber - from.DayNumber + 1;
                if (days < min)
                    ctx.Add(Confidence.Indicative, g.Key, from, to, days, min, "days",
                        $"Approved maternity leave from {from:yyyy-MM-dd} to {to:yyyy-MM-dd} is {days} days, less than {min}.",
                        "Check for leave recorded under another type or outside the ERP before treating this as a breach");
            }
        }
    }
}

public sealed class NightWorkWomen : EvaluatorBase
{
    public override string Kind => nameof(NightWorkWomen);
    public override string Description => "Lists women who worked between startTime and endTime. Written consent is required by law but is not stored in the ERP, so these are always Indicative.";
    public override IReadOnlyList<string> ParameterNames => ["startTime", "endTime"];
    public override void Validate(RuleParameters p) { p.RequiredTime("startTime"); p.RequiredTime("endTime"); }

    public override void Evaluate(RuleContext ctx)
    {
        var start = ctx.Parameters.RequiredTime("startTime");
        var end = ctx.Parameters.RequiredTime("endTime");
        foreach (var (emp, days) in Evaluators.DaysInWindow(ctx))
        {
            var e = ctx.Facts.Employee(emp);
            if (string.IsNullOrWhiteSpace(e?.Gender)) { ctx.Skip("Employee gender not recorded"); continue; }
            if (!e.IsFemale) continue;
            ctx.Evaluated++;
            var night = days.Where(d => d.HasBothPunches && Overlaps(d.InTime!.Value, d.OutTime!.Value, start, end)).ToList();
            if (night.Count == 0) continue;
            ctx.Add(Confidence.Indicative, emp, night[0].Date, night[^1].Date, night.Count, null, "days",
                $"Worked during {start:HH\\:mm}–{end:HH\\:mm} on {night.Count} day(s). Written consent must be on file.",
                "Dates: " + string.Join(", ", night.Take(10).Select(d => d.Date.ToString("MM-dd", CultureInfo.InvariantCulture))));
        }
    }

    internal static bool Overlaps(DateTime inTime, DateTime outTime, TimeOnly start, TimeOnly end)
    {
        // The night window starts on the in-day (or the day before) and ends on the following morning.
        for (var day = DateOnly.FromDateTime(inTime).AddDays(-1); day <= DateOnly.FromDateTime(outTime); day = day.AddDays(1))
        {
            var ws = day.ToDateTime(start);
            var we = end > start ? day.ToDateTime(end) : day.AddDays(1).ToDateTime(end);
            if (inTime < we && outTime > ws) return true;
        }
        return false;
    }
}

public sealed class AgeBelow : EvaluatorBase
{
    public override string Kind => nameof(AgeBelow);
    public override string Description => "Employees who worked while younger than belowYears. mode = Prohibited (Confirmed finding) or Conditional (Indicative: allowed with conditions such as a fitness certificate, which the ERP does not hold).";
    public override IReadOnlyList<string> ParameterNames => ["belowYears", "mode"];
    public override void Validate(RuleParameters p)
    {
        p.RequiredInt("belowYears", 1, 30);
        if (p.OptionalString("mode") is not ("Prohibited" or "Conditional"))
            throw new RuleConfigurationException("Parameter 'mode' must be Prohibited or Conditional.");
    }

    public override void Evaluate(RuleContext ctx)
    {
        var below = ctx.Parameters.RequiredInt("belowYears");
        var prohibited = ctx.Parameters.OptionalString("mode") == "Prohibited";
        foreach (var (emp, days) in Evaluators.DaysInWindow(ctx))
        {
            var first = days.FirstOrDefault(d => d.Worked);
            if (first is null) continue;
            var e = ctx.Facts.Employee(emp);
            if (e?.DateOfBirth is not { } dob) { ctx.Skip("Date of birth not recorded"); continue; }
            ctx.Evaluated++;
            var age = first.Date.Year - dob.Year - (first.Date < dob.AddYears(first.Date.Year - dob.Year) ? 1 : 0);
            if (age >= below) continue;
            ctx.Add(prohibited ? Confidence.Confirmed : Confidence.Indicative, emp, first.Date, days[^1].Date, age, below, "years",
                prohibited
                    ? $"Worked on {first.Date:yyyy-MM-dd} at age {age}, below the minimum age of {below}."
                    : $"Worked at age {age} (under {below}). Fitness certificate and hour limits for young workers must be verified.",
                $"Date of birth {dob:yyyy-MM-dd} (HR record)");
        }
    }
}

public sealed class MissingPunch : EvaluatorBase
{
    public override string Kind => nameof(MissingPunch);
    public override string Description => "Data quality: days marked as attended without both punches. These days cannot be used to verify hours.";
    public override IReadOnlyList<string> ParameterNames => [];
    public override void Validate(RuleParameters p) { }

    public override void Evaluate(RuleContext ctx)
    {
        foreach (var (emp, days) in Evaluators.DaysInWindow(ctx))
        {
            ctx.Evaluated++;
            var gaps = days.Where(d => d.IsIncompleteAttendance).ToList();
            if (gaps.Count == 0) continue;
            ctx.Add(Confidence.Confirmed, emp, gaps[0].Date, gaps[^1].Date, gaps.Count, null, "days",
                $"{gaps.Count} day(s) recorded as attended without both an in and an out punch.",
                "Dates: " + string.Join(", ", gaps.Take(10).Select(d => d.Date.ToString("MM-dd", CultureInfo.InvariantCulture))));
        }
    }
}

public sealed class UnexplainedCorrection : EvaluatorBase
{
    public override string Kind => nameof(UnexplainedCorrection);
    public override string Description => "Data quality: manual attendance or payroll corrections saved without a reason or remark. Changes made by attendance reprocessing are not counted.";
    public override IReadOnlyList<string> ParameterNames => [];
    public override void Validate(RuleParameters p) { }

    public override void Evaluate(RuleContext ctx)
    {
        foreach (var g in ctx.Facts.Corrections.Where(c => ctx.Applies(c.Date) && c.Source == "Manual").GroupBy(c => c.EmployeeId))
        {
            ctx.Evaluated += g.Count();
            var bad = g.Where(c => string.IsNullOrWhiteSpace(c.Reason)).OrderBy(c => c.Date).ToList();
            if (bad.Count == 0) continue;
            ctx.Add(Confidence.Confirmed, g.Key, bad[0].Date, bad[^1].Date, bad.Count, null, "corrections",
                $"{bad.Count} correction(s) have no recorded reason.",
                string.Join("; ", bad.Take(5).Select(c => $"{c.Date:MM-dd} {c.Domain} {c.ChangedFields} by {c.ChangedBy ?? "unknown"}")));
        }
    }
}

public sealed class PayrollCoverage : EvaluatorBase
{
    public override string Kind => nameof(PayrollCoverage);
    public override string Description => "Data quality: employees with attendance in a processed payroll month but no payroll record for that month.";
    public override IReadOnlyList<string> ParameterNames => [];
    public override void Validate(RuleParameters p) { }

    public override void Evaluate(RuleContext ctx)
    {
        foreach (var month in ctx.Facts.Payroll.GroupBy(p => (p.Year, p.Month)))
        {
            var start = month.First().PeriodStart;
            var end = month.First().PeriodEnd;
            if (!ctx.Applies(end)) continue;
            var paid = month.Select(p => p.EmployeeId).ToHashSet();
            var worked = ctx.Facts.DaysByEmployee
                .Where(kv => kv.Value.Any(d => d.Date >= start && d.Date <= end && d.Worked))
                .Select(kv => kv.Key).ToList();
            ctx.Evaluated += worked.Count;
            var missing = worked.Where(e => !paid.Contains(e)).ToList();
            if (missing.Count == 0) continue;
            ctx.Add(Confidence.Indicative, null, start, end, missing.Count, null, "employees",
                $"{month.Key.Year}-{month.Key.Month:00}: {missing.Count} employee(s) have attendance but no payroll record.",
                "Employees: " + Evaluators.Codes(missing.Select(e => ctx.Facts.Employee(e)?.EmployeeCode)));
        }
    }
}
