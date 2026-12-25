using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Application.Features.Attendance;
using AttendanceService.Domain.Enums;
using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Application.Features.Attendance.Queries;

/// <param name="From">Optional first day to count (employee joined mid-month); defaults to the 1st.</param>
/// <param name="To">Optional last day to count (employee separated mid-month); defaults to month end.</param>
public sealed record GetApprovedMonthlyAttendanceSummaryQuery(
    Guid CompanyId,
    Guid EmployeeId,
    int Year,
    int Month,
    DateOnly? From = null,
    DateOnly? To = null) : IRequest<PayrollMonthlyAttendanceSummaryDto?>;

public sealed record IsMonthlyAttendanceApprovedQuery(Guid CompanyId, int Year, int Month) : IRequest<bool>;

/// <summary>One employee and the part of the month they were employed (null = from the 1st / to month end).</summary>
public sealed record AttendanceWindow(Guid EmployeeId, DateOnly? From = null, DateOnly? To = null);

/// <summary>
/// Monthly summaries for many employees in one read of the company's month (salary processing).
/// Employees with no attendance rows in their window are left out, like the single-employee 404.
/// </summary>
public sealed record GetApprovedMonthlyAttendanceSummariesQuery(
    Guid CompanyId,
    int Year,
    int Month,
    IReadOnlyList<AttendanceWindow> Employees) : IRequest<IReadOnlyList<PayrollMonthlyAttendanceSummaryDto>>;

