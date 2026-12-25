using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Infrastructure.Persistence.HrRead;

using Microsoft.EntityFrameworkCore;



namespace AttendanceService.Infrastructure.Services;



public sealed class HrEmployeeDirectory(HrReadDbContext db) : IEmployeeDirectory

{

    public async Task<IReadOnlyList<Guid>> GetActiveEmployeeIdsAsync(Guid companyId, CancellationToken cancellationToken = default) =>
        await db.Employees.AsNoTracking()
            .Where(e => e.CompanyId == companyId && !e.IsDeleted && e.Status == "Active")
            .Select(e => e.Id)
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyDictionary<int, Guid>> GetEmployeeIdsByPunchNumberAsync(

        Guid companyId,

        CancellationToken cancellationToken = default)

    {

        var rows = await db.Employees

            .AsNoTracking()

            .Where(e => e.CompanyId == companyId && !e.IsDeleted)

            .Select(e => new { e.PunchNumber, e.Id })

            .ToListAsync(cancellationToken);



        var map = new Dictionary<int, Guid>();

        foreach (var row in rows)

        {

            if (row.PunchNumber > 0)

            {

                map.TryAdd(row.PunchNumber, row.Id);

            }

        }



        return map;

    }



    public async Task<IReadOnlyDictionary<Guid, EmployeeDirectoryEntry>> GetEmployeesByIdAsync(

        Guid companyId,

        CancellationToken cancellationToken = default)

    {

        var rows = await db.Employees

            .AsNoTracking()

            .Where(e => e.CompanyId == companyId && !e.IsDeleted)

            .Select(e => new EmployeeDirectoryEntry(e.Id, e.PunchNumber, e.EmployeeID, e.IsOtEnabled))

            .ToListAsync(cancellationToken);



        return rows.ToDictionary(e => e.Id);

    }



    public async Task<EmployeeDirectoryEntry?> ResolveByPunchNumberAsync(

        Guid companyId,

        int punchNumber,

        CancellationToken cancellationToken = default)

    {

        if (punchNumber <= 0)

        {

            return null;

        }



        var map = await GetEmployeeIdsByPunchNumberAsync(companyId, cancellationToken);

        if (!map.TryGetValue(punchNumber, out var id))

        {

            return null;

        }



        var byId = await GetEmployeesByIdAsync(companyId, cancellationToken);

        return byId.TryGetValue(id, out var entry) ? entry : null;

    }



    public async Task<Guid?> ResolveEmployeeIdByEmployeeIDAsync(
        Guid companyId,
        string employeeID,
        CancellationToken cancellationToken = default)
    {
        var trimmed = employeeID.Trim();
        if (trimmed.Length == 0)
        {
            return null;
        }

        var exactMatch = await db.Employees.AsNoTracking()
            .Where(e => e.CompanyId == companyId && !e.IsDeleted && e.EmployeeID == trimmed)
            .Select(e => (Guid?)e.Id)
            .FirstOrDefaultAsync(cancellationToken);
        if (exactMatch.HasValue)
        {
            return exactMatch;
        }

        if (!EmployeeFilterMatcher.TryParseFilterPunchNumber(trimmed, out var punchNumber))
        {
            return null;
        }

        return await db.Employees.AsNoTracking()
            .Where(e => e.CompanyId == companyId && !e.IsDeleted && e.PunchNumber == punchNumber)
            .Select(e => (Guid?)e.Id)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<EmployeeDirectoryEntry>> ListByCompanyAsync(

        Guid companyId,

        CancellationToken cancellationToken = default)

    {

        return await db.Employees

            .AsNoTracking()

            .Where(e => e.CompanyId == companyId && !e.IsDeleted)

            .OrderBy(e => e.EmployeeID)

            .Select(e => new EmployeeDirectoryEntry(e.Id, e.PunchNumber, e.EmployeeID, e.IsOtEnabled))

            .ToListAsync(cancellationToken);

    }


    public async Task<IReadOnlyList<EmployedEmployee>> ListEmployedAsync(
        Guid companyId,
        DateTime from,
        DateTime to,
        CancellationToken cancellationToken = default)
    {
        var start = from.Date;
        var afterEnd = to.Date.AddDays(1);
        var lastDays = (await db.EmployeeSeparations.AsNoTracking()
                .Where(s => s.CompanyId == companyId && !s.IsDeleted && EmployeeEmployment.FinalSeparationStatuses.Contains(s.Status))
                .Select(s => new { s.EmployeeId, s.LastWorkingDate })
                .ToListAsync(cancellationToken))
            .ToLookup(s => s.EmployeeId, s => s.LastWorkingDate);

        // Everyone still employed, plus those whose last day is in or after the period. The many who left earlier
        // are not read at all. One JSON parameter: the list can be longer than SQL Server's parameter limit.
        var leavers = lastDays.Where(s => s.Any(d => d >= start)).Select(s => s.Key).ToList();
        var rows = await db.Employees.AsNoTracking()
            .Where(e => e.CompanyId == companyId && !e.IsDeleted && e.JoinDate < afterEnd)
            .Where(e => EmployeeEmployment.EmployedStatuses.Contains(e.Status) || EF.Parameter(leavers).Contains(e.Id))
            .OrderBy(e => e.EmployeeID)
            .Select(e => new { e.Id, e.PunchNumber, e.EmployeeID, e.IsOtEnabled, e.JoinDate, e.Status })
            .ToListAsync(cancellationToken);

        // The day-by-day rule decides; the SQL above only narrows the list.
        var first = DateOnly.FromDateTime(start);
        return rows
            .Select(e =>
            {
                // The latest separation on or after the (re)joining date, as HR reports it.
                var last = lastDays[e.Id].Where(d => d >= e.JoinDate).Select(d => (DateTime?)d).Max();
                return new EmployedEmployee(
                    new EmployeeDirectoryEntry(e.Id, e.PunchNumber, e.EmployeeID, e.IsOtEnabled),
                    new EmployeeEmployment(DateOnly.FromDateTime(e.JoinDate), last is { } day ? DateOnly.FromDateTime(day) : null, e.Status));
            })
            .Where(e => e.Employment.IsEmployedOn(e.Employment.JoinDate > first ? e.Employment.JoinDate : first))
            .ToList();
    }
}

