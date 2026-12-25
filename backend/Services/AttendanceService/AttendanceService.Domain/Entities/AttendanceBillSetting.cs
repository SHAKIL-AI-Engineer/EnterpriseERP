namespace AttendanceService.Domain.Entities;

/// <summary>A company's bill sheet rules. A company without a row uses the defaults.</summary>
public sealed class AttendanceBillSetting
{
    public static readonly TimeOnly DefaultNightBillCutoff = new(20, 0);

    public Guid CompanyId { get; set; }
    /// <summary>Night bill: out punch at or after this time on the attendance day (an out after midnight also counts).</summary>
    public TimeOnly NightBillCutoff { get; set; } = DefaultNightBillCutoff;
    public string? UpdatedBy { get; set; }
    public DateTime UpdatedAt { get; set; }
}
