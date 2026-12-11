using AttendanceService.Domain.Enums;
using AttendanceService.Infrastructure.Persistence;
using CompanyService.Infrastructure.Persistence;
using ComplianceService.Application;
using HRService.Infrastructure.Persistence;
using LeaveService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using PayrollService.Application.HrOps;
using PayrollService.Infrastructure.Persistence;

namespace EnterpriseERP.Platform.Host.Compliance;

/// <summary>
/// Read-only adapter from the compliance module to the ERP's own records. Every query is AsNoTracking over
/// the same tables the internal reports read; the tenant query filters of each context still apply.
/// </summary>
public sealed class ComplianceDataSource(
    HrDbContext hr,
    AttendanceDbContext attendance,
    PayrollDbContext payroll,
    CompanyDbContext company,
    IServiceProvider services) : IComplianceDataSource
{
    private LeaveDbContext? Leave => services.GetService<LeaveDbContext>();

    public async Task<string?> GetCompanyNameAsync(Guid companyId, CancellationToken ct) =>
        await company.Companies.AsNoTracking().Where(c => c.Id == companyId).Select(c => c.CompanyNameEn).FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyList<string>> GetWorkLocationsAsync(Guid companyId, CancellationToken ct) =>
        await hr.EmployeeJobInfos.AsNoTracking()
            .Where(j => j.CompanyId == companyId && j.IsCurrent && j.WorkLocation != null && j.WorkLocation != "")
            .Select(j => j.WorkLocation!).Distinct().OrderBy(x => x).ToListAsync(ct);

    public async Task<IReadOnlyList<EmployeeFact>> GetEmployeesAsync(Guid companyId, IReadOnlyCollection<string> workLocations, CancellationToken ct)
    {
        var rows = await hr.Employees.AsNoTracking()
            .Where(e => e.CompanyId == companyId && !e.IsDeleted)
            .Select(e => new
            {
                e.Id, e.EmployeeID, e.PunchNumber, e.FullName, e.Gender, e.DateOfBirth, e.JoinDate, e.Status,
                Job = e.JobInfos.Where(j => j.IsCurrent).OrderByDescending(j => j.EffectiveFrom)
                    .Select(j => new { Department = j.Department!.Name, Designation = j.Designation!.Name, j.WorkLocation }).FirstOrDefault(),
                Salary = e.SalaryInfos.Where(s => s.IsCurrent).OrderByDescending(s => s.EffectiveFrom)
                    .Select(s => new { s.BasicSalary, s.GrossSalary }).FirstOrDefault(),
            })
            .ToListAsync(ct);
        var locations = workLocations.Count == 0 ? null : new HashSet<string>(workLocations, StringComparer.OrdinalIgnoreCase);
        return rows
            .Where(r => locations is null || (r.Job?.WorkLocation is { } l && locations.Contains(l.Trim())))
            .Select(r => new EmployeeFact(r.Id, r.EmployeeID, r.PunchNumber, r.FullName, r.Gender,
                r.DateOfBirth is { } dob ? DateOnly.FromDateTime(dob) : null, DateOnly.FromDateTime(r.JoinDate),
                r.Job?.Department, r.Job?.Designation, r.Job?.WorkLocation?.Trim(), r.Status, r.Salary?.BasicSalary, r.Salary?.GrossSalary))
            .ToList();
    }

    public async Task<IReadOnlyList<DayFact>> GetDaysAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (employeeIds.Count == 0) return [];
        var (start, end) = (from.ToDateTime(TimeOnly.MinValue), to.ToDateTime(TimeOnly.MinValue).AddDays(1));
        var ids = employeeIds.ToList();
        var records = await attendance.DailyAttendances.AsNoTracking()
            .Where(a => a.CompanyId == companyId && ids.Contains(a.EmployeeId) && a.AttendanceDate >= start && a.AttendanceDate < end)
            .ToListAsync(ct);
        var extra = (await attendance.ExtraOtEntries.AsNoTracking()
                .Where(x => x.CompanyId == companyId && ids.Contains(x.EmployeeId) && x.WorkDate >= start && x.WorkDate < end)
                .GroupBy(x => new { x.EmployeeId, x.WorkDate })
                .Select(g => new { g.Key.EmployeeId, g.Key.WorkDate, Minutes = g.Sum(x => x.Minutes) })
                .ToListAsync(ct))
            .ToDictionary(x => (x.EmployeeId, x.WorkDate.Date), x => x.Minutes);
        var recordIds = records.Select(r => r.Id).ToList();
        var corrections = (await attendance.AttendanceRecordHistory.AsNoTracking()
                .Where(h => h.CompanyId == companyId && h.AttendanceDate >= start && h.AttendanceDate < end && ids.Contains(h.EmployeeId))
                .GroupBy(h => h.DailyAttendanceId).Select(g => new { g.Key, Count = g.Count() })
                .ToListAsync(ct))
            .ToDictionary(x => x.Key, x => x.Count);

        return records.Select(a => new DayFact(a.Id, a.EmployeeId, DateOnly.FromDateTime(a.AttendanceDate), a.InTime, a.OutTime,
                a.BreakMinutes, a.Status.ToString(), a.DayType is DayType.WeeklyOff or DayType.Holiday,
                a.Status is AttendanceStatus.Leave or AttendanceStatus.LeaveWithoutPay,
                a.WorkingMinutes, a.OvertimeMinutes, extra.GetValueOrDefault((a.EmployeeId, a.AttendanceDate.Date)),
                a.LateMinutes, a.EarlyOutMinutes, a.IsManualIn, a.IsManualOut, a.IsManualAdjusted, a.Remarks,
                corrections.GetValueOrDefault(a.Id)))
            .ToList();
    }

    public async Task<IReadOnlyList<PayrollFact>> GetPayrollAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (employeeIds.Count == 0) return [];
        var (first, last) = (from.Year * 12 + from.Month, to.Year * 12 + to.Month);
        var ids = employeeIds.ToList();
        var rows = await (
                from p in payroll.EmployeePayrolls.AsNoTracking()
                join r in payroll.PayrollRuns.AsNoTracking() on p.PayrollRunId equals r.Id
                where p.CompanyId == companyId && ids.Contains(p.EmployeeId)
                    && p.YearNo * 12 + p.MonthNo >= first && p.YearNo * 12 + p.MonthNo <= last
                select new { p, r.StartDate, r.EndDate, r.RunStatus, r.ProcessedAt })
            .ToListAsync(ct);
        var payments = (await payroll.SalaryPayments.AsNoTracking()
                .Where(s => s.CompanyId == companyId && ids.Contains(s.EmployeeId) && s.YearNo * 12 + s.MonthNo >= first && s.YearNo * 12 + s.MonthNo <= last)
                .Select(s => new { s.EmployeeId, s.YearNo, s.MonthNo, s.Amount, s.PaidOn })
                .ToListAsync(ct))
            .GroupBy(s => (s.EmployeeId, s.YearNo, s.MonthNo))
            .ToDictionary(g => g.Key, g => g.OrderBy(x => x.PaidOn).ToList());
        var corrections = (await payroll.PayrollRecordHistory.AsNoTracking()
                .Where(h => h.CompanyId == companyId && ids.Contains(h.EmployeeId) && h.YearNo * 12 + h.MonthNo >= first && h.YearNo * 12 + h.MonthNo <= last)
                .GroupBy(h => new { h.EmployeeId, h.YearNo, h.MonthNo }).Select(g => new { g.Key, Count = g.Count() })
                .ToListAsync(ct))
            .ToDictionary(x => (x.Key.EmployeeId, x.Key.YearNo, x.Key.MonthNo), x => x.Count);

        return rows.Select(x =>
        {
            var p = x.p;
            var payable = p.NetSalary > 0 ? p.NetSalary - HrOpsRules.RevenueStamp : p.NetSalary;
            var list = payments.GetValueOrDefault((p.EmployeeId, p.YearNo, p.MonthNo)) ?? [];
            decimal cumulative = 0;
            DateOnly? reached = null;
            foreach (var pay in list)
            {
                cumulative += pay.Amount;
                if (reached is null && cumulative + 0.01m >= payable) reached = pay.PaidOn;
            }
            return new PayrollFact(p.EmployeeId, p.YearNo, p.MonthNo, x.StartDate, x.EndDate, x.RunStatus, p.BasicSalary, p.GrossSalary,
                p.PresentDays, p.AbsentDays, p.LeaveDays, p.OvertimeHours, p.OvertimeRate, p.OvertimeAmount, p.TotalEarnings, p.TotalDeduction,
                payable, cumulative, list.Count > 0 ? list[0].PaidOn : null, reached ?? (list.Count > 0 ? list[^1].PaidOn : null),
                x.ProcessedAt, corrections.GetValueOrDefault((p.EmployeeId, p.YearNo, p.MonthNo)));
        }).ToList();
    }

    public async Task<IReadOnlyList<LeaveFact>> GetLeavesAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (employeeIds.Count == 0 || Leave is not { } leave) return [];
        var ids = employeeIds.ToList();
        return await leave.LeaveApplications.AsNoTracking()
            .Where(l => l.CompanyId == companyId && ids.Contains(l.EmployeeId) && l.FromDate <= to && l.ToDate >= from)
            .Select(l => new LeaveFact(l.EmployeeId, l.LeaveType!.LeaveCode, l.LeaveType.LeaveName, l.FromDate, l.ToDate, l.TotalDays, l.Status))
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<CorrectionFact>> GetCorrectionsAsync(Guid companyId, IReadOnlyCollection<Guid> employeeIds, DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (employeeIds.Count == 0) return [];
        var ids = employeeIds.ToList();
        var (start, end) = (from.ToDateTime(TimeOnly.MinValue), to.ToDateTime(TimeOnly.MinValue).AddDays(1));
        var att = await attendance.AttendanceRecordHistory.AsNoTracking()
            .Where(h => h.CompanyId == companyId && ids.Contains(h.EmployeeId) && h.AttendanceDate >= start && h.AttendanceDate < end)
            .OrderBy(h => h.Id).Take(20000).ToListAsync(ct);
        var (first, last) = (from.Year * 12 + from.Month, to.Year * 12 + to.Month);
        var pay = await payroll.PayrollRecordHistory.AsNoTracking()
            .Where(h => h.CompanyId == companyId && ids.Contains(h.EmployeeId) && h.YearNo * 12 + h.MonthNo >= first && h.YearNo * 12 + h.MonthNo <= last)
            .OrderBy(h => h.Id).Take(20000).ToListAsync(ct);
        return att.Select(h => new CorrectionFact(h.EmployeeId, DateOnly.FromDateTime(h.AttendanceDate), "Attendance", h.ChangeType, h.Source,
                h.ChangedFields, h.ChangedBy?.ToString(), h.ChangedAt, h.BeforeJson, h.AfterJson, h.Reason))
            .Concat(pay.Select(h => new CorrectionFact(h.EmployeeId, new DateOnly(h.YearNo, h.MonthNo, 1).AddMonths(1).AddDays(-1), "Payroll",
                h.ChangeType, h.Source, h.ChangedFields, h.ChangedBy?.ToString(), h.ChangedAt, h.BeforeJson, h.AfterJson, null)))
            .ToList();
    }

    public async Task<CompanyCalendar> GetCalendarAsync(Guid companyId, DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (Leave is not { } leave) return CompanyCalendar.Unknown;
        var offs = (await leave.WeeklyOffRules.AsNoTracking().Where(w => w.CompanyId == companyId && w.IsActive)
                .Select(w => w.DayOfWeekName).ToListAsync(ct))
            .Select(n => Enum.TryParse<DayOfWeek>(n, true, out var d) ? (DayOfWeek?)d : null)
            .Where(d => d is not null).Select(d => d!.Value).ToHashSet();
        var holidays = (await leave.Holidays.AsNoTracking()
                .Where(h => h.CompanyId == companyId && h.IsActive && h.HolidayDate >= from && h.HolidayDate <= to)
                .Select(h => h.HolidayDate).ToListAsync(ct))
            .ToHashSet();
        return new CompanyCalendar(offs, holidays, offs.Count > 0);
    }
}
