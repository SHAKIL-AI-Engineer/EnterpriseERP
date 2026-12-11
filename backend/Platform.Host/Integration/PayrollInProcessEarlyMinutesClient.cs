using AttendanceService.Application.Features.Workforce;
using MediatR;
using PayrollService.Application.HrOps;

namespace EnterpriseERP.Platform.Host.Integration;

/// <summary>Reads early-out minutes from AttendanceService in-process (no authenticated self-call).</summary>
public sealed class PayrollInProcessEarlyMinutesClient(IMediator mediator) : IAttendanceEarlyMinutesClient
{
    public async Task<IReadOnlyList<EarlyMinutesSnapshot>> GetEarlyMinutesAsync(
        Guid companyId, int year, int month, CancellationToken cancellationToken = default)
    {
        var rows = await mediator.Send(new GetEarlyMinutesQuery(companyId, year, month), cancellationToken);
        return rows.Select(r => new EarlyMinutesSnapshot(r.EmployeeId, r.EarlyMinutes, r.ApprovedMinutes, r.DeductibleMinutes)).ToList();
    }
}
