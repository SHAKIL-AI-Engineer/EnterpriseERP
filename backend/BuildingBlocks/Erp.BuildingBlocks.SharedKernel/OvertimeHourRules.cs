namespace Erp.BuildingBlocks.SharedKernel;

public static class OvertimeHourRules
{
    /// <summary>Compliance users may see at most 2 hours of overtime per attendance day.</summary>
    public const int ComplianceMaximumOvertimeMinutesPerDay = 120;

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
