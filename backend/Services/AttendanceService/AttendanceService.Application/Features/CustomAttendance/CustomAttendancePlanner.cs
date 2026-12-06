using System.Globalization;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;

namespace AttendanceService.Application.Features.CustomAttendance;

public enum CustomAttendanceAction
{
    Create,
    Update,
    Skip
}

public static class CustomAttendanceSkipReasons
{
    public const string PayrollLocked = "Payroll locked";
    public const string Approved = "Already approved";
    public const string WeeklyOff = "Weekly off";
    public const string Holiday = "Holiday";
    public const string ExistingAttendance = "Has attendance (overwrite off)";
}

/// <summary>Validated, typed form of a <see cref="CustomAttendanceRequest"/>.</summary>
public sealed record CustomAttendanceSpec(
    Guid CompanyId,
    DateTime FromDate,
    DateTime ToDate,
    CustomAttendanceCategory Category,
    CustomAttendanceMode Mode,
    TimeSpan? InTime,
    TimeSpan? OutTime,
    AttendanceStatus? Status,
    string Reason,
    bool SkipWeeklyOff,
    bool SkipHolidays,
    bool OverwriteExisting)
{
    public string RemarksText => $"[{CustomAttendancePlanner.CategoryLabel(Category)}] {Reason}";
}

public sealed record CustomAttendancePlanItem(
    AttendanceEmployeeProfile Employee,
    DateTime Date,
    ShiftEvaluationDto Evaluation,
    DailyAttendance? Existing,
    CustomAttendanceAction Action,
    string? SkipReason,
    DateTime? NewInTime,
    DateTime? NewOutTime,
    AttendanceStatus? ForcedStatus);

/// <summary>
/// Pure planning rules for custom (bulk date-range) attendance. No I/O, so the
/// rules can be unit-tested and shared by preview and apply.
/// </summary>
public static class CustomAttendancePlanner
{
    public const int MaxDays = 62;
    public const int MaxCells = 30000;
    public const int MaxReasonLength = 500;

    public static readonly IReadOnlyList<AttendanceStatus> AllowedStatuses =
    [
        AttendanceStatus.ManualPresent,
        AttendanceStatus.Present,
        AttendanceStatus.Leave,
        AttendanceStatus.LeaveWithoutPay,
        AttendanceStatus.Absent
    ];

    public static CustomAttendanceSpec Validate(CustomAttendanceRequest request)
    {
        if (request.CompanyId == Guid.Empty)
            throw new InvalidOperationException("Company is required.");

        var from = request.FromDate.Date;
        var to = request.ToDate.Date;
        if (from == default || to == default)
            throw new InvalidOperationException("From date and to date are required.");
        if (to < from)
            throw new InvalidOperationException("To date must be on or after from date.");
        var days = (to - from).Days + 1;
        if (days > MaxDays)
            throw new InvalidOperationException($"Date range is limited to {MaxDays} days (requested {days}).");

        if (!Enum.TryParse<CustomAttendanceCategory>(request.Category, true, out var category)
            || !Enum.IsDefined(category))
            throw new InvalidOperationException($"Unknown category '{request.Category}'.");

        if (!Enum.TryParse<CustomAttendanceMode>(request.Mode, true, out var mode) || !Enum.IsDefined(mode))
            throw new InvalidOperationException($"Unknown mode '{request.Mode}'.");

        var reason = (request.Reason ?? string.Empty).Trim();
        if (reason.Length == 0)
            throw new InvalidOperationException("Reason is required.");
        if (reason.Length > MaxReasonLength)
            throw new InvalidOperationException($"Reason must be at most {MaxReasonLength} characters.");

        var inTime = ParseTime(request.InTime, "In time");
        var outTime = ParseTime(request.OutTime, "Out time");

        AttendanceStatus? status = null;
        if (mode == CustomAttendanceMode.Time)
        {
            if (inTime is null)
                throw new InvalidOperationException("In time is required in time mode.");
        }
        else
        {
            if (string.IsNullOrWhiteSpace(request.Status)
                || !Enum.TryParse<AttendanceStatus>(request.Status, true, out var parsed)
                || !AllowedStatuses.Contains(parsed))
                throw new InvalidOperationException(
                    $"Status must be one of: {string.Join(", ", AllowedStatuses)}.");
            status = parsed;
            if (!IsPresentStatus(parsed))
            {
                // Leave / absence days carry no times.
                inTime = null;
                outTime = null;
            }
        }

        return new CustomAttendanceSpec(
            request.CompanyId, from, to, category, mode, inTime, outTime, status, reason,
            request.SkipWeeklyOff, request.SkipHolidays, request.OverwriteExisting);
    }

