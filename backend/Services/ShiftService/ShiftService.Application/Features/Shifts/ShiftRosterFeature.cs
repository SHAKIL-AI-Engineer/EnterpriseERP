using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using Microsoft.EntityFrameworkCore;
using ShiftService.Application.Common.Interfaces;
using ShiftService.Domain.Entities;

namespace ShiftService.Application.Features.Shifts;

// =============================================================================
// Shift roster: who works which shift on which day.
// A day's shift is a temporary shift if one is set, otherwise the employee's current regular shift, otherwise the
// company's default shift (the same order attendance processing uses). Changing a day writes a temporary shift.
// =============================================================================

public sealed record RosterShiftDto(Guid Id, string Name, string StartTime, string EndTime, bool IsCrossDay, bool IsDefault);

/// <summary>Source: Temporary, Regular, Default, or null when no shift applies.</summary>
public sealed record RosterDayDto(DateTime Date, Guid? ShiftId, string? ShiftName, string? Source, Guid? TemporaryId, string? Reason);

public sealed record RosterEmployeeDto(Guid EmployeeId, Guid? RegularShiftId, string? RegularShiftName, IReadOnlyList<RosterDayDto> Days);

public sealed record ShiftRosterDto(DateTime FromDate, DateTime ToDate, IReadOnlyList<RosterShiftDto> Shifts, IReadOnlyList<RosterEmployeeDto> Employees);

public sealed record GetShiftRosterRequest(Guid CompanyId, DateTime FromDate, DateTime ToDate, IReadOnlyList<Guid> EmployeeIds);

/// <summary>ShiftId null: the day goes back to the regular shift (its temporary shift is removed).</summary>
public sealed record ShiftRosterChange(Guid EmployeeId, DateTime Date, Guid? ShiftId);

public sealed record SaveShiftRosterRequest(Guid CompanyId, IReadOnlyList<ShiftRosterChange> Changes, string? Reason);

public sealed record SaveShiftRosterResult(int Created, int Updated, int Removed, int Unchanged);

public sealed record GetShiftRosterQuery(GetShiftRosterRequest Request) : IRequest<ShiftRosterDto>;

public sealed record SaveShiftRosterCommand(SaveShiftRosterRequest Request, Guid? UserId) : IRequest<SaveShiftRosterResult>;

public sealed class ShiftRosterValidationException(string message) : Exception(message);

