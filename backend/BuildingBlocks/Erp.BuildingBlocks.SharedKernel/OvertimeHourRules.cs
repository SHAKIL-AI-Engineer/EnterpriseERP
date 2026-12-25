namespace Erp.BuildingBlocks.SharedKernel;

public static class OvertimeHourRules
{
    /// <summary>Compliance users may see at most 2 hours of overtime per attendance day.</summary>
    public const int ComplianceMaximumOvertimeMinutesPerDay = 120;

    /// <summary>Standard working day length used for Compliance read-time totals (8 hours).</summary>
    public const int ComplianceStandardWorkingMinutesPerDay = 480;

    /// <summary>
    /// Compliance display cap for total worked hours: standard day (8 h) + capped OT (2 h).
    /// </summary>
    public const int ComplianceMaximumTotalWorkingMinutesPerDay =
        ComplianceStandardWorkingMinutesPerDay + ComplianceMaximumOvertimeMinutesPerDay;

    /// <summary>
    /// Resolves total worked minutes shown to the caller. When
    /// <paramref name="capAtComplianceLimit"/> is set, the display-only total is capped at
    /// standard work + 2 h OT (600 minutes); nothing is written back to the database.
    /// </summary>
    public static int ResolveWorkingMinutes(int workingMinutes, bool capAtComplianceLimit = false)
    {
        var nonNegative = Math.Max(0, workingMinutes);
        return capAtComplianceLimit
            ? Math.Min(nonNegative, ComplianceMaximumTotalWorkingMinutesPerDay)
            : nonNegative;
    }

    /// <summary>
    /// Converts OT minutes to whole hours using the bucket rule:
    /// 0–44 min = 0 hr, 45–104 = 1 hr, then +1 hr per additional 60 min.
    /// Equivalent to: IF(minutes &lt; 45, 0, INT((minutes - 45) / 60) + 1)
    /// </summary>
    public static int ConvertMinutesToHours(int otMinutes) =>
        otMinutes < 45 ? 0 : ((otMinutes - 45) / 60) + 1;

    /// <summary>
    /// Resolves the OT hours shown to the caller. When
    /// <paramref name="capAtComplianceLimit"/> is set, the stored minutes are capped
    /// in memory at <see cref="ComplianceMaximumOvertimeMinutesPerDay"/> before the
    /// bucket rule runs; nothing is written back to the database.
    /// </summary>
    public static int ResolveOtHours(int otMinutes, bool isOtEnabled, bool capAtComplianceLimit = false)
    {
        if (!isOtEnabled)
        {
            return 0;
        }

        if (capAtComplianceLimit)
        {
            otMinutes = Math.Min(otMinutes, ComplianceMaximumOvertimeMinutesPerDay);
        }

        return ConvertMinutesToHours(otMinutes);
    }
}