public sealed class PayrollMonthlyAttendanceQueryHandlers(
    IAttendanceDbContext db,
    IEmployeeDirectory employeeDirectory) :
    IRequestHandler<GetApprovedMonthlyAttendanceSummaryQuery, PayrollMonthlyAttendanceSummaryDto?>,
    IRequestHandler<IsMonthlyAttendanceApprovedQuery, bool>,
    IRequestHandler<GetApprovedMonthlyAttendanceSummariesQuery, IReadOnlyList<PayrollMonthlyAttendanceSummaryDto>>
{
    /// <summary>The columns a summary needs; reading only these keeps the month query on the covering index.</summary>
    private sealed record DayRow(Guid EmployeeId, DateTime AttendanceDate, AttendanceStatus Status, DayType DayType, int OvertimeMinutes, bool IsApproved);

    public async Task<PayrollMonthlyAttendanceSummaryDto?> Handle(
        GetApprovedMonthlyAttendanceSummaryQuery request,
        CancellationToken cancellationToken)
    {
        var (start, end) = EmploymentRange(request.Year, request.Month, request.From, request.To);
        var rows = await db.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == request.CompanyId
                        && a.EmployeeId == request.EmployeeId
                        && a.AttendanceDate >= start
                        && a.AttendanceDate < end)
            .Select(a => new DayRow(a.EmployeeId, a.AttendanceDate, a.Status, a.DayType, a.OvertimeMinutes, a.IsApproved))
            .ToListAsync(cancellationToken);

        if (rows.Count == 0)
        {
            return null;
        }

        var employees = await employeeDirectory.GetEmployeesByIdAsync(request.CompanyId, cancellationToken);
        var isOtEnabled = employees.TryGetValue(request.EmployeeId, out var employee) && employee.IsOtEnabled;

        return BuildSummary(request.CompanyId, request.EmployeeId, request.Year, request.Month, rows, isOtEnabled);
    }

    public async Task<IReadOnlyList<PayrollMonthlyAttendanceSummaryDto>> Handle(
        GetApprovedMonthlyAttendanceSummariesQuery request,
        CancellationToken cancellationToken)
    {
        if (request.Employees.Count == 0)
        {
            return [];
        }

        // One read of the company's month, grouped by employee: O(rows) instead of one query per employee.
        var (start, end) = MonthRange(request.Year, request.Month);
        var byEmployee = (await db.DailyAttendances.AsNoTracking()
                .Where(a => a.CompanyId == request.CompanyId && a.AttendanceDate >= start && a.AttendanceDate < end)
                .Select(a => new DayRow(a.EmployeeId, a.AttendanceDate, a.Status, a.DayType, a.OvertimeMinutes, a.IsApproved))
                .ToListAsync(cancellationToken))
            .ToLookup(r => r.EmployeeId);

        // The HR directory is read once for everyone (it used to be read once per employee).
        var directory = await employeeDirectory.GetEmployeesByIdAsync(request.CompanyId, cancellationToken);

        var result = new List<PayrollMonthlyAttendanceSummaryDto>(request.Employees.Count);
        foreach (var window in request.Employees.DistinctBy(w => w.EmployeeId))
        {
            var (from, to) = EmploymentRange(request.Year, request.Month, window.From, window.To);
            var rows = byEmployee[window.EmployeeId].Where(r => r.AttendanceDate >= from && r.AttendanceDate < to).ToList();
            if (rows.Count == 0)
            {
                continue;
            }

            var isOtEnabled = directory.TryGetValue(window.EmployeeId, out var employee) && employee.IsOtEnabled;
            result.Add(BuildSummary(request.CompanyId, window.EmployeeId, request.Year, request.Month, rows, isOtEnabled));
        }

        return result;
    }

    public async Task<bool> Handle(IsMonthlyAttendanceApprovedQuery request, CancellationToken cancellationToken)
    {
        var (start, end) = MonthRange(request.Year, request.Month);
        var month = db.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == request.CompanyId && a.AttendanceDate >= start && a.AttendanceDate < end);

        // Two index seeks instead of loading every row's flag: approved = has rows and none unapproved.
        return await month.AnyAsync(cancellationToken) && !await month.AnyAsync(a => !a.IsApproved, cancellationToken);
    }

    private static PayrollMonthlyAttendanceSummaryDto BuildSummary(
        Guid companyId,
        Guid employeeId,
        int year,
        int month,
        IReadOnlyList<DayRow> rows,
        bool isOtEnabled)
    {
        var totalDays = DateTime.DaysInMonth(year, month);
        var presentStatuses = new HashSet<AttendanceStatus>
        {
            AttendanceStatus.Present,
            AttendanceStatus.Late,
            AttendanceStatus.EarlyOut,
            AttendanceStatus.ManualPresent,
            AttendanceStatus.HolidayPresent,
            AttendanceStatus.WeeklyOffPresent,
            AttendanceStatus.HalfDay,
        };

        decimal Present() => rows.Count(x => presentStatuses.Contains(x.Status));
        decimal Absent() => rows.Count(x => AttendanceReportHelper.IsAbsent(x.Status));
        decimal Late() => rows.Count(x => x.Status == AttendanceStatus.Late);
        decimal Leave() => rows.Count(x => x.Status == AttendanceStatus.Leave);
        decimal Lwp() => rows.Count(x => x.Status == AttendanceStatus.LeaveWithoutPay);
        decimal HolidayPresent() => rows.Count(x => x.Status == AttendanceStatus.HolidayPresent);
        decimal WeeklyOffPresent() => rows.Count(x => x.Status == AttendanceStatus.WeeklyOffPresent);
        decimal Missing() => rows.Count(x => x.Status == AttendanceStatus.MissingPunch);
        var workingDays = rows.Count(x => x.DayType == DayType.WorkingDay || x.DayType == DayType.SpecialWorkingDay);

        var overtimeMinutes = isOtEnabled ? rows.Sum(x => x.OvertimeMinutes) : 0;
        var overtimeHours = rows.Sum(r => OvertimeHourRules.ResolveOtHours(r.OvertimeMinutes, isOtEnabled));
        // Job Card rule for Compliance readers: each day's OT is capped at 2 hours before bucketing.
        var complianceOvertimeHours = rows.Sum(r =>
            OvertimeHourRules.ResolveOtHours(r.OvertimeMinutes, isOtEnabled, capAtComplianceLimit: true));

        return new PayrollMonthlyAttendanceSummaryDto(
            companyId,
            employeeId,
            year,
            month,
            rows.All(x => x.IsApproved),
            totalDays,
            workingDays,
            Present(),
            Absent(),
            Leave(),
            Lwp(),
            Late(),
            HolidayPresent(),
            WeeklyOffPresent(),
            overtimeMinutes,
            overtimeHours,
            0,
            0,
            Missing(),
            complianceOvertimeHours);
    }

    /// <summary>
    /// The month, narrowed to the employment window. Days before joining or after separation are not the
    /// employee's absences: daily processing still writes them as Absent, so they must not be counted.
    /// TotalDays in the summary stays the whole month; payroll prorates by employed days itself.
    /// </summary>
    public static (DateTime Start, DateTime End) EmploymentRange(int year, int month, DateOnly? from, DateOnly? to)
    {
        var (start, end) = MonthRange(year, month);
        if (from is { } f && f.ToDateTime(TimeOnly.MinValue) > start)
        {
            start = f.ToDateTime(TimeOnly.MinValue);
        }

        if (to is { } t && t.AddDays(1).ToDateTime(TimeOnly.MinValue) < end)
        {
            end = t.AddDays(1).ToDateTime(TimeOnly.MinValue);
        }

        return (start, end);
    }

    private static (DateTime Start, DateTime End) MonthRange(int year, int month)
    {
        var start = new DateTime(year, month, 1, 0, 0, 0, DateTimeKind.Unspecified);
        var end = start.AddMonths(1);
        return (start, end);
    }
}
