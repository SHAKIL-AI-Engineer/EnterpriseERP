using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Application.Features.Attendance.ManualEntry;

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------

/// <summary>One employee in the manual-entry roster, with the attendance already recorded for the day (if any).</summary>
public sealed record ManualEntryRosterRowDto(
    Guid EmployeeEntityId,
    string EmployeeId,
    int PunchNumber,
    string EmployeeName,
    string Department,
    string Section,
    string Designation,
    string Line,
    Guid? AttendanceId,
    string? ShiftName,
    string? InTime,
    string? OutTime,
    bool OutNextDay,
    string? Status,
    int LateMinutes,
    int OtMinutes,
    bool IsManual,
    bool IsLocked,
    string? Remarks);

public sealed record ManualEntryResultDto(
    int SavedCount,
    int CreatedCount,
    int UpdatedCount,
    int SkippedLockedCount,
    int FailedCount,
    IReadOnlyList<string> Errors);

/// <summary>Statuses an operator can record by hand.</summary>
public static class ManualEntryStatus
{
    /// <summary>Times are entered; the shift engine decides Present / Late / Early out / Half day.</summary>
    public const string Present = "Present";
    public const string Absent = "Absent";
    public const string Leave = "Leave";
    public const string LeaveWithoutPay = "LeaveWithoutPay";

    public static readonly IReadOnlyList<string> All = [Present, Absent, Leave, LeaveWithoutPay];

    public static string? Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return Present;
        var compact = value.Replace(" ", "", StringComparison.Ordinal).Trim();
        return All.FirstOrDefault(s => s.Equals(compact, StringComparison.OrdinalIgnoreCase));
    }
}

public sealed record GetManualEntryRosterQuery(AttendanceFilterDto Filter, DateTime Date)
    : IRequest<IReadOnlyList<ManualEntryRosterRowDto>>;

/// <param name="InTime">Wall-clock time "HH:mm" (business time zone). Required for Present.</param>
/// <param name="OutTime">Wall-clock time "HH:mm". Optional.</param>
/// <param name="OutNextDay">Out time falls on the following calendar day (night shift).</param>
public sealed record SaveManualEntriesCommand(
    Guid CompanyId,
    Guid AdminId,
    DateTime Date,
    string Status,
    string? InTime,
    string? OutTime,
    bool OutNextDay,
    string? Remarks,
    IReadOnlyList<Guid> EmployeeEntityIds) : IRequest<ManualEntryResultDto>;

public sealed class ManualEntryValidationException(string message) : Exception(message);

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

