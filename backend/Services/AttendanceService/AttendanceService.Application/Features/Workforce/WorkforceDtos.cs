namespace AttendanceService.Application.Features.Workforce;

/// <summary>Employee identity embedded in every workforce row.</summary>
public sealed record EmployeeRefDto(
    Guid EmployeeId,
    string EmployeeCode,
    int CardNo,
    string Name,
    string Department,
    string Section,
    string Designation,
    string Line);

// ---- Monthly attendance sheet ------------------------------------------------

public sealed record MonthlySheetDayDto(string Date, string Code, string? InTime, string? OutTime);

public sealed record MonthlySheetRowDto(
    EmployeeRefDto Employee,
    IReadOnlyList<MonthlySheetDayDto> Days,
    int Present,
    int Late,
    int Absent,
    int Leave,
    int Weekend,
    int Holiday,
    decimal OtHours);

public sealed record MonthlySheetDto(int Year, int Month, IReadOnlyList<string> Dates, IReadOnlyList<MonthlySheetRowDto> Rows);

// ---- Late / early ------------------------------------------------------------

public sealed record LateEarlyRecordDto(
    Guid AttendanceId,
    EmployeeRefDto Employee,
    string Date,
    string? ShiftName,
    string? InTime,
    string? OutTime,
    int LateMinutes,
    int EarlyMinutes,
    string? Remarks,
    bool IsApproved,
    string? ApprovalReason);

public sealed record LateEarlySummaryDto(
    int Total,
    int Late,
    int Early,
    int Both,
    int LateMinutes,
    int EarlyMinutes,
    int RepeatOffenders);

public sealed record LateEarlyReportDto(LateEarlySummaryDto Summary, IReadOnlyList<LateEarlyRecordDto> Records);

public sealed record ApproveEarlyDeparturesRequest(Guid CompanyId, List<Guid> AttendanceIds, string? Reason);

public sealed record ApproveEarlyDeparturesResult(int Approved, int Skipped);

/// <summary>Per-employee early-out minutes in a month, used by payroll early deduction.</summary>
public sealed record EmployeeEarlyMinutesDto(Guid EmployeeId, int EarlyMinutes, int ApprovedMinutes, int DeductibleMinutes);

// ---- OT ----------------------------------------------------------------------

public sealed record OtSheetRowDto(
    EmployeeRefDto Employee,
    string? Date,
    string? InTime,
    string? OutTime,
    decimal RegularOtHours,
    decimal ExtraOtHours,
    decimal? OtRate,
    decimal? Amount);

public sealed record ExtraOtEntryDto(
    Guid Id,
    EmployeeRefDto Employee,
    string Date,
    decimal Hours,
    string Reason,
    string? ApprovedBy,
    DateTimeOffset CreatedAt);

public sealed record CreateExtraOtRequest(Guid CompanyId, Guid EmployeeId, DateTime Date, decimal Hours, string Reason);

// ---- Roster ------------------------------------------------------------------

public sealed record RosterCellDto(Guid EmployeeId, string Date, string Shift, bool IsPlanned);

public sealed record RosterDto(string FromDate, int Days, IReadOnlyList<EmployeeRefDto> Employees, IReadOnlyList<RosterCellDto> Cells);

public sealed record RosterCellInput(Guid EmployeeId, DateTime Date, string Shift);

public sealed record SaveRosterRequest(Guid CompanyId, List<RosterCellInput> Cells);

public sealed record SaveRosterResult(int Created, int Updated);

// ---- Absence (left) letters -------------------------------------------------

public sealed record AbsenceLetterRowDto(
    EmployeeRefDto Employee,
    string LastPresentDate,
    int AbsentDays,
    string? FirstLetter,
    string? SecondLetter,
    string? FinalLetter,
    string Stage);

public sealed record IssueAbsenceLetterRequest(Guid CompanyId, Guid EmployeeId, DateTime LastPresentDate, int Stage, string? Remarks);

public sealed record AbsenceLetterDto(Guid Id, Guid EmployeeId, string LastPresentDate, int Stage, string IssuedOn);
