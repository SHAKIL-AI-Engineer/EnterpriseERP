using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using Microsoft.EntityFrameworkCore;
using ShiftService.Application.Common;
using ShiftService.Application.Common.Interfaces;
using ShiftService.Domain.Entities;

namespace ShiftService.Application.Features.Shifts;

// =============================================================================
// Shift roster: who works which shift on which day.
// A day's shift is a temporary shift if one is set, otherwise the employee's regular shift on that day, otherwise the
// company's default shift (the same order attendance processing uses). Changing a day writes a temporary shift;
// a permanent change writes a new regular shift with a start date and no end date.
// =============================================================================

public sealed record RosterShiftDto(Guid Id, string Name, string StartTime, string EndTime, bool IsCrossDay, bool IsDefault);

/// <summary>
/// Source: Temporary, Regular, Default, or null when no shift applies.
/// Base*: on a temporary day, the shift the day goes back to without it.
/// </summary>
public sealed record RosterDayDto(DateTime Date, Guid? ShiftId, string? ShiftName, string? Source, Guid? TemporaryId, string? Reason,
    Guid? BaseShiftId = null, string? BaseShiftName = null, string? BaseSource = null);

/// <summary>The regular shift is the latest one assigned; RegularFrom can be in the future.</summary>
public sealed record RosterEmployeeDto(Guid EmployeeId, Guid? RegularShiftId, string? RegularShiftName, IReadOnlyList<RosterDayDto> Days, DateTime? RegularFrom = null);

public sealed record ShiftRosterDto(DateTime FromDate, DateTime ToDate, IReadOnlyList<RosterShiftDto> Shifts, IReadOnlyList<RosterEmployeeDto> Employees);

public sealed record GetShiftRosterRequest(Guid CompanyId, DateTime FromDate, DateTime ToDate, IReadOnlyList<Guid> EmployeeIds);

/// <summary>ShiftId null: the day goes back to the regular shift (its temporary shift is removed).</summary>
public sealed record ShiftRosterChange(Guid EmployeeId, DateTime Date, Guid? ShiftId);

public sealed record SaveShiftRosterRequest(Guid CompanyId, IReadOnlyList<ShiftRosterChange> Changes, string? Reason);

public sealed record SaveShiftRosterResult(int Created, int Updated, int Removed, int Unchanged);

/// <summary>One regular shift for many employees from a date, with no end date.</summary>
public sealed record AssignPermanentShiftRequest(
    Guid CompanyId, IReadOnlyList<Guid> EmployeeIds, Guid ShiftId, DateTime EffectiveFrom, bool RemoveTemporaryShifts = false);

/// <summary>TemporaryDays: temporary shift days on or after the start date, removed or (when not asked to remove them) still in force.</summary>
public sealed record AssignPermanentShiftResult(int Assigned, int Unchanged, int TemporaryDays);

public sealed record AssignPermanentShiftCommand(AssignPermanentShiftRequest Request, Guid? UserId) : IRequest<AssignPermanentShiftResult>;

public sealed record GetShiftRosterQuery(GetShiftRosterRequest Request) : IRequest<ShiftRosterDto>;

public sealed record SaveShiftRosterCommand(SaveShiftRosterRequest Request, Guid? UserId) : IRequest<SaveShiftRosterResult>;

public sealed class ShiftRosterValidationException(string message) : Exception(message);

