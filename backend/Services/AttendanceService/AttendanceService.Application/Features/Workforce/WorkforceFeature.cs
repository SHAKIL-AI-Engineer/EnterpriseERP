using Erp.BuildingBlocks.SharedKernel;
using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Application.Features.Attendance;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Application.Features.Workforce;

/// <summary>
/// Supplies the overtime rate (৳ per hour) per employee. Payroll owns salaries, so the
/// host wires a payroll-backed implementation; without one, OT amounts are left null.
/// </summary>
public interface IEmployeeOtRateProvider
{
    Task<IReadOnlyDictionary<Guid, decimal>> GetOtRatesAsync(Guid companyId, CancellationToken cancellationToken = default);
}

public sealed class NullEmployeeOtRateProvider : IEmployeeOtRateProvider
{
    public Task<IReadOnlyDictionary<Guid, decimal>> GetOtRatesAsync(Guid companyId, CancellationToken cancellationToken = default) =>
        Task.FromResult<IReadOnlyDictionary<Guid, decimal>>(new Dictionary<Guid, decimal>());
}

public sealed class WorkforceValidationException(string code, string message)
    : Erp.BuildingBlocks.SharedKernel.BusinessRuleException(code, message);

internal static class Workforce
{
    /// <summary>Compliance OT cap per day; hours above it are reported as extra OT.</summary>
    public const decimal ComplianceOtHoursPerDay =
        Erp.BuildingBlocks.SharedKernel.OvertimeHourRules.ComplianceMaximumOvertimeMinutesPerDay / 60m;

    public static EmployeeRefDto Ref(Guid employeeId, AttendanceEmployeeProfile? p, int punch = 0, string? code = null) =>
        new(
            employeeId,
            p?.EmployeeID ?? code ?? string.Empty,
            p?.PunchNumber ?? punch,
            p?.FullName ?? code ?? string.Empty,
            p?.DepartmentName ?? string.Empty,
            p?.SectionName ?? string.Empty,
            p?.DesignationName ?? string.Empty,
            p?.LineName ?? string.Empty);

    public static string DayCode(DailyAttendance a) => a.Status switch
    {
        AttendanceStatus.Present or AttendanceStatus.ManualPresent or AttendanceStatus.HolidayPresent
            or AttendanceStatus.WeeklyOffPresent or AttendanceStatus.HalfDay => "P",
        AttendanceStatus.Late => "L",
        AttendanceStatus.EarlyOut => "E",
        AttendanceStatus.MissingPunch => "M",
        AttendanceStatus.Absent => "A",
        AttendanceStatus.Leave or AttendanceStatus.LeaveWithoutPay => "LV",
        AttendanceStatus.WeeklyOff => "W",
        AttendanceStatus.Holiday => "H",
        _ => "",
    };

    public static bool IsPresentLike(AttendanceStatus s) => s is AttendanceStatus.Present or AttendanceStatus.ManualPresent
        or AttendanceStatus.Late or AttendanceStatus.EarlyOut or AttendanceStatus.HalfDay or AttendanceStatus.MissingPunch
        or AttendanceStatus.HolidayPresent or AttendanceStatus.WeeklyOffPresent;

    public static (DateTime Start, DateTime End) Month(int year, int month)
    {
        if (year < 2000 || month is < 1 or > 12)
            throw new WorkforceValidationException("INVALID_MONTH", "Year and month are required (month 1–12).");
        var start = new DateTime(year, month, 1);
        return (start, start.AddMonths(1));
    }

    public static (decimal Regular, decimal Extra) SplitOt(decimal otHours, decimal manualExtraHours)
    {
        var regular = Math.Min(otHours, ComplianceOtHoursPerDay);
        return (regular, otHours - regular + manualExtraHours);
    }

    public static decimal? Amount(decimal hours, decimal? rate) => rate is null ? null : Math.Round(hours * rate.Value, 2);
}

// =============================================================================
// Monthly attendance sheet
// =============================================================================

public sealed record GetMonthlySheetQuery(AttendanceFilterDto Filter, int Year, int Month) : IRequest<MonthlySheetDto>;

