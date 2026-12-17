using Erp.BuildingBlocks.SharedKernel;

namespace AttendanceService.Application.Common.Interfaces;

/// <summary>
/// Whether a month's salary is final (any payslip Approved, Locked, Paid or Disbursed). Once it is, that month's
/// attendance and bill sheets must not change, or they would no longer match the salary paid.
/// </summary>
public interface IPayrollLockQuery
{
    Task<bool> IsMonthLockedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default);
}

/// <summary>Used when payroll is not hosted alongside attendance: nothing is locked.</summary>
public sealed class NoPayrollLocks : IPayrollLockQuery
{
    public Task<bool> IsMonthLockedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
        Task.FromResult(false);
}

public static class PayrollLockExtensions
{
    public const string Code = "PAYROLL_LOCKED";

    public static Task<bool> IsLockedAsync(this IPayrollLockQuery locks, Guid companyId, DateTime date, CancellationToken ct = default) =>
        locks.IsMonthLockedAsync(companyId, date.Year, date.Month, ct);

    /// <summary>Throws when the month of <paramref name="date"/> has final salary.</summary>
    public static async Task EnsureUnlockedAsync(this IPayrollLockQuery locks, Guid companyId, DateTime date, CancellationToken ct = default)
    {
        if (await locks.IsMonthLockedAsync(companyId, date.Year, date.Month, ct))
            throw new BusinessRuleException(Code, $"Salary for {date:MMMM yyyy} is already approved or paid, so its attendance and bills can't be changed.");
    }

    /// <summary>Locked months among the months touched by a date range, as (year, month) pairs.</summary>
    public static async Task<HashSet<(int Year, int Month)>> LockedMonthsAsync(
        this IPayrollLockQuery locks, Guid companyId, DateTime from, DateTime to, CancellationToken ct = default)
    {
        var result = new HashSet<(int, int)>();
        if (to < from) (from, to) = (to, from);
        for (var m = new DateTime(from.Year, from.Month, 1); m <= to; m = m.AddMonths(1))
            if (await locks.IsMonthLockedAsync(companyId, m.Year, m.Month, ct))
                result.Add((m.Year, m.Month));
        return result;
    }
}
