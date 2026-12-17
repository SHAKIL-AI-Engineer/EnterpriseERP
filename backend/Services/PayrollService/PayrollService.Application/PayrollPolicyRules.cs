using System.Text.Json;
using System.Text.RegularExpressions;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application;

/// <summary>Validation, mapping and snapshots for editable payroll policy templates.</summary>
public static partial class PayrollPolicyRules
{
    public static readonly string[] ComplianceModes = ["FullCompliance", "NonCompliance"];
    public static readonly string[] OtBases = ["Basic", "Gross", "Fixed"];
    public static readonly string[] AbsentBases = ["Basic", "Gross"];
    public static readonly string[] AbsentDayDivisors = ["FixedDays", "CalendarDays"];
    public static readonly string[] MonthDayTypes = ["FixedDays", "CalendarDays", "WorkingDays"];
    public static readonly string[] Statuses = ["Active", "Inactive"];
    public static readonly string[] BillPayModes = ["Daily", "Salary"];
    /// <summary>Generous: HR has hundreds of designations, and only rows with a rate are stored.</summary>
    public const int MaxDesignationRates = 5000;

    private static readonly JsonSerializerOptions SnapshotJson = new(JsonSerializerDefaults.Web);

    [GeneratedRegex("^[A-Z0-9_]{3,80}$")]
    private static partial Regex CodePattern();

    public static string NormalizeCode(string? code) => (code ?? string.Empty).Trim().ToUpperInvariant().Replace(' ', '_');

    public static List<string> Validate(UpsertPayrollPolicyTemplateRequest r, bool isCreate)
    {
        var errors = new List<string>();
        if (isCreate && !CodePattern().IsMatch(NormalizeCode(r.PolicyCode)))
            errors.Add("Policy code must be 3-80 characters: letters, digits and underscores.");
        if (string.IsNullOrWhiteSpace(r.PolicyName) || r.PolicyName.Trim().Length > 200)
            errors.Add("Policy name is required (max 200 characters).");
        if (r.Description?.Length > 500)
            errors.Add("Description must be 500 characters or fewer.");

        CheckOption(errors, "Compliance mode", r.ComplianceMode, ComplianceModes);
        CheckOption(errors, "OT base", r.OtBase, OtBases);
        CheckOption(errors, "Absent base", r.AbsentBase, AbsentBases);
        CheckOption(errors, "Absent day divisor", r.AbsentDayDivisor, AbsentDayDivisors);
        CheckOption(errors, "Month day calculation", r.MonthDayCalculationType, MonthDayTypes);

        if (r.FixedMedical < 0 || r.FixedFood < 0 || r.FixedConveyance < 0)
            errors.Add("Fixed allowances cannot be negative.");
        if (r.BasicDivisor <= 0 || r.BasicDivisor > 10)
            errors.Add("Basic divisor must be greater than 0 and at most 10.");
        if (Is(r.MonthDayCalculationType, "FixedDays") && r.FixedMonthDays is not (>= 1 and <= 31))
            errors.Add("Fixed month days must be between 1 and 31.");
        if (Is(r.AbsentDayDivisor, "FixedDays") && r.FixedAbsentDays is not (>= 1 and <= 31))
            errors.Add("Fixed absent days must be between 1 and 31.");
        if (r.AllowOvertime && !Is(r.OtBase, "Fixed"))
        {
            if (r.OtDivisor <= 0) errors.Add("OT divisor must be greater than 0.");
            if (r.OtMultiplier <= 0 || r.OtMultiplier > 10) errors.Add("OT multiplier must be greater than 0 and at most 10.");
        }
        if (r.AttendanceBonusAmount < 0 || r.AllowedLateDaysForBonus < 0 || r.TiffinRatePerDay < 0 || r.NightBillRatePerDay < 0 ||
            r.HolidayBillRatePerDay < 0)
            errors.Add("Bonus and allowance rates cannot be negative.");
        CheckOption(errors, "Night bill payment", r.NightBillPayMode, BillPayModes);
        CheckOption(errors, "Holiday bill payment", r.HolidayBillPayMode, BillPayModes);

        // Rows with no amount use the defaults and are not stored, so they never count against the limit.
        var rates = (r.DesignationRates ?? []).Where(HasAnyRate).ToList();
        if (rates.Count > MaxDesignationRates)
            errors.Add($"At most {MaxDesignationRates} designation rates per policy.");
        if (rates.Any(x => string.IsNullOrWhiteSpace(x.Designation) || x.Designation.Trim().Length > 150))
            errors.Add("Every designation rate needs a designation name (max 150 characters).");
        var duplicate = rates.Where(x => !string.IsNullOrWhiteSpace(x.Designation))
            .GroupBy(x => DesignationKey(x.Designation)).FirstOrDefault(g => g.Count() > 1);
        if (duplicate is not null)
            errors.Add($"Designation \"{duplicate.First().Designation.Trim()}\" is listed more than once.");
        if (rates.Any(x => x.AttendanceBonus < 0 || x.NightBillRate < 0 || x.HolidayBillRate < 0))
            errors.Add("Designation rates cannot be negative.");
        return errors;
    }