public sealed class GetMonthlySheetQueryHandler(
    IAttendanceDbContext db,
    IAttendanceEmployeeQuery employeeQuery,
    IEmployeeDirectory directory,
    IShiftServiceClient shiftClient) : IRequestHandler<GetMonthlySheetQuery, MonthlySheetDto>
{
    /// <summary>Day before the joining date: not yet employed, never an absence.</summary>
    public const string NotJoinedCode = "NJ";

    /// <summary>Day after the last working day: separated, never an absence.</summary>
    public const string SeparatedCode = "SP";

    public async Task<MonthlySheetDto> Handle(GetMonthlySheetQuery request, CancellationToken ct)
    {
        var (start, end) = Workforce.Month(request.Year, request.Month);
        var filter = request.Filter with { FromDate = start, ToDate = end.AddDays(-1), Date = null };
        var profiles = await employeeQuery.GetProfilesAsync(AttendanceReportHelper.ToEmployeeFilter(filter), ct);
        var employees = await directory.GetEmployeesByIdAsync(filter.CompanyId, ct);
        var rows = await AttendanceReportHelper.LoadAttendancesAsync(db, filter, employeeQuery, ct);
        var complianceShifts = filter.CapOvertimeAtComplianceLimit
            ? await shiftClient.GetShiftsAsync(filter.CompanyId, ct)
            : null;
        var byEmployee = rows.GroupBy(r => r.EmployeeId).ToDictionary(g => g.Key, g => g.ToDictionary(r => r.AttendanceDate.Date));

        var dates = Enumerable.Range(0, (end - start).Days).Select(i => start.AddDays(i)).ToList();
        var monthStart = DateOnly.FromDateTime(start);
        var monthEnd = DateOnly.FromDateTime(end.AddDays(-1));
        var ids = profiles.Keys.Union(byEmployee.Keys).ToList();
        var employment = await employeeQuery.GetEmploymentAsync(filter.CompanyId, ids, ct);

        // Same rule as salary processing (EmploymentWindowRules): only people employed at some point in the month.
        // Someone HR has no dates for is kept when they have attendance, as before.
        var windows = new Dictionary<Guid, (DateOnly Start, DateOnly End)?>();
        foreach (var id in ids)
        {
            windows[id] = employment.TryGetValue(id, out var job)
                ? EmploymentWindowRules.Resolve(job.JoinDate, job.SeparationDate, job.IsActive, job.Status, monthStart, monthEnd)
                : byEmployee.ContainsKey(id) ? (monthStart, monthEnd) : null;
        }

        var result = ids
            .Where(id => windows[id] is not null)
            .Select(id =>
            {
                var window = windows[id]!.Value;
                employment.TryGetValue(id, out var job);
                profiles.TryGetValue(id, out var profile);
                byEmployee.TryGetValue(id, out var days);
                var otEnabled = employees.TryGetValue(id, out var e) && e.IsOtEnabled;
                int present = 0, late = 0, absent = 0, leave = 0, weekend = 0, holiday = 0, missing = 0;
                decimal ot = 0;
                var cells = dates.Select(d =>
                {
                    var day = DateOnly.FromDateTime(d);
                    // Outside the employment window: daily processing may have written Absent here, but these
                    // are not the employee's days, so they are marked and never counted (payroll does the same).
                    if (day < window.Start)
                        return new MonthlySheetDayDto(AttendanceReportHelper.FormatDate(d), NotJoinedCode, null, null);
                    if (day > window.End)
                        return new MonthlySheetDayDto(AttendanceReportHelper.FormatDate(d), SeparatedCode, null, null);
                    if (days is null || !days.TryGetValue(d, out var a))
                        return new MonthlySheetDayDto(AttendanceReportHelper.FormatDate(d), "", null, null);
                    var code = Workforce.DayCode(a);
                    var displayOutTime = AttendanceReportHelper.ResolveDisplayOutTime(a, otEnabled, complianceShifts);
                    switch (code)
                    {
                        case "P" or "E": present++; break;
                        case "M": present++; missing++; break;
                        case "L": late++; break;
                        case "A": absent++; break;
                        case "LV": leave++; break;
                        case "W": weekend++; break;
                        case "H": holiday++; break;
                    }
                    ot += AttendanceReportHelper.ResolveOtHours(
                        a.OvertimeMinutes,
                        otEnabled,
                        filter.CapOvertimeAtComplianceLimit);
                    return new MonthlySheetDayDto(
                        AttendanceReportHelper.FormatDate(d),
                        code,
                        a.InTime.HasValue ? AttendanceReportHelper.FormatTime(a.InTime) : null,
                        displayOutTime.HasValue ? AttendanceReportHelper.FormatTime(displayOutTime) : null);
                }).ToList();
                var first = days?.Values.FirstOrDefault();
                return new MonthlySheetRowDto(
                    Workforce.Ref(id, profile, first?.PunchNumber ?? 0, first?.EmployeeID),
                    cells, present, late, absent, leave, weekend, holiday, ot,
                    job is null ? null : Iso(job.JoinDate),
                    job?.SeparationDate is { } sep ? Iso(sep) : null,
                    job?.Status,
                    Iso(window.Start),
                    Iso(window.End),
                    window.End.DayNumber - window.Start.DayNumber + 1,
                    missing);
            })
            .OrderBy(r => r.Employee.EmployeeCode, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var joined = result.Count(r => r.JoinDate is { } j && string.CompareOrdinal(j, Iso(monthStart)) >= 0 && string.CompareOrdinal(j, Iso(monthEnd)) <= 0);
        var separated = result.Count(r => r.SeparationDate is { } x && string.CompareOrdinal(x, Iso(monthStart)) >= 0 && string.CompareOrdinal(x, Iso(monthEnd)) <= 0);
        return new MonthlySheetDto(request.Year, request.Month, dates.Select(AttendanceReportHelper.FormatDate).ToList(), result, joined, separated);
    }

    private static string Iso(DateOnly d) => d.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
}

// =============================================================================
// Late attendance & early departure
// =============================================================================

public sealed record GetLateEarlyReportQuery(AttendanceFilterDto Filter, bool EarlyOnly) : IRequest<LateEarlyReportDto>;

public sealed class GetLateEarlyReportQueryHandler(
    IAttendanceDbContext db,
    IAttendanceEmployeeQuery employeeQuery) : IRequestHandler<GetLateEarlyReportQuery, LateEarlyReportDto>
{
    public async Task<LateEarlyReportDto> Handle(GetLateEarlyReportQuery request, CancellationToken ct)
    {
        var rows = (await AttendanceReportHelper.LoadAttendancesAsync(db, request.Filter, employeeQuery, ct))
            .Where(a => request.EarlyOnly ? a.EarlyOutMinutes > 0 : a.LateMinutes > 0 || a.EarlyOutMinutes > 0)
            .ToList();
        var ids = rows.Select(r => r.Id).ToList();
        var approvals = await db.EarlyDepartureApprovals.AsNoTracking()
            .Where(x => x.CompanyId == request.Filter.CompanyId && ids.Contains(x.DailyAttendanceId))
            .ToDictionaryAsync(x => x.DailyAttendanceId, ct);
        var profiles = await employeeQuery.GetProfilesAsync(AttendanceReportHelper.ToEmployeeFilter(request.Filter), ct);

        var records = rows.Select(a =>
        {
            profiles.TryGetValue(a.EmployeeId, out var p);
            approvals.TryGetValue(a.Id, out var approval);
            return new LateEarlyRecordDto(
                a.Id,
                Workforce.Ref(a.EmployeeId, p, a.PunchNumber, a.EmployeeID),
                AttendanceReportHelper.FormatDate(a.AttendanceDate),
                a.ShiftName,
                a.InTime.HasValue ? AttendanceReportHelper.FormatTime(a.InTime) : null,
                a.OutTime.HasValue ? AttendanceReportHelper.FormatTime(a.OutTime) : null,
                a.LateMinutes,
                a.EarlyOutMinutes,
                a.Remarks,
                approval is not null,
                approval?.Reason);
        }).ToList();

        var summary = new LateEarlySummaryDto(
            records.Count,
            records.Count(r => r.LateMinutes > 0),
            records.Count(r => r.EarlyMinutes > 0),
            records.Count(r => r.LateMinutes > 0 && r.EarlyMinutes > 0),
            records.Sum(r => r.LateMinutes),
            records.Sum(r => r.EarlyMinutes),
            records.GroupBy(r => r.Employee.EmployeeId).Count(g => g.Count() >= 3));

        return new LateEarlyReportDto(summary, records);
    }
}

public sealed record ApproveEarlyDeparturesCommand(ApproveEarlyDeparturesRequest Request) : IRequest<ApproveEarlyDeparturesResult>;

public sealed class ApproveEarlyDeparturesCommandHandler(IAttendanceDbContext db)
    : IRequestHandler<ApproveEarlyDeparturesCommand, ApproveEarlyDeparturesResult>
{
    public async Task<ApproveEarlyDeparturesResult> Handle(ApproveEarlyDeparturesCommand command, CancellationToken ct)
    {
        var r = command.Request;
        if (r.AttendanceIds is not { Count: > 0 })
            throw new WorkforceValidationException("NO_RECORDS", "Select at least one early departure.");

        var ids = r.AttendanceIds.Distinct().ToList();
        var rows = await db.DailyAttendances
            .Where(a => a.CompanyId == r.CompanyId && ids.Contains(a.Id) && a.EarlyOutMinutes > 0)
            .ToListAsync(ct);
        var already = await db.EarlyDepartureApprovals
            .Where(x => x.CompanyId == r.CompanyId && ids.Contains(x.DailyAttendanceId))
            .Select(x => x.DailyAttendanceId)
            .ToListAsync(ct);

        var now = DateTimeOffset.UtcNow;
        var approved = 0;
        foreach (var a in rows.Where(a => !already.Contains(a.Id) && !a.IsPayrollLocked))
        {
            db.EarlyDepartureApprovals.Add(new EarlyDepartureApproval
            {
                Id = Guid.NewGuid(),
                CompanyId = r.CompanyId,
                DailyAttendanceId = a.Id,
                EmployeeId = a.EmployeeId,
                AttendanceDate = a.AttendanceDate,
                Reason = string.IsNullOrWhiteSpace(r.Reason) ? "Gate pass" : r.Reason.Trim(),
                ApprovedAt = now,
                CreatedAt = now,
            });
            approved++;
        }
        await db.SaveChangesAsync(ct);
        return new ApproveEarlyDeparturesResult(approved, ids.Count - approved);
    }
}

public sealed record GetEarlyMinutesQuery(Guid CompanyId, int Year, int Month) : IRequest<IReadOnlyList<EmployeeEarlyMinutesDto>>;

public sealed class GetEarlyMinutesQueryHandler(IAttendanceDbContext db)
    : IRequestHandler<GetEarlyMinutesQuery, IReadOnlyList<EmployeeEarlyMinutesDto>>
{
    public async Task<IReadOnlyList<EmployeeEarlyMinutesDto>> Handle(GetEarlyMinutesQuery request, CancellationToken ct)
    {
        var (start, end) = Workforce.Month(request.Year, request.Month);
        var rows = await db.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == request.CompanyId && a.AttendanceDate >= start && a.AttendanceDate < end && a.EarlyOutMinutes > 0)
            .Select(a => new { a.Id, a.EmployeeId, a.EarlyOutMinutes })
            .ToListAsync(ct);
        var approved = (await db.EarlyDepartureApprovals.AsNoTracking()
            .Where(x => x.CompanyId == request.CompanyId && x.AttendanceDate >= start && x.AttendanceDate < end)
            .Select(x => x.DailyAttendanceId)
            .ToListAsync(ct)).ToHashSet();

        return rows.GroupBy(r => r.EmployeeId).Select(g =>
        {
            var total = g.Sum(x => x.EarlyOutMinutes);
            var ok = g.Where(x => approved.Contains(x.Id)).Sum(x => x.EarlyOutMinutes);
            return new EmployeeEarlyMinutesDto(g.Key, total, ok, total - ok);
        }).ToList();
    }
}