public sealed class ManualEntryHandlers(
    IAttendanceDbContext db,
    IAttendanceEmployeeQuery employeeQuery,
    IEmployeeDirectory employeeDirectory,
    IShiftServiceClient shiftClient,
    IAttendanceProcessingService processingService,
    IPayrollLockQuery? payrollLocks = null) :
    IRequestHandler<GetManualEntryRosterQuery, IReadOnlyList<ManualEntryRosterRowDto>>,
    IRequestHandler<SaveManualEntriesCommand, ManualEntryResultDto>
{
    public const int MaxEmployeesPerSave = 2000;
    private const int MaxRemarksLength = 250;

    public async Task<IReadOnlyList<ManualEntryRosterRowDto>> Handle(
        GetManualEntryRosterQuery request,
        CancellationToken cancellationToken)
    {
        var date = AttendanceDateRange.ToCalendarDate(request.Date);
        var profiles = await employeeQuery.GetProfilesAsync(
            AttendanceReportHelper.ToEmployeeFilter(request.Filter),
            cancellationToken);
        if (profiles.Count == 0)
        {
            return [];
        }

        var employeeIds = profiles.Keys.ToList();
        var attendances = await db.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == request.Filter.CompanyId
                && a.AttendanceDate == date
                && employeeIds.Contains(a.EmployeeId))
            .ToListAsync(cancellationToken);
        var byEmployee = attendances
            .GroupBy(a => a.EmployeeId)
            .ToDictionary(g => g.Key, g => g.First());
        var monthLocked = payrollLocks is not null
            && await payrollLocks.IsLockedAsync(request.Filter.CompanyId, date, cancellationToken);

        return profiles.Values
            .OrderBy(p => p.EmployeeID, StringComparer.OrdinalIgnoreCase)
            .Select(p =>
            {
                byEmployee.TryGetValue(p.Id, out var a);
                return new ManualEntryRosterRowDto(
                    p.Id,
                    p.EmployeeID,
                    p.PunchNumber,
                    p.FullName,
                    p.DepartmentName ?? string.Empty,
                    p.SectionName ?? string.Empty,
                    p.DesignationName ?? string.Empty,
                    p.LineName ?? string.Empty,
                    a?.Id,
                    a?.ShiftName,
                    a?.InTime?.ToString("HH:mm"),
                    a?.OutTime?.ToString("HH:mm"),
                    a?.OutTime is { } o && o.Date > date,
                    a?.Status.ToString(),
                    a?.LateMinutes ?? 0,
                    a?.OvertimeMinutes ?? 0,
                    a?.IsManualAdjusted ?? false,
                    monthLocked || (a is not null && (a.IsPayrollLocked || a.IsApproved)),
                    a?.Remarks);
            })
            .ToList();
    }

    public async Task<ManualEntryResultDto> Handle(
        SaveManualEntriesCommand request,
        CancellationToken cancellationToken)
    {
        var status = ManualEntryStatus.Normalize(request.Status)
            ?? throw new ManualEntryValidationException(
                $"Unknown status '{request.Status}'. Use one of: {string.Join(", ", ManualEntryStatus.All)}.");

        var employeeIds = (request.EmployeeEntityIds ?? [])
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToList();
        if (employeeIds.Count == 0)
        {
            throw new ManualEntryValidationException("Select at least one employee.");
        }

        if (employeeIds.Count > MaxEmployeesPerSave)
        {
            throw new ManualEntryValidationException(
                $"At most {MaxEmployeesPerSave} employees can be saved at once.");
        }

        var date = AttendanceDateRange.ToCalendarDate(request.Date);
        var remarks = string.IsNullOrWhiteSpace(request.Remarks) ? null : request.Remarks.Trim();
        if (remarks is { Length: > MaxRemarksLength })
        {
            remarks = remarks[..MaxRemarksLength];
        }

        DateTime? inTime = null;
        DateTime? outTime = null;
        if (status == ManualEntryStatus.Present)
        {
            inTime = ParseWallClock(date, request.InTime, "In time")
                ?? throw new ManualEntryValidationException("In time is required for Present.");
            outTime = ParseWallClock(request.OutNextDay ? date.AddDays(1) : date, request.OutTime, "Out time");
            if (outTime.HasValue && outTime <= inTime)
            {
                throw new ManualEntryValidationException(
                    "Out time must be after in time. Tick \"Next day\" for night shifts.");
            }
        }

        if (payrollLocks is not null && await payrollLocks.IsLockedAsync(request.CompanyId, date, cancellationToken))
        {
            throw new ManualEntryValidationException(
                $"Salary for {date:MMMM yyyy} is already approved or paid, so its attendance can't be changed.");
        }

        var directory = await employeeDirectory.GetEmployeesByIdAsync(request.CompanyId, cancellationToken);
        var existing = await db.DailyAttendances
            .Where(a => a.CompanyId == request.CompanyId
                && a.AttendanceDate == date
                && employeeIds.Contains(a.EmployeeId))
            .ToListAsync(cancellationToken);
        var existingByEmployee = existing
            .GroupBy(a => a.EmployeeId)
            .ToDictionary(g => g.Key, g => g.First());

        var evaluations = await LoadEvaluationsAsync(request.CompanyId, employeeIds, date, cancellationToken);

        var created = 0;
        var updated = 0;
        var skippedLocked = 0;
        var errors = new List<string>();

        foreach (var employeeId in employeeIds)
        {
            if (!directory.TryGetValue(employeeId, out var employee))
            {
                errors.Add($"Employee {employeeId} was not found in this company.");
                continue;
            }

            existingByEmployee.TryGetValue(employeeId, out var attendance);
            if (attendance is { IsPayrollLocked: true } or { IsApproved: true })
            {
                skippedLocked++;
                continue;
            }

            if (attendance is null)
            {
                attendance = new DailyAttendance
                {
                    Id = Guid.NewGuid(),
                    CompanyId = request.CompanyId,
                    EmployeeId = employeeId,
                    PunchNumber = employee.PunchNumber,
                    EmployeeID = employee.EmployeeID,
                    AttendanceDate = date,
                    CreatedAt = BusinessTime.NowOffset,
                    CreatedBy = request.AdminId,
                };
                db.DailyAttendances.Add(attendance);
                created++;
            }
            else
            {
                updated++;
            }

            if (status == ManualEntryStatus.Present)
            {
                attendance.InTime = inTime;
                attendance.InPunchId = null;
                attendance.IsManualIn = true;
                attendance.OutTime = outTime;
                attendance.OutPunchId = null;
                attendance.IsManualOut = outTime.HasValue;
            }
            else
            {
                attendance.InTime = null;
                attendance.InPunchId = null;
                attendance.IsManualIn = false;
                attendance.OutTime = null;
                attendance.OutPunchId = null;
                attendance.IsManualOut = false;
            }

            var evaluation = evaluations.TryGetValue(employeeId, out var e)
                ? e
                : ShiftEvaluationNormalizer.Normalize(
                    ShiftEvaluationFallback.Create(request.CompanyId, employeeId, date));

            // Manual times are kept by the engine (IsManualIn/Out), so no punches are passed.
            processingService.Process(attendance, Array.Empty<AttendancePunchInput>(), evaluation, employee.IsOtEnabled);

            if (status != ManualEntryStatus.Present)
            {
                attendance.Status = status switch
                {
                    ManualEntryStatus.Leave => AttendanceStatus.Leave,
                    ManualEntryStatus.LeaveWithoutPay => AttendanceStatus.LeaveWithoutPay,
                    _ => AttendanceStatus.Absent,
                };
            }

            // Process() resets remarks; the operator's reason must survive.
            attendance.Remarks = remarks ?? attendance.Remarks;
            attendance.IsManualAdjusted = true;
            attendance.UpdatedAt = BusinessTime.NowOffset;
            attendance.UpdatedBy = request.AdminId;
        }

        await db.SaveChangesAsync(cancellationToken);

        return new ManualEntryResultDto(
            created + updated,
            created,
            updated,
            skippedLocked,
            errors.Count,
            errors);
    }

    private async Task<Dictionary<Guid, ShiftEvaluationDto>> LoadEvaluationsAsync(
        Guid companyId,
        IReadOnlyCollection<Guid> employeeIds,
        DateTime date,
        CancellationToken cancellationToken)
    {
        IReadOnlyList<ShiftEvaluationDto> list;
        try
        {
            list = await shiftClient.GetShiftEvaluationsAsync(companyId, employeeIds, date, cancellationToken);
        }
        catch (Exception) when (!cancellationToken.IsCancellationRequested)
        {
            // Shift service unavailable: fall back to the default shift per employee.
            list = [];
        }

        return list
            .GroupBy(e => e.EmployeeId)
            .ToDictionary(g => g.Key, g => ShiftEvaluationNormalizer.Normalize(g.First()));
    }

    /// <summary>
    /// Builds a wall-clock DateTime (Unspecified kind) from a calendar date and "HH:mm".
    /// Punch times are stored as business wall-clock, so no UTC conversion happens here.
    /// </summary>
    private static DateTime? ParseWallClock(DateTime day, string? value, string label)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        if (!TimeOnly.TryParse(value.Trim(), System.Globalization.CultureInfo.InvariantCulture, out var time))
        {
            throw new ManualEntryValidationException($"{label} '{value}' is not a valid time (use HH:mm).");
        }

        return DateTime.SpecifyKind(day.Date.Add(time.ToTimeSpan()), DateTimeKind.Unspecified);
    }
}
