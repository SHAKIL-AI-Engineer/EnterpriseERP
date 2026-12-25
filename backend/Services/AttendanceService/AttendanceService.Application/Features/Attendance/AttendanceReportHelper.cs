using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using Erp.BuildingBlocks.SharedKernel;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Application.Features.Attendance;

public static class AttendanceReportHelper
{
    public static AttendanceEmployeeFilter ToEmployeeFilter(AttendanceFilterDto filter) =>
        new(
            filter.CompanyId,
            filter.DepartmentId,
            filter.SectionId,
            filter.DesignationId,
            filter.GroupId,
            filter.LineName,
            filter.SearchTerm,
            filter.EmployeeID,
            filter.EmployeeStatus);

    public static (DateTime Start, DateTime End) ResolveRange(AttendanceFilterDto filter)
    {
        if (filter.Date.HasValue)
        {
            var day = AttendanceDateRange.ToCalendarDate(filter.Date.Value);
            return (day, day.AddDays(1));
        }

        return AttendanceDateRange.ToInclusiveRange(filter.FromDate, filter.ToDate);
    }

    public static async Task<List<DailyAttendance>> LoadAttendancesAsync(
        IAttendanceDbContext db,
        AttendanceFilterDto filter,
        IAttendanceEmployeeQuery employeeQuery,
        CancellationToken cancellationToken)
    {
        var (start, end) = ResolveRange(filter);
        var query = db.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == filter.CompanyId && a.AttendanceDate >= start && a.AttendanceDate < end);

        var employeeFilter = ToEmployeeFilter(filter);
        var hasEmployeeFilter = !string.IsNullOrWhiteSpace(filter.EmployeeStatus)
            || filter.DepartmentId.HasValue
            || filter.SectionId.HasValue
            || filter.DesignationId.HasValue
            || filter.GroupId.HasValue
            || !string.IsNullOrWhiteSpace(filter.LineName)
            || !string.IsNullOrWhiteSpace(filter.SearchTerm)
            || !string.IsNullOrWhiteSpace(filter.EmployeeID);

        if (hasEmployeeFilter)
        {
            var ids = await employeeQuery.GetEmployeeIdsMatchingFilterAsync(employeeFilter, cancellationToken);
            if (ids.Count == 0)
            {
                return [];
            }

            query = query.Where(a => ids.Contains(a.EmployeeId));
        }

        return await query
            .OrderBy(a => a.AttendanceDate)
            .ThenBy(a => a.EmployeeID)
            .ToListAsync(cancellationToken);
    }

    public static string FormatTime(DateTime? value) =>
        value.HasValue ? value.Value.ToString("HH:mm") : null!;

    public static string FormatDate(DateTime value) => value.ToString("yyyy-MM-dd");

    public static decimal ToOtHours(int otMinutes) => OvertimeHourRules.ConvertMinutesToHours(otMinutes);

    public static decimal ResolveOtHours(int otMinutes, bool isOtEnabled, bool capAtComplianceLimit = false) =>
        OvertimeHourRules.ResolveOtHours(otMinutes, isOtEnabled, capAtComplianceLimit);

    public static int ResolveWorkingMinutes(int workingMinutes, bool capAtComplianceLimit = false) =>
        OvertimeHourRules.ResolveWorkingMinutes(workingMinutes, capAtComplianceLimit);

    public static decimal ResolveTotalHours(int workingMinutes, bool capAtComplianceLimit = false) =>
        Math.Round(ResolveWorkingMinutes(workingMinutes, capAtComplianceLimit) / 60m, 2);

    public static int ResolveOtMinutes(int otMinutes, bool capAtComplianceLimit = false) =>
        capAtComplianceLimit && otMinutes > OvertimeHourRules.ComplianceMaximumOvertimeMinutesPerDay
            ? OvertimeHourRules.ComplianceMaximumOvertimeMinutesPerDay
            : Math.Max(0, otMinutes);

    /// <summary>
    /// Read-time out time for Compliance users. When the computed OT is above two hours the
    /// displayed hour is capped at shift end + 2 h while the original minutes are kept
    /// (e.g. shift end 17:00, actual 20:07 → displayed 19:07). Nothing is persisted.
    /// </summary>
    public static DateTime? ResolveDisplayOutTime(
        DailyAttendance row,
        bool isOtEnabled,
        IReadOnlyDictionary<Guid, ShiftDto>? complianceShifts)
    {
        if (complianceShifts is null || row.OutTime is null)
        {
            return row.OutTime;
        }

        if (ResolveOtHours(row.OvertimeMinutes, isOtEnabled) <= 2m)
        {
            return row.OutTime;
        }

        var shift = ResolveShift(row, complianceShifts);
        if (shift is null)
        {
            return row.OutTime;
        }

        var shiftEnd = ResolveShiftEnd(row.AttendanceDate, shift);
        if (row.OutTime.Value <= shiftEnd)
        {
            return row.OutTime;
        }

        var cappedHour = shiftEnd.AddHours(2);
        var actual = row.OutTime.Value;
        return new DateTime(
            cappedHour.Year,
            cappedHour.Month,
            cappedHour.Day,
            cappedHour.Hour,
            actual.Minute,
            actual.Second,
            actual.Kind);
    }

    private static ShiftDto? ResolveShift(
        DailyAttendance row,
        IReadOnlyDictionary<Guid, ShiftDto> shifts)
    {
        if (row.ShiftId is Guid shiftId && shifts.TryGetValue(shiftId, out var byId))
        {
            return byId;
        }

        return string.IsNullOrWhiteSpace(row.ShiftName)
            ? null
            : shifts.Values.FirstOrDefault(s =>
                string.Equals(s.ShiftName, row.ShiftName, StringComparison.OrdinalIgnoreCase));
    }

    private static DateTime ResolveShiftEnd(DateTime attendanceDate, ShiftDto shift)
    {
        var date = attendanceDate.Date;
        var start = date + shift.StartTime;
        var end = date + shift.EndTime;
        return shift.IsCrossDay || end <= start ? end.AddDays(1) : end;
    }

    public static bool IsPresent(AttendanceStatus status) =>
        status is AttendanceStatus.Present or AttendanceStatus.Late or AttendanceStatus.EarlyOut;

    public static bool IsAbsent(AttendanceStatus status) =>
        status == AttendanceStatus.Absent;

    public static string FormatJobCardStatus(AttendanceStatus status) =>
        status switch
        {
            AttendanceStatus.WeeklyOff => "Weekend",
            _ => status.ToString()
        };

    public static string ResolveMissingType(DailyAttendance row)
    {
        if (row.InTime is null && row.OutTime is null)
        {
            return "Both";
        }

        if (row.InTime is null)
        {
            return "InTime";
        }

        if (row.OutTime is null)
        {
            return "OutTime";
        }

        return "None";
    }

    public static bool IsMissingEntry(DailyAttendance row) =>
        row.InTime is null ^ row.OutTime is null;

    public static int StableHash(Guid id) => Math.Abs(id.GetHashCode());

    public static int LegacyCompanyId(Guid companyId) => Math.Abs(companyId.GetHashCode() % 10000);

    public static bool MatchesAttendanceStatusFilter(AttendanceStatus status, string? filter)
    {
        if (string.IsNullOrWhiteSpace(filter) || filter.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return status.ToString().Contains(filter.Trim(), StringComparison.OrdinalIgnoreCase);
    }
}