public sealed class ShiftRosterHandlers(IShiftDbContext db) :
    IRequestHandler<GetShiftRosterQuery, ShiftRosterDto>,
    IRequestHandler<SaveShiftRosterCommand, SaveShiftRosterResult>
{
    public const int MaxDays = 62;
    public const int MaxEmployees = 1000;
    public const int MaxChanges = 20000;

    public async Task<ShiftRosterDto> Handle(GetShiftRosterQuery query, CancellationToken ct)
    {
        var r = query.Request;
        var from = r.FromDate.Date;
        var to = r.ToDate.Date;
        if (to < from) throw new ShiftRosterValidationException("The end date is before the start date.");
        if ((to - from).TotalDays >= MaxDays) throw new ShiftRosterValidationException($"Choose at most {MaxDays} days.");
        var employeeIds = (r.EmployeeIds ?? []).Distinct().ToList();
        if (employeeIds.Count > MaxEmployees) throw new ShiftRosterValidationException($"Choose at most {MaxEmployees} employees.");

        var shifts = await db.Shifts.AsNoTracking()
            .Where(s => s.CompanyId == r.CompanyId && s.IsActive)
            .OrderBy(s => s.StartTime).ThenBy(s => s.ShiftName)
            .ToListAsync(ct);
        var defaultShift = shifts.FirstOrDefault(s => s.IsDefault);
        var shiftNames = await db.Shifts.AsNoTracking()
            .Where(s => s.CompanyId == r.CompanyId)
            .ToDictionaryAsync(s => s.Id, s => s.ShiftName, ct);

        var employees = new List<RosterEmployeeDto>();
        if (employeeIds.Count > 0)
        {
            var temps = await db.TemporaryShiftAssignments.AsNoTracking()
                .Where(t => t.CompanyId == r.CompanyId && employeeIds.Contains(t.EmployeeId) && t.ShiftDate >= from && t.ShiftDate < to.AddDays(1))
                .ToListAsync(ct);
            var tempByKey = temps.GroupBy(t => (t.EmployeeId, t.ShiftDate.Date)).ToDictionary(g => g.Key, g => g.First());

            var regulars = await db.EmployeeShiftAssignments.AsNoTracking()
                .Where(a => a.CompanyId == r.CompanyId && employeeIds.Contains(a.EmployeeId) && a.IsCurrent)
                .ToListAsync(ct);
            var regularByEmployee = regulars.GroupBy(a => a.EmployeeId).ToDictionary(g => g.Key, g => g.OrderByDescending(a => a.EffectiveFrom).First());

            foreach (var employeeId in employeeIds)
            {
                regularByEmployee.TryGetValue(employeeId, out var regular);
                var days = new List<RosterDayDto>();
                for (var d = from; d <= to; d = d.AddDays(1))
                {
                    if (tempByKey.TryGetValue((employeeId, d), out var temp))
                    {
                        days.Add(new RosterDayDto(d, temp.ShiftId, shiftNames.GetValueOrDefault(temp.ShiftId), "Temporary", temp.Id, temp.Reason));
                    }
                    else if (regular is not null && regular.EffectiveFrom.Date <= d && (regular.EffectiveTo == null || regular.EffectiveTo.Value.Date >= d))
                    {
                        days.Add(new RosterDayDto(d, regular.ShiftId, shiftNames.GetValueOrDefault(regular.ShiftId), "Regular", null, null));
                    }
                    else if (defaultShift is not null)
                    {
                        days.Add(new RosterDayDto(d, defaultShift.Id, defaultShift.ShiftName, "Default", null, null));
                    }
                    else
                    {
                        days.Add(new RosterDayDto(d, null, null, null, null, null));
                    }
                }

                employees.Add(new RosterEmployeeDto(
                    employeeId,
                    regular?.ShiftId,
                    regular is null ? null : shiftNames.GetValueOrDefault(regular.ShiftId),
                    days));
            }
        }

        return new ShiftRosterDto(
            from,
            to,
            shifts.Select(s => new RosterShiftDto(s.Id, s.ShiftName, Hm(s.StartTime), Hm(s.EndTime), s.IsCrossDay, s.IsDefault)).ToList(),
            employees);
    }

    public async Task<SaveShiftRosterResult> Handle(SaveShiftRosterCommand command, CancellationToken ct)
    {
        var r = command.Request;
        var changes = (r.Changes ?? [])
            .GroupBy(c => (c.EmployeeId, c.Date.Date))
            .Select(g => g.Last()) // the last change for a day wins
            .ToList();
        if (changes.Count == 0) throw new ShiftRosterValidationException("There are no changes to save.");
        if (changes.Count > MaxChanges) throw new ShiftRosterValidationException($"Save at most {MaxChanges} changes at a time.");
        var reason = string.IsNullOrWhiteSpace(r.Reason) ? null : r.Reason.Trim();
        if (reason is { Length: > 500 }) throw new ShiftRosterValidationException("The reason can be at most 500 characters.");

        var shiftIds = changes.Where(c => c.ShiftId.HasValue).Select(c => c.ShiftId!.Value).Distinct().ToList();
        var validShifts = await db.Shifts.AsNoTracking()
            .Where(s => s.CompanyId == r.CompanyId && s.IsActive && shiftIds.Contains(s.Id))
            .Select(s => s.Id)
            .ToListAsync(ct);
        if (validShifts.Count != shiftIds.Count)
            throw new ShiftRosterValidationException("A chosen shift doesn't exist or is inactive in this company. Reload and try again.");

        var employeeIds = changes.Select(c => c.EmployeeId).Distinct().ToList();
        var from = changes.Min(c => c.Date.Date);
        var to = changes.Max(c => c.Date.Date);
        var existing = await db.TemporaryShiftAssignments
            .Where(t => t.CompanyId == r.CompanyId && employeeIds.Contains(t.EmployeeId) && t.ShiftDate >= from && t.ShiftDate < to.AddDays(1))
            .ToListAsync(ct);
        var byKey = existing.GroupBy(t => (t.EmployeeId, t.ShiftDate.Date)).ToDictionary(g => g.Key, g => g.First());

        int created = 0, updated = 0, removed = 0, unchanged = 0;
        var now = BusinessTime.Now;
        foreach (var change in changes)
        {
            var key = (change.EmployeeId, change.Date.Date);
            byKey.TryGetValue(key, out var temp);

            if (change.ShiftId is null)
            {
                if (temp is null) { unchanged++; continue; }
                db.TemporaryShiftAssignments.Remove(temp);
                removed++;
                continue;
            }

            if (temp is null)
            {
                db.TemporaryShiftAssignments.Add(new TemporaryShiftAssignment
                {
                    Id = Guid.NewGuid(),
                    CompanyId = r.CompanyId,
                    EmployeeId = change.EmployeeId,
                    ShiftId = change.ShiftId.Value,
                    ShiftDate = change.Date.Date,
                    Reason = reason,
                    CreatedBy = command.UserId,
                    CreatedAt = now,
                });
                created++;
            }
            else if (temp.ShiftId != change.ShiftId.Value || (reason is not null && temp.Reason != reason))
            {
                temp.ShiftId = change.ShiftId.Value;
                if (reason is not null) temp.Reason = reason;
                temp.CreatedBy = command.UserId ?? temp.CreatedBy;
                updated++;
            }
            else
            {
                unchanged++;
            }
        }

        if (created + updated + removed > 0) await db.SaveChangesAsync(ct);
        return new SaveShiftRosterResult(created, updated, removed, unchanged);
    }

    private static string Hm(TimeSpan t) => $"{(int)t.TotalHours % 24:00}:{t.Minutes:00}";
}
