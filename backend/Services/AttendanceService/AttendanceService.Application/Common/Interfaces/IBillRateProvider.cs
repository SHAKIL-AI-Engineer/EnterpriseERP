namespace AttendanceService.Application.Common.Interfaces;

/// <summary>Night and holiday bill rates for one designation; null uses the card's default.</summary>
public sealed record DesignationBillRate(decimal? NightRate, decimal? HolidayRate);

/// <summary>
/// Night and holiday bill rates from the company's payroll policy, with per-designation overrides, and how each
/// bill is paid: "Daily" from the bill sheet, or "Salary" (added to the monthly salary by payroll).
/// </summary>
public sealed record BillRateCard(
    decimal NightRate,
    decimal HolidayRate,
    string NightPayMode,
    string HolidayPayMode,
    IReadOnlyDictionary<string, DesignationBillRate> ByDesignation)
{
    /// <summary>Rates used when the company has no payroll policy (the amounts used before policies set them).</summary>
    public static BillRateCard Defaults { get; } = new(100m, 150m, "Daily", "Daily", new Dictionary<string, DesignationBillRate>());

    /// <summary>Designation names match case- and space-insensitively (same rule as payroll policies).</summary>
    public static string Key(string? designation) =>
        string.Join(' ', (designation ?? string.Empty).Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToUpperInvariant();

    public decimal NightRateFor(string? designation) =>
        ByDesignation.TryGetValue(Key(designation), out var r) && r.NightRate is { } v ? v : NightRate;

    public decimal HolidayRateFor(string? designation) =>
        ByDesignation.TryGetValue(Key(designation), out var r) && r.HolidayRate is { } v ? v : HolidayRate;

    /// <summary>"Daily" or "Salary" for a bill type (Night, Holiday); other bills are always daily.</summary>
    public string PayModeFor(string billType) => billType switch
    {
        "Night" => NightPayMode,
        "Holiday" => HolidayPayMode,
        _ => "Daily",
    };
}

public interface IBillRateProvider
{
    Task<BillRateCard> GetAsync(Guid companyId, DateOnly date, CancellationToken cancellationToken = default);
}