    public static void Apply(UpsertPayrollPolicyTemplateRequest r, PayrollPolicyTemplate t)
    {
        t.PolicyName = r.PolicyName.Trim();
        t.Description = string.IsNullOrWhiteSpace(r.Description) ? null : r.Description.Trim();
        t.ComplianceMode = Canonical(r.ComplianceMode, ComplianceModes);
        t.FixedMedical = r.FixedMedical;
        t.FixedFood = r.FixedFood;
        t.FixedConveyance = r.FixedConveyance;
        t.BasicDivisor = r.BasicDivisor;
        t.MonthDayCalculationType = Canonical(r.MonthDayCalculationType, MonthDayTypes);
        t.FixedMonthDays = t.MonthDayCalculationType == "FixedDays" ? r.FixedMonthDays : null;
        t.OtBase = Canonical(r.OtBase, OtBases);
        t.OtDivisor = r.OtDivisor > 0 ? r.OtDivisor : 208;
        t.OtMultiplier = r.OtMultiplier > 0 ? r.OtMultiplier : 2;
        t.AbsentBase = Canonical(r.AbsentBase, AbsentBases);
        t.AbsentDayDivisor = Canonical(r.AbsentDayDivisor, AbsentDayDivisors);
        t.FixedAbsentDays = t.AbsentDayDivisor == "FixedDays" ? r.FixedAbsentDays : null;
        t.RequireAttendanceApproval = r.RequireAttendanceApproval;
        t.AllowAbsentDeduction = r.AllowAbsentDeduction;
        t.AllowLateDeduction = r.AllowLateDeduction;
        t.AllowOvertime = r.AllowOvertime;
        t.AllowTiffinBill = r.AllowTiffinBill;
        t.AllowNightBill = r.AllowNightBill;
        t.AllowAttendanceBonus = r.AllowAttendanceBonus;
        t.AllowEarnLeaveEncashment = r.AllowEarnLeaveEncashment;
        t.AllowFestivalBonus = r.AllowFestivalBonus;
        t.AttendanceBonusAmount = r.AttendanceBonusAmount;
        t.AllowedLateDaysForBonus = r.AllowedLateDaysForBonus;
        t.TiffinRatePerDay = r.TiffinRatePerDay;
        t.NightBillRatePerDay = r.NightBillRatePerDay;
        t.HolidayBillRatePerDay = r.HolidayBillRatePerDay;
        t.NightBillPayMode = Canonical(r.NightBillPayMode, BillPayModes);
        t.HolidayBillPayMode = Canonical(r.HolidayBillPayMode, BillPayModes);
        // "Night bill in salary" is the pay mode; the old flag follows it so existing readers stay correct.
        t.AllowNightBill = t.NightBillPayMode == "Salary";
        t.DesignationRatesJson = JsonSerializer.Serialize(
            (r.DesignationRates ?? [])
                .Where(x => !string.IsNullOrWhiteSpace(x.Designation))
                .Select(x => new DesignationRateDto(x.Designation.Trim(), x.AttendanceBonus, x.NightBillRate, x.HolidayBillRate))
                .Where(x => x.AttendanceBonus is not null || x.NightBillRate is not null || x.HolidayBillRate is not null)
                .OrderBy(x => x.Designation, StringComparer.OrdinalIgnoreCase)
                .ToList(),
            SnapshotJson);
    }

