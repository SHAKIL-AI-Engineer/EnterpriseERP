namespace AttendanceService.Application.Features.CustomAttendance;

/// <summary>Request body shared by preview and apply.</summary>
public sealed class CustomAttendanceRequest
{
    public Guid CompanyId { get; set; }
    public DateTime FromDate { get; set; }
    public DateTime ToDate { get; set; }

    /// <summary>OutsideDuty, Training, Tour, FactoryEvent or Other.</summary>
    public string Category { get; set; } = "OutsideDuty";

    /// <summary>Time (fixed in/out) or Status (forced status).</summary>
    public string Mode { get; set; } = "Time";

    /// <summary>"HH:mm" or "HH:mm:ss".</summary>
    public string? InTime { get; set; }
    public string? OutTime { get; set; }

    /// <summary>Status mode: ManualPresent, Present, Leave, LeaveWithoutPay or Absent.</summary>
    public string? Status { get; set; }

    public string Reason { get; set; } = string.Empty;
    public bool SkipWeeklyOff { get; set; } = true;
    public bool SkipHolidays { get; set; } = true;
    public bool OverwriteExisting { get; set; }

    public Guid? DepartmentId { get; set; }
    public Guid? SectionId { get; set; }
    public Guid? DesignationId { get; set; }
    public Guid? GroupId { get; set; }
    public string? LineName { get; set; }

    /// <summary>Explicit employee IDs (codes). When given, only these employees are used.</summary>
    public List<string>? EmployeeIDs { get; set; }
}

public sealed record CustomAttendancePreviewRowDto(
    Guid EmployeeGuid,
    string EmployeeID,
    string EmployeeName,
    string? DepartmentName,
    string? SectionName,
    string? DesignationName,
    DateTime AttendanceDate,
    string DayType,
    string? ShiftName,
    string Action,
    string? SkipReason,
    string? CurrentStatus,
    DateTime? CurrentInTime,
    DateTime? CurrentOutTime,
    DateTime? NewInTime,
    DateTime? NewOutTime,
    string? NewStatus);

public sealed record CustomAttendanceSkipCountDto(string Reason, int Count);

public sealed record CustomAttendancePreviewDto(
    int EmployeeCount,
    int DayCount,
    int TotalCells,
    int CreateCount,
    int UpdateCount,
    int SkipCount,
    IReadOnlyList<CustomAttendanceSkipCountDto> SkipBreakdown,
    IReadOnlyList<CustomAttendancePreviewRowDto> Rows,
    bool RowsTruncated);

public sealed record CustomAttendanceApplyResultDto(
    Guid BatchId,
    int EmployeeCount,
    int CreatedCount,
    int UpdatedCount,
    int SkippedCount,
    IReadOnlyList<CustomAttendanceSkipCountDto> SkipBreakdown);

public sealed record CustomAttendanceBatchDto(
    Guid Id,
    DateTime FromDate,
    DateTime ToDate,
    string Category,
    string Mode,
    string? InTime,
    string? OutTime,
    string? Status,
    string Reason,
    bool SkipWeeklyOff,
    bool SkipHolidays,
    bool OverwriteExisting,
    int EmployeeCount,
    int CreatedCount,
    int UpdatedCount,
    int SkippedCount,
    bool IsReverted,
    DateTimeOffset? RevertedAt,
    Guid? CreatedBy,
    DateTimeOffset CreatedAt);

public sealed record CustomAttendanceBatchItemDto(
    Guid Id,
    Guid EmployeeGuid,
    string EmployeeID,
    DateTime AttendanceDate,
    Guid DailyAttendanceId,
    bool WasCreated,
    string? PreviousStatus,
    string ResultStatus);

public sealed record CustomAttendanceBatchDetailDto(
    CustomAttendanceBatchDto Batch,
    IReadOnlyList<CustomAttendanceBatchItemDto> Items);

public sealed record CustomAttendanceBatchPageDto(
    IReadOnlyList<CustomAttendanceBatchDto> Items,
    int Page,
    int PageSize,
    int TotalCount);

public sealed record CustomAttendanceRevertResultDto(
    Guid BatchId,
    int RevertedCount,
    int SkippedCount,
    IReadOnlyList<string> Messages);
