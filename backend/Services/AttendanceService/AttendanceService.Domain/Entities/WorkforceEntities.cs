using Erp.BuildingBlocks.SharedKernel;

namespace AttendanceService.Domain.Entities;

/// <summary>Overtime hours entered by hand because the punch machine did not capture them.</summary>
public sealed class ExtraOtEntry : AuditableEntity
{
    public Guid Id { get; set; }
    public Guid CompanyId { get; set; }
    public Guid EmployeeId { get; set; }
    public int PunchNumber { get; set; }
    public string EmployeeID { get; set; } = string.Empty;
    public DateTime WorkDate { get; set; }
    public int Minutes { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string? ApprovedBy { get; set; }
}

/// <summary>Planned shift for one employee on one day (roster).</summary>
public sealed class RosterAssignment : AuditableEntity
{
    public Guid Id { get; set; }
    public Guid CompanyId { get; set; }
    public Guid EmployeeId { get; set; }
    public DateTime RosterDate { get; set; }
    /// <summary>General / Day / Night / Off, or a shift name from ShiftService.</summary>
    public string ShiftName { get; set; } = string.Empty;
    public bool IsOffDay { get; set; }
}

/// <summary>An early departure accepted as a gate pass (not deducted).</summary>
public sealed class EarlyDepartureApproval : AuditableEntity
{
    public Guid Id { get; set; }
    public Guid CompanyId { get; set; }
    public Guid DailyAttendanceId { get; set; }
    public Guid EmployeeId { get; set; }
    public DateTime AttendanceDate { get; set; }
    public string? Reason { get; set; }
    public DateTimeOffset ApprovedAt { get; set; }
}

/// <summary>
/// Letter sent to an employee absent without leave (Labour Act §27(3A)).
/// Stage 1 = first letter (10 days to explain), 2 = second (7 more days), 3 = final (deemed resigned).
/// </summary>
public sealed class AbsenceLetter : AuditableEntity
{
    public Guid Id { get; set; }
    public Guid CompanyId { get; set; }
    public Guid EmployeeId { get; set; }
    public DateTime LastPresentDate { get; set; }
    public int Stage { get; set; }
    public DateTime IssuedOn { get; set; }
    public string? Remarks { get; set; }
}

/// <summary>
/// Correction history of DailyAttendances. One row per update or delete, with the previous and new values of
/// the changed fields, written by AttendanceDbContext for every code path (manual entry, bulk adjust,
/// reprocessing). The first row's BeforeJson holds the original values. Rows are never updated.
/// </summary>
public sealed class AttendanceRecordHistory
{
    public long Id { get; set; }
    public Guid CompanyId { get; set; }
    public Guid DailyAttendanceId { get; set; }
    public Guid EmployeeId { get; set; }
    public DateTime AttendanceDate { get; set; }
    public string ChangeType { get; set; } = string.Empty;
    public string Source { get; set; } = string.Empty;
    public string ChangedFields { get; set; } = string.Empty;
    public string? BeforeJson { get; set; }
    public string? AfterJson { get; set; }
    /// <summary>The record's remark after the change, used as the correction reason.</summary>
    public string? Reason { get; set; }
    public Guid? ChangedBy { get; set; }
    public DateTime ChangedAt { get; set; }
}
