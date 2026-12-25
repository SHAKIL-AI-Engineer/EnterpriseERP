using MediatR;
using Microsoft.EntityFrameworkCore;
using ShiftService.Application.Common.Interfaces;

namespace ShiftService.Application.Features.Shifts.Commands;

/// <summary>Saves the order of a company's shift list. Shifts not named keep their order after the named ones.</summary>
public record ReorderShiftsCommand(Guid CompanyId, IReadOnlyList<Guid> ShiftIds) : IRequest<bool>;

public class ReorderShiftsCommandHandler(IShiftDbContext db) : IRequestHandler<ReorderShiftsCommand, bool>
{
    public async Task<bool> Handle(ReorderShiftsCommand request, CancellationToken cancellationToken)
    {
        var shifts = await db.Shifts
            .Where(s => s.CompanyId == request.CompanyId)
            .OrderBy(s => s.SortOrder).ThenBy(s => s.ShiftName)
            .ToListAsync(cancellationToken);

        var places = new Dictionary<Guid, int>();
        foreach (var id in request.ShiftIds)
        {
            places.TryAdd(id, places.Count);
        }

        var known = shifts.Select(s => s.Id).ToHashSet();
        if (places.Count == 0 || !places.Keys.All(known.Contains))
        {
            throw new ArgumentException("The shift list has changed. Refresh and try again.");
        }

        var place = 0;
        foreach (var shift in shifts.OrderBy(s => places.GetValueOrDefault(s.Id, int.MaxValue)))
        {
            shift.SortOrder = ++place;
        }

        await db.SaveChangesAsync(cancellationToken);
        return true;
    }
}
