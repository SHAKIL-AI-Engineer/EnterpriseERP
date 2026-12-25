using HRService.Application.Employees;
using Microsoft.EntityFrameworkCore;
using ShiftService.Application.Common.Interfaces;

namespace EnterpriseERP.Platform.Host.Integration;

/// <summary>
/// Regular shifts for the employee list, in-process. Follows the shift roster: an employee without a regular shift
/// is on the company's default shift when there is one.
/// </summary>
public sealed class EmployeeShiftLookup(IShiftDbContext db) : IEmployeeShiftLookup
{
    public async Task<EmployeeShiftMatch> MatchAsync(Guid? companyId, Guid? shiftId, CancellationToken cancellationToken = default)
    {
        var current = db.EmployeeShiftAssignments.AsNoTracking()
            .Where(a => a.IsCurrent && (companyId == null || a.CompanyId == companyId));

        if (shiftId is null)
            return new(await current.Select(a => a.EmployeeId).Distinct().ToListAsync(cancellationToken), Exclude: true);

        var isDefault = await db.Shifts.AsNoTracking()
            .AnyAsync(s => s.Id == shiftId && s.IsDefault && s.IsActive, cancellationToken);

        return isDefault
            ? new(await current.Where(a => a.ShiftId != shiftId).Select(a => a.EmployeeId).Distinct().ToListAsync(cancellationToken), Exclude: true)
            : new(await current.Where(a => a.ShiftId == shiftId).Select(a => a.EmployeeId).Distinct().ToListAsync(cancellationToken), Exclude: false);
    }
}