    public static bool IsPresentStatus(AttendanceStatus status) =>
        status is AttendanceStatus.ManualPresent or AttendanceStatus.Present;

    public static IEnumerable<DateTime> EachDay(DateTime from, DateTime to)
    {
        for (var d = from.Date; d <= to.Date; d = d.AddDays(1))
            yield return d;
    }

    /// <summary>Resolves the in/out timestamps for a date; an out time at or before the in time is the next day.</summary>
    public static (DateTime? In, DateTime? Out) ResolveTimes(DateTime date, TimeSpan? inTime, TimeSpan? outTime)
    {
        DateTime? resolvedIn = inTime.HasValue ? date.Date + inTime.Value : null;
        DateTime? resolvedOut = outTime.HasValue ? date.Date + outTime.Value : null;
        if (resolvedIn.HasValue && resolvedOut.HasValue && resolvedOut <= resolvedIn)
            resolvedOut = resolvedOut.Value.AddDays(1);
        return (resolvedIn, resolvedOut);
    }

    public static CustomAttendancePlanItem PlanDay(
        CustomAttendanceSpec spec,
        AttendanceEmployeeProfile employee,
        DateTime date,
        ShiftEvaluationDto evaluation,
        DailyAttendance? existing)
    {
        var (newIn, newOut) = ResolveTimes(date, spec.InTime, spec.OutTime);

        string? skip = null;
        if (existing is { IsPayrollLocked: true })
            skip = CustomAttendanceSkipReasons.PayrollLocked;
        else if (existing is { IsApproved: true })
            skip = CustomAttendanceSkipReasons.Approved;
        else if (spec.SkipHolidays && evaluation.IsHoliday)
            skip = CustomAttendanceSkipReasons.Holiday;
        else if (spec.SkipWeeklyOff && evaluation.IsWeeklyOff && !evaluation.IsHoliday)
            skip = CustomAttendanceSkipReasons.WeeklyOff;
        else if (existing is not null && !spec.OverwriteExisting && HasAttendanceData(existing))
            skip = CustomAttendanceSkipReasons.ExistingAttendance;

        var action = skip is not null
            ? CustomAttendanceAction.Skip
            : existing is null ? CustomAttendanceAction.Create : CustomAttendanceAction.Update;

        return new CustomAttendancePlanItem(
            employee, date, evaluation, existing, action, skip, newIn, newOut,
            spec.Mode == CustomAttendanceMode.Status ? spec.Status : null);
    }

    /// <summary>
    /// A row "has data" when it carries punches, a manual entry or a non-default status.
    /// Plain computed Absent / WeeklyOff / Holiday rows are free to be filled in.
    /// </summary>
    public static bool HasAttendanceData(DailyAttendance row) =>
        row.InTime.HasValue
        || row.OutTime.HasValue
        || row.ManualStatus.HasValue
        || row.IsManualAdjusted
        || row.Status is not (AttendanceStatus.Absent or AttendanceStatus.WeeklyOff or AttendanceStatus.Holiday);

    public static string DayTypeLabel(ShiftEvaluationDto evaluation) =>
        evaluation.IsHoliday ? nameof(DayType.Holiday)
        : evaluation.IsWeeklyOff ? nameof(DayType.WeeklyOff)
        : nameof(DayType.WorkingDay);

    public static string CategoryLabel(CustomAttendanceCategory category) => category switch
    {
        CustomAttendanceCategory.OutsideDuty => "Outside Duty",
        CustomAttendanceCategory.FactoryEvent => "Factory Event",
        _ => category.ToString()
    };

    public static string? FormatTime(TimeSpan? value) =>
        value?.ToString(@"hh\:mm", CultureInfo.InvariantCulture);

    private static TimeSpan? ParseTime(string? value, string label)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var text = value.Trim();
        string[] formats = [@"hh\:mm", @"h\:mm", @"hh\:mm\:ss", @"h\:mm\:ss"];
        if (TimeSpan.TryParseExact(text, formats, CultureInfo.InvariantCulture, out var parsed)
            && parsed >= TimeSpan.Zero && parsed < TimeSpan.FromDays(1))
            return parsed;
        throw new InvalidOperationException($"{label} '{value}' is not a valid HH:mm time.");
    }
}
