using AttendanceService.Application.Common.Interfaces;
using PayrollService.Application;

namespace EnterpriseERP.Platform.Host.Integration;

/// <summary>Attendance asks payroll, in-process, whether a month's salary is final (the rule payroll uses to refuse reprocessing).</summary>
public sealed class PayrollMonthLockQuery(IPayrollDbContext db) : IPayrollLockQuery
{
    public Task<bool> IsMonthLockedAsync(Guid companyId, int year, int month, CancellationToken cancellationToken = default) =>
        Task.FromResult(PayrollMonthLock.IsLocked(db, companyId, year, month));
}
