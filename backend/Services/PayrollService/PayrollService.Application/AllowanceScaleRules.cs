using System.Globalization;
using System.Text.Json;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application;

/// <summary>Validation, timeline upkeep and month resolution for allowance scales.</summary>
public static class AllowanceScaleRules
{
    private static readonly JsonSerializerOptions SnapshotOptions = new(JsonSerializerDefaults.Web);

    public static bool IsActive(PayrollAllowanceScale x) => string.Equals(x.Status, "Active", StringComparison.OrdinalIgnoreCase);

    public static string NormalizeCode(string? code) =>
        new string((code ?? string.Empty).Trim().ToUpperInvariant().Select(c => char.IsLetterOrDigit(c) ? c : '_').ToArray());

    public static DateOnly MonthStart(DateOnly date) => new(date.Year, date.Month, 1);

    public static string MonthLabel(DateOnly? date) =>
        date is { } d ? d.ToString("MMMM yyyy", CultureInfo.InvariantCulture) : "running";

    public static List<string> Validate(UpsertAllowanceScaleRequest r)
    {
        var errors = new List<string>();
        var code = NormalizeCode(r.Code);
        if (code.Length == 0) errors.Add("Code is required.");
        if (code.Length > 60) errors.Add("Code must be 60 characters or fewer.");
        if (string.IsNullOrWhiteSpace(r.Name)) errors.Add("Name is required.");
        if (r.Name?.Trim().Length > 150) errors.Add("Name must be 150 characters or fewer.");
        if (r.EffectiveFrom.Year is < 2000 or > 2100) errors.Add("Effective month must be between 2000 and 2100.");
        if (r.MedicalAllowance < 0 || r.ConveyanceAllowance < 0 || r.FoodAllowance < 0) errors.Add("Allowances cannot be negative.");
        if (r.BasicDivisor is <= 0 or > 10) errors.Add("Basic divisor must be more than 0 and at most 10.");
        if (r.Notes?.Length > 500) errors.Add("Notes must be 500 characters or fewer.");
        return errors;
    }

    public static void Apply(UpsertAllowanceScaleRequest r, PayrollAllowanceScale x)
    {
        x.CompanyId = r.CompanyId;
        x.Code = NormalizeCode(r.Code);
        x.Name = r.Name.Trim();
        x.EffectiveFrom = MonthStart(r.EffectiveFrom);
        x.MedicalAllowance = r.MedicalAllowance;
        x.ConveyanceAllowance = r.ConveyanceAllowance;
        x.FoodAllowance = r.FoodAllowance;
        x.BasicDivisor = r.BasicDivisor;
        x.Notes = string.IsNullOrWhiteSpace(r.Notes) ? null : r.Notes.Trim();
    }

    public static string Snapshot(PayrollAllowanceScale x) => JsonSerializer.Serialize(new
    {
        x.CompanyId,
        x.Code,
        x.Name,
        x.EffectiveFrom,
        x.EffectiveTo,
        x.MedicalAllowance,
        x.ConveyanceAllowance,
        x.FoodAllowance,
        TotalAllowance = x.MedicalAllowance + x.ConveyanceAllowance + x.FoodAllowance,
        x.BasicDivisor,
        x.Status,
        x.Notes,
    }, SnapshotOptions);

    public static AllowanceScaleDto ToDto(PayrollAllowanceScale x) => new(
        x.Id, x.CompanyId, x.Code, x.Name, x.EffectiveFrom, x.EffectiveTo,
        x.MedicalAllowance, x.ConveyanceAllowance, x.FoodAllowance,
        x.MedicalAllowance + x.ConveyanceAllowance + x.FoodAllowance,
        x.BasicDivisor, x.Status, x.Notes, x.Version, x.CreatedAt, x.UpdatedAt);

    /// <summary>
    /// Re-links one scope's active scales so each ends the day before the next one starts and the newest runs
    /// open-ended. Returns the scales whose "salary in last" changed, with the previous value.
    /// </summary>
    public static List<(PayrollAllowanceScale Scale, DateOnly? Previous)> RecalculateTimeline(IEnumerable<PayrollAllowanceScale> scopeScales)
    {
        var active = scopeScales.Where(IsActive).OrderBy(x => x.EffectiveFrom).ToList();
        var changed = new List<(PayrollAllowanceScale, DateOnly?)>();
        for (var i = 0; i < active.Count; i++)
        {
            DateOnly? to = i + 1 < active.Count ? active[i + 1].EffectiveFrom.AddDays(-1) : null;
            if (active[i].EffectiveTo != to)
            {
                changed.Add((active[i], active[i].EffectiveTo));
                active[i].EffectiveTo = to;
            }
        }

        return changed;
    }

    /// <summary>Company scale covering the date, else the all-company scale, else null.</summary>
    public static PayrollAllowanceScale? Resolve(IEnumerable<PayrollAllowanceScale> scales, Guid? companyId, DateOnly date)
    {
        var covering = scales
            .Where(IsActive)
            .Where(x => x.EffectiveFrom <= date && (!x.EffectiveTo.HasValue || x.EffectiveTo.Value >= date))
            .ToList();
        return covering.Where(x => companyId.HasValue && x.CompanyId == companyId).OrderByDescending(x => x.EffectiveFrom).FirstOrDefault()
               ?? covering.Where(x => x.CompanyId is null).OrderByDescending(x => x.EffectiveFrom).FirstOrDefault();
    }

    /// <summary>Allowances to use for a payroll month: the scale in force, or the policy's amounts as fallback.</summary>
    public static AllowanceAmounts ResolveAmounts(IPayrollDbContext db, Guid companyId, DateOnly monthStart, PayrollPolicyTemplate template)
    {
        var candidates = db.PayrollAllowanceScales
            .Where(x => x.Status == "Active" && (x.CompanyId == null || x.CompanyId == companyId) && x.EffectiveFrom <= monthStart)
            .ToList();
        var scale = Resolve(candidates, companyId, monthStart);
        return scale is null ? AllowanceAmounts.FromPolicy(template) : AllowanceAmounts.FromScale(scale);
    }
}
