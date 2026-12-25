using System.Globalization;
using System.Text;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Application.Features.Attendance;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Infrastructure.Services;

/// <summary>
/// Daily bill sheets. Night and holiday bill amounts come from the company's payroll policy, by designation
/// (IBillRateProvider); tiffin and ifter keep their fixed amounts.
/// </summary>
public sealed class AttendanceBillService(
    IAttendanceDbContext db,
    IAttendanceEmployeeQuery employeeQuery,
    IBillRateProvider? rateProvider = null,
    IPayrollLockQuery? payrollLocks = null) : IAttendanceBillService
{
    private static readonly string[] MonthlyBillTypes = ["Night", "Holiday"];

    private const decimal DefaultTiffinAmount = 30m;
    private const decimal DefaultIfterAmount = 50m;

    public async Task<BillResponseDto> GetAsync(string billType, BillQuery query, CancellationToken cancellationToken = default)
    {
        var records = await QueryRecords(billType, query, cancellationToken);
        var card = await RatesAsync(query.CompanyId, query.FromDate, cancellationToken);
        return ToResponse(records) with { PayMode = card.PayModeFor(NormalizeType(billType)) };
    }

    public async Task<BillSettingsDto> GetSettingsAsync(Guid companyId, CancellationToken cancellationToken = default)
    {
        var row = await db.AttendanceBillSettings.AsNoTracking().FirstOrDefaultAsync(s => s.CompanyId == companyId, cancellationToken);
        return row is null
            ? new BillSettingsDto(companyId, FormatTime(AttendanceBillSetting.DefaultNightBillCutoff))
            : ToDto(row);
    }

    public async Task<BillSettingsDto> UpdateSettingsAsync(UpdateBillSettingsRequest request, string? updatedBy, CancellationToken cancellationToken = default)
    {
        // A morning time would count from the start of the attendance day and give everyone a night bill.
        if (!TimeOnly.TryParseExact(request.NightBillCutoff, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var cutoff)
            || cutoff.Hour < 12)
            throw new Erp.BuildingBlocks.SharedKernel.BusinessRuleException("INVALID_NIGHT_BILL_CUTOFF",
                "Enter the night bill cut-off as a time from 12:00 to 23:59.");

        var row = await db.AttendanceBillSettings.FirstOrDefaultAsync(s => s.CompanyId == request.CompanyId, cancellationToken);
        if (row is null)
        {
            row = new AttendanceBillSetting { CompanyId = request.CompanyId };
            db.AttendanceBillSettings.Add(row);
        }
        row.NightBillCutoff = cutoff;
        row.UpdatedBy = updatedBy;
        row.UpdatedAt = Erp.BuildingBlocks.SharedKernel.BusinessTime.Now;
        await db.SaveChangesAsync(cancellationToken);
        return ToDto(row);
    }

    private static BillSettingsDto ToDto(AttendanceBillSetting s) =>
        new(s.CompanyId, FormatTime(s.NightBillCutoff), s.UpdatedBy, s.UpdatedAt);

    private static string FormatTime(TimeOnly time) => time.ToString("HH:mm", CultureInfo.InvariantCulture);

    public async Task<int> ProcessAsync(string billType, ProcessBillsRequest request, CancellationToken cancellationToken = default)
    {
        var type = NormalizeType(billType);
        var from = request.FromDate.Date;
        var to = request.ToDate.Date;
        if (to < from) (from, to) = (to, from);

        var filter = new AttendanceEmployeeFilter(
            request.CompanyId,
            request.DepartmentId,
            SearchTerm: request.SearchTerm);

        // Salary already approved or paid for a month in the range: its bills must stay as paid.
        await EnsureUnlockedAsync(request.CompanyId, type, from, to, cancellationToken);

        var profiles = await employeeQuery.GetProfilesAsync(filter, cancellationToken);
        // Only the employees this run covers (department, search and employee type): other employees' bills are kept.
        var employeeIds = profiles.Values
            .Where(p => ShouldInclude(p, request.EmployeeType))
            .Select(p => p.Id)
            .ToHashSet();

        var attendances = await db.DailyAttendances
            .AsNoTracking()
            .Where(a =>
                a.CompanyId == request.CompanyId &&
                a.AttendanceDate >= from &&
                a.AttendanceDate <= to &&
                employeeIds.Contains(a.EmployeeId))
            .ToListAsync(cancellationToken);

        var existing = await db.AttendanceBillRecords
            .Where(b => b.CompanyId == request.CompanyId && b.BillType == type && b.BillDate >= from && b.BillDate <= to)
            .ToListAsync(cancellationToken);

        db.AttendanceBillRecords.RemoveRange(existing.Where(b => employeeIds.Contains(b.EmployeeId)));

        // The rate card in force for each month of the range (a policy change mid-range applies from its month).
        var cards = new Dictionary<(int, int), BillRateCard>();
        async Task<BillRateCard> CardFor(DateTime day)
        {
            var key = (day.Year, day.Month);
            if (!cards.TryGetValue(key, out var card))
            {
                card = await RatesAsync(request.CompanyId, new DateTime(day.Year, day.Month, 1), cancellationToken);
                cards[key] = card;
            }
            return card;
        }

        var nightCutoff = (await db.AttendanceBillSettings.AsNoTracking()
            .Where(s => s.CompanyId == request.CompanyId)
            .Select(s => (TimeOnly?)s.NightBillCutoff)
            .FirstOrDefaultAsync(cancellationToken) ?? AttendanceBillSetting.DefaultNightBillCutoff).ToTimeSpan();

        var created = 0;
        foreach (var row in attendances)
        {
            if (!employeeIds.Contains(row.EmployeeId) || !profiles.TryGetValue(row.EmployeeId, out var profile)) continue;

            var (include, amount, tiffinCount) = EvaluateRow(type, row, nightCutoff);
            if (!include) continue;
            if (type is "Night" or "Holiday")
            {
                var card = await CardFor(row.AttendanceDate);
                amount = type == "Night" ? card.NightRateFor(profile.DesignationName) : card.HolidayRateFor(profile.DesignationName);
            }
            if (amount <= 0) continue;

            db.AttendanceBillRecords.Add(new AttendanceBillRecord
            {
                CompanyId = request.CompanyId,
                EmployeeId = row.EmployeeId,
                PunchNumber = row.PunchNumber,
                EmployeeID = row.EmployeeID,
                EmployeeName = profile.FullName,
                Department = profile.DepartmentName ?? "",
                Designation = profile.DesignationName ?? "",
                BillType = type,
                BillDate = row.AttendanceDate.Date,
                Amount = amount,
                TiffinCount = tiffinCount,
                Status = "Processed",
                ShiftName = row.ShiftName,
                InTime = row.InTime?.ToString("HH:mm"),
                OutTime = row.OutTime?.ToString("HH:mm"),
                CreatedAt = Erp.BuildingBlocks.SharedKernel.BusinessTime.Now,
            });
            created++;
        }

        db.AttendanceBillSheetRuns.Add(new AttendanceBillSheetRun
        {
            CompanyId = request.CompanyId,
            BillType = type,
            FromDate = from,
            ToDate = to,
            Created = created,
            ProcessedAt = Erp.BuildingBlocks.SharedKernel.BusinessTime.Now,
        });
        await db.SaveChangesAsync(cancellationToken);
        return created;
    }

    public async Task<BillMonthlyTotalsDto> GetMonthlyTotalsAsync(
        Guid companyId, int year, int month, IReadOnlyList<string> billTypes, CancellationToken cancellationToken = default)
    {
        var types = billTypes.Select(NormalizeType).Where(t => MonthlyBillTypes.Contains(t)).Distinct().ToList();
        if (types.Count == 0)
        {
            return new BillMonthlyTotalsDto([], []);
        }

        var from = new DateTime(year, month, 1);
        var to = from.AddMonths(1);
        var totals = await db.AttendanceBillRecords.AsNoTracking()
            .Where(b => b.CompanyId == companyId && types.Contains(b.BillType) && b.BillDate >= from && b.BillDate < to)
            .GroupBy(b => new { b.EmployeeId, b.BillType })
            .Select(g => new BillMonthlyTotalDto(g.Key.EmployeeId, g.Key.BillType, g.Count(), g.Sum(x => x.Amount)))
            .ToListAsync(cancellationToken);

        // A sheet counts as processed when it was run for any day of the month, even if it produced no bills.
        var monthEnd = to.AddDays(-1);
        var processed = await db.AttendanceBillSheetRuns.AsNoTracking()
            .Where(r => r.CompanyId == companyId && types.Contains(r.BillType) && r.FromDate <= monthEnd && r.ToDate >= from)
            .Select(r => r.BillType)
            .Distinct()
            .ToListAsync(cancellationToken);
        var processedTypes = processed.Union(totals.Select(t => t.BillType)).Distinct().ToList();

        return new BillMonthlyTotalsDto(totals, processedTypes);
    }

    /// <summary>
    /// Bills paid in salary can't change once that month's salary is approved or paid. Bills paid daily (tiffin,
    /// ifter, and night/holiday in Daily mode) are not part of salary and stay editable.
    /// </summary>
    private async Task EnsureUnlockedAsync(Guid companyId, string type, DateTime from, DateTime to, CancellationToken cancellationToken)
    {
        if (payrollLocks is null || !MonthlyBillTypes.Contains(type)) return;
        var locked = await payrollLocks.LockedMonthsAsync(companyId, from, to, cancellationToken);
        var paidInSalary = new HashSet<(int Year, int Month)>();
        foreach (var month in locked)
        {
            var card = await RatesAsync(companyId, new DateTime(month.Year, month.Month, 1), cancellationToken);
            if (string.Equals(card.PayModeFor(type), "Salary", StringComparison.OrdinalIgnoreCase)) paidInSalary.Add(month);
        }
        locked = paidInSalary;
        if (locked.Count > 0)
        {
            var months = string.Join(", ", locked.OrderBy(m => m).Select(m => new DateTime(m.Year, m.Month, 1).ToString("MMMM yyyy")));
            throw new Erp.BuildingBlocks.SharedKernel.BusinessRuleException(PayrollLockExtensions.Code,
                $"Salary for {months} is already approved or paid, so its bills can't be changed.");
        }
    }

    private Task<BillRateCard> RatesAsync(Guid companyId, DateTime date, CancellationToken cancellationToken) =>
        rateProvider is null
            ? Task.FromResult(BillRateCard.Defaults)
            : rateProvider.GetAsync(companyId, DateOnly.FromDateTime(date), cancellationToken);

    public async Task<bool> DeleteAsync(string billType, int id, CancellationToken cancellationToken = default)
    {
        var type = NormalizeType(billType);
        var row = await db.AttendanceBillRecords.FirstOrDefaultAsync(b => b.Id == id && b.BillType == type, cancellationToken);
        if (row is null) return false;
        await EnsureUnlockedAsync(row.CompanyId, type, row.BillDate, row.BillDate, cancellationToken);
        db.AttendanceBillRecords.Remove(row);
        await db.SaveChangesAsync(cancellationToken);
        return true;
    }

    public async Task<int> DeleteMultipleAsync(string billType, IReadOnlyList<int> ids, CancellationToken cancellationToken = default)
    {
        if (ids.Count == 0) return 0;
        var type = NormalizeType(billType);
        var rows = await db.AttendanceBillRecords
            .Where(b => b.BillType == type && ids.Contains(b.Id))
            .ToListAsync(cancellationToken);
        foreach (var month in rows.Select(b => (b.CompanyId, new DateTime(b.BillDate.Year, b.BillDate.Month, 1))).Distinct())
            await EnsureUnlockedAsync(month.CompanyId, type, month.Item2, month.Item2, cancellationToken);
        db.AttendanceBillRecords.RemoveRange(rows);
        await db.SaveChangesAsync(cancellationToken);
        return rows.Count;
    }

    public async Task<byte[]> ExportCsvAsync(string billType, BillQuery query, CancellationToken cancellationToken = default)
    {
        var records = await QueryRecords(billType, query, cancellationToken);
        var sb = new StringBuilder();
        sb.AppendLine("EmployeeCard,EmployeeId,EmployeeName,Department,Designation,Date,Amount,Status,Shift");
        foreach (var r in records)
        {
            sb.AppendLine(string.Join(",",
                r.PunchNumber,
                r.EmployeeID,
                Csv(r.EmployeeName),
                Csv(r.Department),
                Csv(r.Designation),
                r.BillDate.ToString("yyyy-MM-dd"),
                r.Amount.ToString(CultureInfo.InvariantCulture),
                r.Status,
                Csv(r.ShiftName ?? "")));
        }
        return Encoding.UTF8.GetBytes(sb.ToString());
    }

    private async Task<List<AttendanceBillRecord>> QueryRecords(string billType, BillQuery query, CancellationToken cancellationToken)
    {
        var type = NormalizeType(billType);
        var from = query.FromDate.Date;
        var to = query.ToDate.Date;

        var q = db.AttendanceBillRecords.AsNoTracking()
            .Where(b => b.CompanyId == query.CompanyId && b.BillType == type && b.BillDate >= from && b.BillDate <= to);

        if (!string.IsNullOrWhiteSpace(query.SearchTerm))
        {
            var term = query.SearchTerm.Trim();
            q = q.Where(b =>
                b.EmployeeID.Contains(term) ||
                b.EmployeeName.Contains(term) ||
                b.PunchNumber.ToString().Contains(term));
        }

        var list = await q.OrderBy(b => b.BillDate).ThenBy(b => b.EmployeeName).ToListAsync(cancellationToken);

        if (query.DepartmentId.HasValue)
        {
            var filter = new AttendanceEmployeeFilter(query.CompanyId, query.DepartmentId);
            var ids = await employeeQuery.GetEmployeeIdsMatchingFilterAsync(filter, cancellationToken);
            list = list.Where(b => ids.Contains(b.EmployeeId)).ToList();
        }

        if (!string.IsNullOrWhiteSpace(query.EmployeeType) && !string.Equals(query.EmployeeType, "all", StringComparison.OrdinalIgnoreCase))
        {
            var profiles = await employeeQuery.GetProfilesAsync(
                new AttendanceEmployeeFilter(query.CompanyId, query.DepartmentId),
                cancellationToken);
            list = list.Where(b =>
            {
                if (!profiles.TryGetValue(b.EmployeeId, out var p)) return false;
                return ShouldInclude(p, query.EmployeeType);
            }).ToList();
        }

        return list;
    }

    private static BillResponseDto ToResponse(List<AttendanceBillRecord> records)
    {
        var dtos = records.Select(r => new BillDto(
            r.Id,
            r.PunchNumber,
            r.EmployeeID,
            r.EmployeeName,
            r.Department,
            r.Designation,
            r.BillDate.ToString("yyyy-MM-dd"),
            r.Amount,
            r.Status,
            r.CreatedAt.ToString("o"),
            r.ShiftName ?? "",
            r.CompanyName ?? "",
            r.InTime,
            r.OutTime,
            r.BillType == "Tiffin" ? r.TiffinCount : null)).ToList();

        var summary = new BillSummaryDto(
            dtos.Sum(d => d.Amount),
            dtos.Select(d => d.EmployeeId).Distinct(StringComparer.OrdinalIgnoreCase).Count(),
            dtos.Count);

        return new BillResponseDto(summary, dtos);
    }

    private static (bool Include, decimal Amount, int TiffinCount) EvaluateRow(string billType, DailyAttendance row, TimeSpan nightCutoff)
    {
        return billType switch
        {
            // Worked into the night: out at or after the cut-off on the attendance day, or any out on a later day.
            "Night" when AttendanceReportHelper.IsPresent(row.Status) && row.OutTime.HasValue
                         && row.OutTime.Value >= row.AttendanceDate.Date + nightCutoff =>
                (true, BillRateCard.Defaults.NightRate, 0),
            "Tiffin" when AttendanceReportHelper.IsPresent(row.Status) =>
                (true, DefaultTiffinAmount, 1),
            "Ifter" when row.DayType == DayType.Holiday && AttendanceReportHelper.IsPresent(row.Status) =>
                (true, DefaultIfterAmount, 0),
            "Ifter" when AttendanceReportHelper.IsPresent(row.Status) && row.WorkingMinutes >= 240 =>
                (true, DefaultIfterAmount, 0),
            "Holiday" when row.DayType == DayType.Holiday && AttendanceReportHelper.IsPresent(row.Status) =>
                (true, BillRateCard.Defaults.HolidayRate, 0),
            _ => (false, 0, 0),
        };
    }

    private static bool ShouldInclude(AttendanceEmployeeProfile profile, string? employeeType)
    {
        if (string.IsNullOrWhiteSpace(employeeType) || string.Equals(employeeType, "all", StringComparison.OrdinalIgnoreCase))
            return true;
        var desig = profile.DesignationName ?? "";
        if (string.Equals(employeeType, "staff", StringComparison.OrdinalIgnoreCase))
            return desig.Contains("officer", StringComparison.OrdinalIgnoreCase) ||
                   desig.Contains("manager", StringComparison.OrdinalIgnoreCase) ||
                   desig.Contains("executive", StringComparison.OrdinalIgnoreCase);
        if (string.Equals(employeeType, "worker", StringComparison.OrdinalIgnoreCase))
            return !desig.Contains("officer", StringComparison.OrdinalIgnoreCase) &&
                   !desig.Contains("manager", StringComparison.OrdinalIgnoreCase);
        return true;
    }

    private static string NormalizeType(string billType) =>
        billType.ToLowerInvariant() switch
        {
            "night" or "nightbill" => "Night",
            "tiffin" or "tiffinbill" => "Tiffin",
            "ifter" or "iftar" or "ifterbill" => "Ifter",
            "holiday" or "holidaybill" => "Holiday",
            _ => throw new ArgumentException($"Unknown bill type: {billType}"),
        };

    private static string Csv(string value) =>
        value.Contains(',') || value.Contains('"') ? $"\"{value.Replace("\"", "\"\"")}\"" : value;
}