// =============================================================================
// OT sheet (per day) and monthly OT sheet (per employee)
// =============================================================================

public sealed record GetOtSheetQuery(AttendanceFilterDto Filter, bool PerDay) : IRequest<IReadOnlyList<OtSheetRowDto>>;

public sealed class GetOtSheetQueryHandler(
    IAttendanceDbContext db,
    IAttendanceEmployeeQuery employeeQuery,
    IEmployeeDirectory directory,
    IEmployeeOtRateProvider rates,
    IShiftServiceClient shiftClient) : IRequestHandler<GetOtSheetQuery, IReadOnlyList<OtSheetRowDto>>
{
    public async Task<IReadOnlyList<OtSheetRowDto>> Handle(GetOtSheetQuery request, CancellationToken ct)
    {
        var f = request.Filter;
        var rows = await AttendanceReportHelper.LoadAttendancesAsync(db, f, employeeQuery, ct);
        var (start, end) = AttendanceReportHelper.ResolveRange(f);
        var extras = await db.ExtraOtEntries.AsNoTracking()
            .Where(x => x.CompanyId == f.CompanyId && x.WorkDate >= start && x.WorkDate < end)
            .ToListAsync(ct);
        var extraByKey = extras.GroupBy(x => (x.EmployeeId, x.WorkDate.Date)).ToDictionary(g => g.Key, g => g.Sum(x => x.Minutes) / 60m);
        var profiles = await employeeQuery.GetProfilesAsync(AttendanceReportHelper.ToEmployeeFilter(f), ct);
        var employees = await directory.GetEmployeesByIdAsync(f.CompanyId, ct);
        var rateMap = await rates.GetOtRatesAsync(f.CompanyId, ct);
        var complianceShifts = f.CapOvertimeAtComplianceLimit
            ? await shiftClient.GetShiftsAsync(f.CompanyId, ct)
            : null;

        // One line per employee-day that has machine OT or manual extra OT.
        var lines = rows.Select(a =>
            {
                var isOtEnabled = employees.TryGetValue(a.EmployeeId, out var e) && e.IsOtEnabled;
                return new
                {
                    a.EmployeeId,
                    Date = a.AttendanceDate.Date,
                    a.InTime,
                    OutTime = AttendanceReportHelper.ResolveDisplayOutTime(a, isOtEnabled, complianceShifts),
                    a.PunchNumber,
                    a.EmployeeID,
                    Ot = AttendanceReportHelper.ResolveOtHours(
                        a.OvertimeMinutes,
                        isOtEnabled,
                        f.CapOvertimeAtComplianceLimit),
                };
            })
            .ToList();
        var seen = lines.Select(l => (l.EmployeeId, l.Date)).ToHashSet();
        foreach (var x in extras.Where(x => !seen.Contains((x.EmployeeId, x.WorkDate.Date)) && (profiles.Count == 0 || profiles.ContainsKey(x.EmployeeId))))
        {
            lines.Add(new { x.EmployeeId, Date = x.WorkDate.Date, InTime = (DateTime?)null, OutTime = (DateTime?)null, x.PunchNumber, x.EmployeeID, Ot = 0m });
            seen.Add((x.EmployeeId, x.WorkDate.Date));
        }

        var computed = lines.Select(l =>
        {
            extraByKey.TryGetValue((l.EmployeeId, l.Date), out var manual);
            var (regular, extra) = Workforce.SplitOt(l.Ot, manual);
            return new { l, regular, extra };
        }).Where(x => x.regular > 0 || x.extra > 0).ToList();

        if (request.PerDay)
        {
            return computed
                .OrderBy(x => x.l.Date).ThenBy(x => x.l.EmployeeID)
                .Select(x =>
                {
                    profiles.TryGetValue(x.l.EmployeeId, out var p);
                    decimal? rate = rateMap.TryGetValue(x.l.EmployeeId, out var r) ? r : null;
                    return new OtSheetRowDto(
                        Workforce.Ref(x.l.EmployeeId, p, x.l.PunchNumber, x.l.EmployeeID),
                        AttendanceReportHelper.FormatDate(x.l.Date),
                        x.l.InTime.HasValue ? AttendanceReportHelper.FormatTime(x.l.InTime) : null,
                        x.l.OutTime.HasValue ? AttendanceReportHelper.FormatTime(x.l.OutTime) : null,
                        x.regular, x.extra, rate, Workforce.Amount(x.regular + x.extra, rate));
                })
                .ToList();
        }

        return computed
            .GroupBy(x => x.l.EmployeeId)
            .Select(g =>
            {
                profiles.TryGetValue(g.Key, out var p);
                var first = g.First().l;
                decimal? rate = rateMap.TryGetValue(g.Key, out var r) ? r : null;
                var regular = g.Sum(x => x.regular);
                var extra = g.Sum(x => x.extra);
                return new OtSheetRowDto(Workforce.Ref(g.Key, p, first.PunchNumber, first.EmployeeID), null, null, null,
                    regular, extra, rate, Workforce.Amount(regular + extra, rate));
            })
            .OrderBy(r => r.Employee.EmployeeCode, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }
}

// =============================================================================
// Extra OT manual
// =============================================================================

public sealed record GetExtraOtEntriesQuery(AttendanceFilterDto Filter) : IRequest<IReadOnlyList<ExtraOtEntryDto>>;

public sealed class GetExtraOtEntriesQueryHandler(IAttendanceDbContext db, IAttendanceEmployeeQuery employeeQuery)
    : IRequestHandler<GetExtraOtEntriesQuery, IReadOnlyList<ExtraOtEntryDto>>
{
    public async Task<IReadOnlyList<ExtraOtEntryDto>> Handle(GetExtraOtEntriesQuery request, CancellationToken ct)
    {
        var (start, end) = AttendanceReportHelper.ResolveRange(request.Filter);
        var entries = await db.ExtraOtEntries.AsNoTracking()
            .Where(x => x.CompanyId == request.Filter.CompanyId && x.WorkDate >= start && x.WorkDate < end)
            .OrderByDescending(x => x.WorkDate).ThenByDescending(x => x.CreatedAt)
            .ToListAsync(ct);
        var profiles = await employeeQuery.GetProfilesAsync(new AttendanceEmployeeFilter(request.Filter.CompanyId), ct);
        return entries.Select(x => ToDto(x, profiles.GetValueOrDefault(x.EmployeeId))).ToList();
    }

    internal static ExtraOtEntryDto ToDto(ExtraOtEntry x, AttendanceEmployeeProfile? p) =>
        new(x.Id, Workforce.Ref(x.EmployeeId, p, x.PunchNumber, x.EmployeeID), AttendanceReportHelper.FormatDate(x.WorkDate),
            Math.Round(x.Minutes / 60m, 2), x.Reason, x.ApprovedBy, x.CreatedAt);
}

public sealed record CreateExtraOtCommand(CreateExtraOtRequest Request, string? EnteredBy) : IRequest<ExtraOtEntryDto>;

public sealed class CreateExtraOtCommandHandler(IAttendanceDbContext db, IAttendanceEmployeeQuery employeeQuery, IPayrollLockQuery? payrollLocks = null)
    : IRequestHandler<CreateExtraOtCommand, ExtraOtEntryDto>
{
    public async Task<ExtraOtEntryDto> Handle(CreateExtraOtCommand command, CancellationToken ct)
    {
        var r = command.Request;
        if (r.Hours is <= 0 or > 12)
            throw new WorkforceValidationException("INVALID_HOURS", "Hours must be more than 0 and at most 12.");
        if (string.IsNullOrWhiteSpace(r.Reason))
            throw new WorkforceValidationException("REASON_REQUIRED", "Reason is required.");

        var profiles = await employeeQuery.GetProfilesAsync(new AttendanceEmployeeFilter(r.CompanyId), ct);
        if (!profiles.TryGetValue(r.EmployeeId, out var profile))
            throw new WorkforceValidationException("EMPLOYEE_NOT_FOUND", "Employee not found in this company.");

        var date = r.Date.Date;
        if (await db.ExtraOtEntries.AnyAsync(x => x.CompanyId == r.CompanyId && x.EmployeeId == r.EmployeeId && x.WorkDate == date, ct))
            throw new WorkforceValidationException("DUPLICATE", "Extra OT for this employee and date already exists.");
        if (await db.DailyAttendances.AnyAsync(a => a.CompanyId == r.CompanyId && a.EmployeeId == r.EmployeeId && a.AttendanceDate == date && a.IsPayrollLocked, ct))
            throw new WorkforceValidationException("PAYROLL_LOCKED", "That day is locked by payroll.");
        if (payrollLocks is not null && await payrollLocks.IsLockedAsync(r.CompanyId, date, ct))
            throw new WorkforceValidationException("PAYROLL_LOCKED", $"Salary for {date:MMMM yyyy} is already approved or paid.");

        var entry = new ExtraOtEntry
        {
            Id = Guid.NewGuid(),
            CompanyId = r.CompanyId,
            EmployeeId = r.EmployeeId,
            PunchNumber = profile.PunchNumber,
            EmployeeID = profile.EmployeeID,
            WorkDate = date,
            Minutes = (int)Math.Round(r.Hours * 60m),
            Reason = r.Reason.Trim(),
            ApprovedBy = command.EnteredBy,
            CreatedAt = DateTimeOffset.UtcNow,
        };
        db.ExtraOtEntries.Add(entry);
        await db.SaveChangesAsync(ct);
        return GetExtraOtEntriesQueryHandler.ToDto(entry, profile);
    }
}

public sealed record DeleteExtraOtCommand(Guid CompanyId, Guid Id) : IRequest<bool>;

public sealed class DeleteExtraOtCommandHandler(IAttendanceDbContext db, IPayrollLockQuery? payrollLocks = null) : IRequestHandler<DeleteExtraOtCommand, bool>
{
    public async Task<bool> Handle(DeleteExtraOtCommand command, CancellationToken ct)
    {
        var entry = await db.ExtraOtEntries.FirstOrDefaultAsync(x => x.Id == command.Id && x.CompanyId == command.CompanyId, ct);
        if (entry is null) return false;
        if (payrollLocks is not null && await payrollLocks.IsLockedAsync(command.CompanyId, entry.WorkDate, ct))
            throw new WorkforceValidationException("PAYROLL_LOCKED", $"Salary for {entry.WorkDate:MMMM yyyy} is already approved or paid.");
        entry.IsDeleted = true;
        entry.DeletedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return true;
    }
}

// =============================================================================
// Roster
// =============================================================================

public sealed record GetRosterQuery(AttendanceFilterDto Filter, int Days) : IRequest<RosterDto>;

public sealed class GetRosterQueryHandler(IAttendanceDbContext db, IAttendanceEmployeeQuery employeeQuery)
    : IRequestHandler<GetRosterQuery, RosterDto>
{
    public async Task<RosterDto> Handle(GetRosterQuery request, CancellationToken ct)
    {
        var days = Math.Clamp(request.Days, 1, 31);
        var from = request.Filter.FromDate.Date;
        var to = from.AddDays(days);
        var profiles = await employeeQuery.GetProfilesAsync(AttendanceReportHelper.ToEmployeeFilter(request.Filter), ct);
        var ids = profiles.Keys.ToList();
        var planned = await db.RosterAssignments.AsNoTracking()
            .Where(x => x.CompanyId == request.Filter.CompanyId && x.RosterDate >= from && x.RosterDate < to && ids.Contains(x.EmployeeId))
            .ToListAsync(ct);
        var map = planned.ToDictionary(x => (x.EmployeeId, x.RosterDate.Date));

        var cells = new List<RosterCellDto>(ids.Count * days);
        foreach (var id in ids)
        {
            for (var i = 0; i < days; i++)
            {
                var d = from.AddDays(i);
                cells.Add(map.TryGetValue((id, d), out var a)
                    ? new RosterCellDto(id, AttendanceReportHelper.FormatDate(d), a.IsOffDay ? "Off" : a.ShiftName, true)
                    // Unplanned days default to the general shift, Friday off.
                    : new RosterCellDto(id, AttendanceReportHelper.FormatDate(d), d.DayOfWeek == DayOfWeek.Friday ? "Off" : "General", false));
            }
        }

        var employees = profiles.Values
            .OrderBy(p => p.EmployeeID, StringComparer.OrdinalIgnoreCase)
            .Select(p => Workforce.Ref(p.Id, p))
            .ToList();
        return new RosterDto(AttendanceReportHelper.FormatDate(from), days, employees, cells);
    }
}

public sealed record SaveRosterCommand(SaveRosterRequest Request) : IRequest<SaveRosterResult>;

public sealed class SaveRosterCommandHandler(IAttendanceDbContext db) : IRequestHandler<SaveRosterCommand, SaveRosterResult>
{
    public async Task<SaveRosterResult> Handle(SaveRosterCommand command, CancellationToken ct)
    {
        var r = command.Request;
        if (r.Cells is not { Count: > 0 })
            throw new WorkforceValidationException("NO_CHANGES", "Nothing to save.");
        if (r.Cells.Count > 5000)
            throw new WorkforceValidationException("TOO_MANY", "Save at most 5000 roster cells at a time.");

        var cells = r.Cells
            .GroupBy(c => (c.EmployeeId, c.Date.Date))
            .Select(g => g.Last())
            .ToList();
        var ids = cells.Select(c => c.EmployeeId).Distinct().ToList();
        var min = cells.Min(c => c.Date.Date);
        var max = cells.Max(c => c.Date.Date).AddDays(1);
        var existing = await db.RosterAssignments
            .Where(x => x.CompanyId == r.CompanyId && ids.Contains(x.EmployeeId) && x.RosterDate >= min && x.RosterDate < max)
            .ToListAsync(ct);
        var map = existing.ToDictionary(x => (x.EmployeeId, x.RosterDate.Date));

        int created = 0, updated = 0;
        var now = DateTimeOffset.UtcNow;
        foreach (var c in cells)
        {
            var shift = string.IsNullOrWhiteSpace(c.Shift) ? "General" : c.Shift.Trim();
            var off = shift.Equals("Off", StringComparison.OrdinalIgnoreCase);
            if (map.TryGetValue((c.EmployeeId, c.Date.Date), out var a))
            {
                a.ShiftName = off ? "Off" : shift;
                a.IsOffDay = off;
                a.UpdatedAt = now;
                updated++;
            }
            else
            {
                db.RosterAssignments.Add(new RosterAssignment
                {
                    Id = Guid.NewGuid(),
                    CompanyId = r.CompanyId,
                    EmployeeId = c.EmployeeId,
                    RosterDate = c.Date.Date,
                    ShiftName = off ? "Off" : shift,
                    IsOffDay = off,
                    CreatedAt = now,
                });
                created++;
            }
        }
        await db.SaveChangesAsync(ct);
        return new SaveRosterResult(created, updated);
    }
}

// =============================================================================
// Absence (left) letters — Labour Act §27(3A)
// =============================================================================

public sealed record GetAbsenceLettersQuery(AttendanceFilterDto Filter, DateTime AsOf, int MinAbsentDays) : IRequest<IReadOnlyList<AbsenceLetterRowDto>>;

public sealed class GetAbsenceLettersQueryHandler(IAttendanceDbContext db, IAttendanceEmployeeQuery employeeQuery)
    : IRequestHandler<GetAbsenceLettersQuery, IReadOnlyList<AbsenceLetterRowDto>>
{
    public async Task<IReadOnlyList<AbsenceLetterRowDto>> Handle(GetAbsenceLettersQuery request, CancellationToken ct)
    {
        var asOf = request.AsOf.Date;
        var from = asOf.AddDays(-90);
        var companyId = request.Filter.CompanyId;
        var profiles = await employeeQuery.GetProfilesAsync(AttendanceReportHelper.ToEmployeeFilter(request.Filter), ct);
        var ids = profiles.Keys.ToList();

        var rows = await db.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == companyId && a.AttendanceDate >= from && a.AttendanceDate <= asOf && ids.Contains(a.EmployeeId))
            .Select(a => new { a.EmployeeId, a.AttendanceDate, a.Status })
            .ToListAsync(ct);
        var letters = await db.AbsenceLetters.AsNoTracking()
            .Where(x => x.CompanyId == companyId && ids.Contains(x.EmployeeId) && x.LastPresentDate >= from)
            .ToListAsync(ct);

        var result = new List<AbsenceLetterRowDto>();
        foreach (var g in rows.GroupBy(r => r.EmployeeId))
        {
            var ordered = g.OrderBy(r => r.AttendanceDate).ToList();
            var lastPresent = ordered.LastOrDefault(r => Workforce.IsPresentLike(r.Status));
            if (lastPresent is null) continue;
            var after = ordered.Where(r => r.AttendanceDate > lastPresent.AttendanceDate).ToList();
            // Rest days between absences do not break the streak; any other status does.
            if (after.Any(r => r.Status is not (AttendanceStatus.Absent or AttendanceStatus.WeeklyOff or AttendanceStatus.Holiday))) continue;
            var absent = after.Count(r => r.Status == AttendanceStatus.Absent);
            if (absent < request.MinAbsentDays) continue;

            var mine = letters.Where(l => l.EmployeeId == g.Key && l.LastPresentDate.Date == lastPresent.AttendanceDate.Date).ToList();
            string? On(int stage) => mine.Where(l => l.Stage == stage).Select(l => AttendanceReportHelper.FormatDate(l.IssuedOn)).FirstOrDefault();
            var maxStage = mine.Count == 0 ? 0 : mine.Max(l => l.Stage);
            profiles.TryGetValue(g.Key, out var p);
            result.Add(new AbsenceLetterRowDto(
                Workforce.Ref(g.Key, p),
                AttendanceReportHelper.FormatDate(lastPresent.AttendanceDate),
                absent,
                On(1), On(2), On(3),
                maxStage switch { 1 => "1st letter", 2 => "2nd letter", 3 => "Final (left)", _ => "Not sent" }));
        }

        return result.OrderByDescending(r => r.AbsentDays).ToList();
    }
}