public sealed class ShiftRosterHandlers(IShiftDbContext db) :
    IRequestHandler<GetShiftRosterQuery, ShiftRosterDto>,
    IRequestHandler<SaveShiftRosterCommand, SaveShiftRosterResult>,
    IRequestHandler<AssignPermanentShiftCommand, AssignPermanentShiftResult>
{
    public const int MaxDays = 62;
    public const int MaxEmployees = 1000;
    public const int MaxChanges = 20000;
    public const int MaxPermanentEmployees = 20000;
    private const int SqlChunk = 1000;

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

            var assignments = db.EmployeeShiftAssignments.AsNoTracking()
                .Where(a => a.CompanyId == r.CompanyId && employeeIds.Contains(a.EmployeeId));
            var currentByEmployee = (await assignments.Where(a => a.IsCurrent).ToListAsync(ct))
                .GroupBy(a => a.EmployeeId).ToDictionary(g => g.Key, g => g.OrderByDescending(a => a.EffectiveFrom).First());
            var coveringByEmployee = (await assignments.Covering(from, to).ToListAsync(ct)).ToLookup(a => a.EmployeeId);

            foreach (var employeeId in employeeIds)
            {
                currentByEmployee.TryGetValue(employeeId, out var current);
                var covering = coveringByEmployee[employeeId].ToList();
                var days = new List<RosterDayDto>();
                for (var d = from; d <= to; d = d.AddDays(1))
                {
                    var regular = covering.PickFor(d);
                    var baseId = regular?.ShiftId ?? defaultShift?.Id;
                    var baseName = baseId is { } id ? shiftNames.GetValueOrDefault(id) : null;
                    var baseSource = regular is not null ? "Regular" : defaultShift is not null ? "Default" : null;

                    days.Add(tempByKey.TryGetValue((employeeId, d), out var temp)
                        ? new RosterDayDto(d, temp.ShiftId, shiftNames.GetValueOrDefault(temp.ShiftId), "Temporary", temp.Id, temp.Reason, baseId, baseName, baseSource)
                        : new RosterDayDto(d, baseId, baseName, baseSource, null, null));
                }

                employees.Add(new RosterEmployeeDto(
                    employeeId,
                    current?.ShiftId,
                    current is null ? null : shiftNames.GetValueOrDefault(current.ShiftId),
                    days,
                    current?.EffectiveFrom.Date));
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

    public async Task<AssignPermanentShiftResult> Handle(AssignPermanentShiftCommand command, CancellationToken ct)
    {
        var r = command.Request;
        var employeeIds = (r.EmployeeIds ?? []).Where(id => id != Guid.Empty).Distinct().ToList();
        if (employeeIds.Count == 0) throw new ShiftRosterValidationException("Choose at least one employee.");
        if (employeeIds.Count > MaxPermanentEmployees) throw new ShiftRosterValidationException($"Choose at most {MaxPermanentEmployees} employees at a time.");
        if (r.EffectiveFrom == default) throw new ShiftRosterValidationException("Choose the start date.");
        if (!await db.Shifts.AnyAsync(s => s.Id == r.ShiftId && s.CompanyId == r.CompanyId && s.IsActive, ct))
            throw new ShiftRosterValidationException("The chosen shift doesn't exist or is inactive in this company. Reload and try again.");

        var start = r.EffectiveFrom.Date;
        var now = BusinessTime.Now;
        int assigned = 0, unchanged = 0, temporaryDays = 0;

        foreach (var chunk in employeeIds.Chunk(SqlChunk))
        {
            var currentByEmployee = (await db.EmployeeShiftAssignments
                    .Where(a => a.CompanyId == r.CompanyId && chunk.Contains(a.EmployeeId) && a.IsCurrent)
                    .ToListAsync(ct))
                .ToLookup(a => a.EmployeeId);

            foreach (var employeeId in chunk)
            {
                var current = currentByEmployee[employeeId].ToList();
                if (current.Any(a => a.ShiftId == r.ShiftId && a.EffectiveTo is null && a.EffectiveFrom.Date <= start))
                {
                    unchanged++;
                    continue;
                }

                // The replaced shift ends the day before, and stays as history for the days it covered.
                foreach (var old in current)
                {
                    old.IsCurrent = false;
                    if (old.EffectiveTo is null || old.EffectiveTo.Value.Date >= start) old.EffectiveTo = start.AddDays(-1);
                }

                db.EmployeeShiftAssignments.Add(new EmployeeShiftAssignment
                {
                    Id = Guid.NewGuid(),
                    CompanyId = r.CompanyId,
                    EmployeeId = employeeId,
                    ShiftId = r.ShiftId,
                    EffectiveFrom = start,
                    EffectiveTo = null,
                    IsCurrent = true,
                    AssignedBy = command.UserId,
                    AssignedAt = now,
                });
                assigned++;
            }

            var temporary = db.TemporaryShiftAssignments
                .Where(t => t.CompanyId == r.CompanyId && chunk.Contains(t.EmployeeId) && t.ShiftDate >= start);
            if (r.RemoveTemporaryShifts)
            {
                var rows = await temporary.ToListAsync(ct);
                db.TemporaryShiftAssignments.RemoveRange(rows);
                temporaryDays += rows.Count;
            }
            else
            {
                temporaryDays += await temporary.CountAsync(ct);
            }
        }

        // One save: every employee changes, or none.
        await db.SaveChangesAsync(ct);
        return new AssignPermanentShiftResult(assigned, unchanged, temporaryDays);
    }

    private static string Hm(TimeSpan t) => $"{(int)t.TotalHours % 24:00}:{t.Minutes:00}";
}
