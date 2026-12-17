using MediatR;
using Microsoft.EntityFrameworkCore;
using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Domain.Enums;

namespace AttendanceService.Application.Features.Attendance.Queries;

/// <summary>Attendance totals for one day, counting only employees who are active in HR today.</summary>
public sealed record AttendanceDashboardDayDto(
    DateTime Date,
    int Records,
    int Present,
    int Late,
    int Absent,
    int Leave,
    int MissingPunch,
    int Off,
    int OvertimeMinutes);

public sealed record GetAttendanceDashboardQuery(Guid CompanyId, DateTime FromDate, DateTime ToDate)
    : IRequest<IReadOnlyList<AttendanceDashboardDayDto>>;

public sealed class AttendanceDashboardQueryHandler(IAttendanceDbContext db, IEmployeeDirectory employeeDirectory)
    : IRequestHandler<GetAttendanceDashboardQuery, IReadOnlyList<AttendanceDashboardDayDto>>
{
    /// <summary>The longest range one request may cover.</summary>
    public const int MaxDays = 400;

    private static readonly AttendanceStatus[] PresentStatuses =
    [
        AttendanceStatus.Present, AttendanceStatus.Late, AttendanceStatus.EarlyOut, AttendanceStatus.HalfDay,
        AttendanceStatus.HolidayPresent, AttendanceStatus.WeeklyOffPresent, AttendanceStatus.ManualPresent,
    ];

    public async Task<IReadOnlyList<AttendanceDashboardDayDto>> Handle(
        GetAttendanceDashboardQuery request,
        CancellationToken cancellationToken)
    {
        var (start, end) = AttendanceDateRange.ToInclusiveRange(request.FromDate, request.ToDate);
        if ((end - start).TotalDays > MaxDays)
        {
            start = end.AddDays(-MaxDays);
        }

        var activeIds = await employeeDirectory.GetActiveEmployeeIdsAsync(request.CompanyId, cancellationToken);
        if (activeIds.Count == 0)
        {
            return [];
        }

        var grouped = await db.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == request.CompanyId
                && a.AttendanceDate >= start
                && a.AttendanceDate < end
                && activeIds.Contains(a.EmployeeId))
            .GroupBy(a => new { a.AttendanceDate, a.Status })
            .Select(g => new
            {
                g.Key.AttendanceDate,
                g.Key.Status,
                Count = g.Count(),
                Late = g.Sum(a => a.LateMinutes > 0 ? 1 : 0),
                Ot = g.Sum(a => a.OvertimeMinutes),
            })
            .ToListAsync(cancellationToken);

        return grouped
            .GroupBy(x => x.AttendanceDate.Date)
            .OrderBy(g => g.Key)
            .Select(g => new AttendanceDashboardDayDto(
                g.Key,
                g.Sum(x => x.Count),
                g.Where(x => PresentStatuses.Contains(x.Status)).Sum(x => x.Count),
                // Late counts anyone who arrived late, whatever their final status.
                g.Where(x => PresentStatuses.Contains(x.Status) || x.Status == AttendanceStatus.MissingPunch).Sum(x => x.Late),
                g.Where(x => x.Status == AttendanceStatus.Absent).Sum(x => x.Count),
                g.Where(x => x.Status is AttendanceStatus.Leave or AttendanceStatus.LeaveWithoutPay).Sum(x => x.Count),
                g.Where(x => x.Status == AttendanceStatus.MissingPunch).Sum(x => x.Count),
                g.Where(x => x.Status is AttendanceStatus.WeeklyOff or AttendanceStatus.Holiday).Sum(x => x.Count),
                g.Sum(x => x.Ot)))
            .ToList();
    }
}
