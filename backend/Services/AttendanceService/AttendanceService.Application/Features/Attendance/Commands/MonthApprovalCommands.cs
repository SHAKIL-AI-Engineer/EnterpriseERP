using MediatR;
using Microsoft.EntityFrameworkCore;
using AttendanceService.Application.Common.Interfaces;
using Erp.BuildingBlocks.SharedKernel;

namespace AttendanceService.Application.Features.Attendance.Commands;

/// <summary>Approval state of one company's daily attendance for a calendar month.</summary>
public sealed record MonthApprovalStatusDto(
    Guid CompanyId,
    int Year,
    int Month,
    int Total,
    int Approved,
    int Pending,
    int PayrollLocked)
{
    /// <summary>Same rule payroll uses: at least one record, and every record approved.</summary>
    public bool IsFullyApproved => Total > 0 && Pending == 0;
}

public sealed record MonthApprovalResultDto(int Changed, MonthApprovalStatusDto Status);

public sealed record GetMonthApprovalStatusQuery(Guid CompanyId, int Year, int Month) : IRequest<MonthApprovalStatusDto>;

/// <summary>Approves every unapproved daily attendance record of the month. Approved days are skipped by Daily Process.</summary>
public sealed record ApproveAttendanceMonthCommand(Guid CompanyId, int Year, int Month) : IRequest<MonthApprovalResultDto>
{
    /// <summary>Set by the API from the signed-in user; not read from the request body.</summary>
    public Guid? ApprovedBy { get; init; }
}

/// <summary>Withdraws approval for the month so attendance can be corrected and reprocessed. Payroll-locked days are left approved.</summary>
public sealed record RevokeAttendanceMonthApprovalCommand(Guid CompanyId, int Year, int Month) : IRequest<MonthApprovalResultDto>;

public sealed class MonthApprovalHandlers(IAttendanceDbContext db, IPayrollLockQuery? payrollLocks = null) :
    IRequestHandler<GetMonthApprovalStatusQuery, MonthApprovalStatusDto>,
    IRequestHandler<ApproveAttendanceMonthCommand, MonthApprovalResultDto>,
    IRequestHandler<RevokeAttendanceMonthApprovalCommand, MonthApprovalResultDto>
{
    /// <summary>Rows saved per round trip; keeps memory and the history write per batch small.</summary>
    public const int BatchSize = 1000;

    public Task<MonthApprovalStatusDto> Handle(GetMonthApprovalStatusQuery request, CancellationToken cancellationToken) =>
        GetStatusAsync(request.CompanyId, request.Year, request.Month, cancellationToken);

    public async Task<MonthApprovalResultDto> Handle(ApproveAttendanceMonthCommand request, CancellationToken cancellationToken)
    {
        var (start, end) = MonthRange(request.Year, request.Month);
        var changed = 0;
        while (true)
        {
            var batch = await db.DailyAttendances
                .Where(a => a.CompanyId == request.CompanyId
                            && a.AttendanceDate >= start
                            && a.AttendanceDate < end
                            && !a.IsApproved)
                .OrderBy(a => a.Id)
                .Take(BatchSize)
                .ToListAsync(cancellationToken);
            if (batch.Count == 0) break;

            var now = BusinessTime.Now;
            foreach (var attendance in batch)
            {
                attendance.IsApproved = true;
                attendance.ApprovedBy = request.ApprovedBy;
                attendance.ApprovedAt = now;
            }

            await db.SaveChangesAsync(cancellationToken);
            changed += batch.Count;
            ClearTracked();
        }

        return new MonthApprovalResultDto(changed, await GetStatusAsync(request.CompanyId, request.Year, request.Month, cancellationToken));
    }

    public async Task<MonthApprovalResultDto> Handle(RevokeAttendanceMonthApprovalCommand request, CancellationToken cancellationToken)
    {
        var (start, end) = MonthRange(request.Year, request.Month);
        // Once the month's salary is approved or paid, its attendance must stay as paid.
        if (payrollLocks is not null)
            await payrollLocks.EnsureUnlockedAsync(request.CompanyId, start, cancellationToken);
        var changed = 0;
        while (true)
        {
            var batch = await db.DailyAttendances
                .Where(a => a.CompanyId == request.CompanyId
                            && a.AttendanceDate >= start
                            && a.AttendanceDate < end
                            && a.IsApproved
                            && !a.IsPayrollLocked)
                .OrderBy(a => a.Id)
                .Take(BatchSize)
                .ToListAsync(cancellationToken);
            if (batch.Count == 0) break;

            foreach (var attendance in batch)
            {
                attendance.IsApproved = false;
                attendance.ApprovedBy = null;
                attendance.ApprovedAt = null;
            }

            await db.SaveChangesAsync(cancellationToken);
            changed += batch.Count;
            ClearTracked();
        }

        return new MonthApprovalResultDto(changed, await GetStatusAsync(request.CompanyId, request.Year, request.Month, cancellationToken));
    }

    private async Task<MonthApprovalStatusDto> GetStatusAsync(Guid companyId, int year, int month, CancellationToken cancellationToken)
    {
        var (start, end) = MonthRange(year, month);
        var counts = await db.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == companyId && a.AttendanceDate >= start && a.AttendanceDate < end)
            .GroupBy(_ => 1)
            .Select(g => new
            {
                Total = g.Count(),
                Approved = g.Count(a => a.IsApproved),
                Locked = g.Count(a => a.IsPayrollLocked),
            })
            .FirstOrDefaultAsync(cancellationToken);

        var total = counts?.Total ?? 0;
        var approved = counts?.Approved ?? 0;
        return new MonthApprovalStatusDto(companyId, year, month, total, approved, total - approved, counts?.Locked ?? 0);
    }

    private void ClearTracked()
    {
        if (db is DbContext ef) ef.ChangeTracker.Clear();
    }

    private static (DateTime Start, DateTime End) MonthRange(int year, int month)
    {
        if (year is < 2000 or > 2100 || month is < 1 or > 12)
        {
            throw new ArgumentOutOfRangeException(nameof(month), $"Invalid month {year}-{month}.");
        }

        var start = new DateTime(year, month, 1, 0, 0, 0, DateTimeKind.Unspecified);
        return (start, start.AddMonths(1));
    }
}