    private static bool HasAnyRate(DesignationRateDto x) =>
        x.AttendanceBonus is not null || x.NightBillRate is not null || x.HolidayBillRate is not null;

    /// <summary>Designation names match case- and space-insensitively.</summary>
    public static string DesignationKey(string? designation) =>
        string.Join(' ', (designation ?? string.Empty).Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToUpperInvariant();

    public static IReadOnlyList<DesignationRateDto> DesignationRates(PayrollPolicyTemplate t)
    {
        if (string.IsNullOrWhiteSpace(t.DesignationRatesJson)) return [];
        try
        {
            return JsonSerializer.Deserialize<List<DesignationRateDto>>(t.DesignationRatesJson, SnapshotJson) ?? [];
        }
        catch (JsonException)
        {
            return [];
        }
    }

    /// <summary>The policy's rates with per-designation overrides, for one lookup per employee.</summary>
    public static PolicyRateCard RateCard(PayrollPolicyTemplate t) => new(
        t.AttendanceBonusAmount,
        t.NightBillRatePerDay,
        t.HolidayBillRatePerDay,
        Canonical(t.NightBillPayMode, BillPayModes),
        Canonical(t.HolidayBillPayMode, BillPayModes),
        DesignationRates(t)
            .GroupBy(x => DesignationKey(x.Designation))
            .ToDictionary(g => g.Key, g => g.First()));

    /// <summary>A template built from an unsaved request, for previews.</summary>
    public static PayrollPolicyTemplate FromRequest(UpsertPayrollPolicyTemplateRequest r)
    {
        var t = new PayrollPolicyTemplate { PolicyCode = NormalizeCode(r.PolicyCode) };
        Apply(r, t);
        return t;
    }

    /// <summary>Rates the payroll run takes from the policy.</summary>
    public static PayrollCalculationInputs Inputs(PayrollPolicyTemplate t) => new(
        AttendanceBonusAmount: t.AttendanceBonusAmount,
        AllowedLateLimit: t.AllowedLateDaysForBonus,
        TiffinRate: t.TiffinRatePerDay,
        NightBillRate: t.NightBillRatePerDay);

    public static string Snapshot(PayrollPolicyTemplate t) => JsonSerializer.Serialize(new
    {
        t.PolicyCode, t.PolicyName, t.Version, t.Status, t.Description, t.ComplianceMode,
        t.FixedMedical, t.FixedFood, t.FixedConveyance, t.BasicDivisor,
        t.MonthDayCalculationType, t.FixedMonthDays,
        t.OtBase, t.OtDivisor, t.OtMultiplier,
        t.AbsentBase, t.AbsentDayDivisor, t.FixedAbsentDays,
        t.RequireAttendanceApproval, t.AllowAbsentDeduction, t.AllowLateDeduction, t.AllowOvertime,
        t.AllowTiffinBill, t.AllowNightBill, t.AllowAttendanceBonus, t.AllowEarnLeaveEncashment, t.AllowFestivalBonus,
        t.AttendanceBonusAmount, t.AllowedLateDaysForBonus, t.TiffinRatePerDay, t.NightBillRatePerDay,
        t.HolidayBillRatePerDay, t.NightBillPayMode, t.HolidayBillPayMode,
        DesignationRates = DesignationRates(t),
    }, SnapshotJson);

    public static PayrollPolicyTemplateDto ToDto(PayrollPolicyTemplate t, int assignedCompanyCount = 0) => new(
        t.Id, t.PolicyCode, t.PolicyName, t.Version, t.ComplianceMode,
        t.OtBase, t.OtDivisor, t.OtMultiplier, t.AbsentBase, t.AbsentDayDivisor, t.MonthDayCalculationType,
        t.RequireAttendanceApproval, BuildSummary(t),
        t.Status, t.Description, t.FixedMedical, t.FixedFood, t.FixedConveyance, t.BasicDivisor,
        t.FixedAbsentDays, t.FixedMonthDays,
        t.AllowAbsentDeduction, t.AllowLateDeduction, t.AllowOvertime, t.AllowTiffinBill, t.AllowNightBill,
        t.AllowAttendanceBonus, t.AllowEarnLeaveEncashment, t.AllowFestivalBonus,
        t.AttendanceBonusAmount, t.AllowedLateDaysForBonus, t.TiffinRatePerDay, t.NightBillRatePerDay,
        assignedCompanyCount, t.CreatedAt, t.UpdatedAt,
        HolidayBillRatePerDay: t.HolidayBillRatePerDay,
        NightBillPayMode: Canonical(t.NightBillPayMode, BillPayModes),
        HolidayBillPayMode: Canonical(t.HolidayBillPayMode, BillPayModes),
        DesignationRates: DesignationRates(t));

    public static string BuildSummary(PayrollPolicyTemplate t)
    {
        var fixedTotal = t.FixedMedical + t.FixedFood + t.FixedConveyance;
        var structure = $"Basic = (Gross - {fixedTotal:0.##}) / {t.BasicDivisor:0.####}";
        var ot = !t.AllowOvertime
            ? "OT off"
            : t.OtBase.ToUpperInvariant() switch
            {
                "GROSS" => $"OT = Gross / {t.OtDivisor:0.##} x {t.OtMultiplier:0.##}",
                "FIXED" => "OT = fixed rate per hour (set per company)",
                _ => $"OT = Basic / {t.OtDivisor:0.##} x {t.OtMultiplier:0.##}",
            };
        var absentDays = t.AbsentDayDivisor == "FixedDays" ? $"{t.FixedAbsentDays ?? 30}" : "calendar days";
        var absent = t.AllowAbsentDeduction ? $"Absent = {t.AbsentBase} / {absentDays}" : "No absent deduction";
        var month = t.MonthDayCalculationType == "FixedDays" ? $"{t.FixedMonthDays ?? 30}-day month" : t.MonthDayCalculationType switch
        {
            "WorkingDays" => "working-day month",
            _ => "calendar-day month",
        };
        return $"{structure}; {ot}; {absent}; {month}";
    }

    private static void CheckOption(List<string> errors, string label, string? value, string[] allowed)
    {
        if (!allowed.Any(a => Is(value, a)))
            errors.Add($"{label} must be one of: {string.Join(", ", allowed)}.");
    }

    private static bool Is(string? value, string expected) => string.Equals(value?.Trim(), expected, StringComparison.OrdinalIgnoreCase);

    private static string Canonical(string? value, string[] allowed) => allowed.FirstOrDefault(a => Is(value, a)) ?? allowed[0];
}

/// <summary>Policy rates with per-designation overrides. Unknown or blank designations get the policy default.</summary>
public sealed record PolicyRateCard(
    decimal DefaultAttendanceBonus,
    decimal DefaultNightBillRate,
    decimal DefaultHolidayBillRate,
    string NightBillPayMode,
    string HolidayBillPayMode,
    IReadOnlyDictionary<string, DesignationRateDto> ByDesignation)
{
    public bool NightBillInSalary => NightBillPayMode == "Salary";
    public bool HolidayBillInSalary => HolidayBillPayMode == "Salary";

    private DesignationRateDto? For(string? designation) =>
        ByDesignation.TryGetValue(PayrollPolicyRules.DesignationKey(designation), out var rate) ? rate : null;

    public decimal AttendanceBonusFor(string? designation) => For(designation)?.AttendanceBonus ?? DefaultAttendanceBonus;
    public decimal NightBillRateFor(string? designation) => For(designation)?.NightBillRate ?? DefaultNightBillRate;
    public decimal HolidayBillRateFor(string? designation) => For(designation)?.HolidayBillRate ?? DefaultHolidayBillRate;
}
