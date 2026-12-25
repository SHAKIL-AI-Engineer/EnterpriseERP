using HRService.Application.Employees;
using HRService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace HRService.Infrastructure.Services;

/// <summary>
/// Reads the organogram from CompanyService's database, like the name resolvers. Errors are not swallowed here:
/// a move that can't be checked must not be saved.
/// </summary>
public sealed class PlacementCatalog(HrDbContext db) : IPlacementCatalog
{
    public async Task<PlacementSection?> GetSectionAsync(Guid sectionId, CancellationToken cancellationToken = default) =>
        (await db.Database.SqlQueryRaw<PlacementSection>(
                """
                SELECT s.Id, s.NameEn AS Name, d.Id AS DepartmentId, d.NameEn AS DepartmentName, d.CompanyId
                FROM CompanyServiceDB.dbo.Sections s
                JOIN CompanyServiceDB.dbo.Departments d ON d.Id = s.DepartmentId
                WHERE s.Id = {0}
                """, sectionId)
            .ToListAsync(cancellationToken)).FirstOrDefault();

    public async Task<IReadOnlyList<PlacementDesignation>> GetDesignationsAsync(Guid sectionId, CancellationToken cancellationToken = default) =>
        await db.Database.SqlQueryRaw<PlacementDesignation>(
                "SELECT Id, NameEn AS Name FROM CompanyServiceDB.dbo.Designations WHERE SectionId = {0}", sectionId)
            .ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<string>> GetLineNamesAsync(Guid sectionId, CancellationToken cancellationToken = default) =>
        await db.Database.SqlQueryRaw<string>(
                "SELECT NameEn AS Value FROM CompanyServiceDB.dbo.Lines WHERE SectionId = {0}", sectionId)
            .ToListAsync(cancellationToken);
}
