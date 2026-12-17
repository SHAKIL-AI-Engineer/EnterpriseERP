using AttendanceService.Application.Common.Interfaces;

namespace AttendanceService.Infrastructure.Services;

/// <summary>
/// Standalone Attendance service: fixed default rates, paid daily. The Platform host replaces this with the
/// company's payroll policy rates.
/// </summary>
public sealed class DefaultBillRateProvider : IBillRateProvider
{
    public Task<BillRateCard> GetAsync(Guid companyId, DateOnly date, CancellationToken cancellationToken = default) =>
        Task.FromResult(BillRateCard.Defaults);
}
