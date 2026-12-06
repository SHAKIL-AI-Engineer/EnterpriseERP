using AttendanceService.Domain.Enums;

namespace AttendanceService.Domain.Entities;

/// <summary>
/// Audit header for one "Custom Attendance" bulk date-range application
/// (outside duty, training, tour, factory event...).
/// </summary>
public sealed class CustomAttendanceBatch
{
    public Guid Id { get; set; }
    public Guid CompanyId { get; set; }
    public DateTime FromDate { get; set; }
    public DateTime ToDate { get; set; }
    public CustomAttendanceCategory Category { get; set; }
    public CustomAttendanceMode Mode { get; set; }
    public TimeSpan? InTime { get; set; }
    public TimeSpan? OutTime { get; set; }
    public AttendanceStatus? Status { get; set; }
    public string Reason { get; set; } = string.Empty;
    public bool SkipWeeklyOff { get; set; }
    public bool SkipHolidays { get; set; }
    public bool OverwriteExisting { get; set; }
    public int EmployeeCount { get; set; }
    public int CreatedCount { get; set; }
    public int UpdatedCount { get; set; }
    public int SkippedCount { get; set; }
    public bool IsReverted { get; set; }
    public DateTimeOffset? RevertedAt { get; set; }
    public Guid? RevertedBy { get; set; }
    public Guid? CreatedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public List<CustomAttendanceBatchItem> Items { get; set; } = [];
}

/// <summary>
/// One employee/day touched by a batch, with the values the attendance row had
/// before the batch so the batch can be reverted.
/// </summary>
public sealed class CustomAttendanceBatchItem
{
    public Guid Id { get; set; }
    public Guid BatchId { get; set; }
    public Guid CompanyId { get; set; }
    public Guid EmployeeId { get; set; }
    public string EmployeeID { get; set; } = string.Empty;
    public DateTime AttendanceDate { get; set; }
    public Guid DailyAttendanceId { get; set; }
    public bool WasCreated { get; set; }
    public string? PreviousStateJson { get; set; }
    public AttendanceStatus ResultStatus { get; set; }

    public CustomAttendanceBatch? Batch { get; set; }
}