public sealed record IssueAbsenceLetterCommand(IssueAbsenceLetterRequest Request) : IRequest<AbsenceLetterDto>;

public sealed class IssueAbsenceLetterCommandHandler(IAttendanceDbContext db) : IRequestHandler<IssueAbsenceLetterCommand, AbsenceLetterDto>
{
    public async Task<AbsenceLetterDto> Handle(IssueAbsenceLetterCommand command, CancellationToken ct)
    {
        var r = command.Request;
        if (r.Stage is < 1 or > 3)
            throw new WorkforceValidationException("INVALID_STAGE", "Stage must be 1 (first), 2 (second) or 3 (final).");
        var last = r.LastPresentDate.Date;
        var earlier = await db.AbsenceLetters
            .Where(x => x.CompanyId == r.CompanyId && x.EmployeeId == r.EmployeeId && x.LastPresentDate == last)
            .ToListAsync(ct);
        if (earlier.Any(x => x.Stage == r.Stage))
            throw new WorkforceValidationException("ALREADY_ISSUED", "This letter was already issued.");
        if (r.Stage > 1 && !earlier.Any(x => x.Stage == r.Stage - 1))
            throw new WorkforceValidationException("PREVIOUS_STAGE_MISSING", "Issue the previous letter first.");

        var letter = new AbsenceLetter
        {
            Id = Guid.NewGuid(),
            CompanyId = r.CompanyId,
            EmployeeId = r.EmployeeId,
            LastPresentDate = last,
            Stage = r.Stage,
            IssuedOn = DateTime.Today,
            Remarks = r.Remarks?.Trim(),
            CreatedAt = DateTimeOffset.UtcNow,
        };
        db.AbsenceLetters.Add(letter);
        await db.SaveChangesAsync(ct);
        return new AbsenceLetterDto(letter.Id, letter.EmployeeId, AttendanceReportHelper.FormatDate(last), letter.Stage,
            AttendanceReportHelper.FormatDate(letter.IssuedOn));
    }
}
