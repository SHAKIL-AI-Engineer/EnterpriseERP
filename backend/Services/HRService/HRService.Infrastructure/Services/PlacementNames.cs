using HRService.Application.Employees;
using HRService.Domain.Entities;
using HRService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace HRService.Infrastructure.Services;

internal sealed record PlacementIds(Guid? DepartmentId, Guid? SectionId, Guid? DesignationId, Guid? GradeId, Guid? SupervisorId, string? WorkLocation);

/// <summary>Names for a batch of placements, loaded once.</summary>
internal sealed class PlacementNames
{
    private Dictionary<Guid, string> departments = [];
    private IReadOnlyDictionary<Guid, string> sections = new Dictionary<Guid, string>();
    private Dictionary<Guid, string> designations = [];
    private Dictionary<Guid, string> grades = [];
    private Dictionary<Guid, string> people = [];

    public static PlacementIds Ids(EmployeeJobInfo? j) =>
        new(j?.DepartmentId, j?.SectionId, j?.DesignationId, j?.GradeId, j?.SupervisorId, j?.WorkLocation);

    public static async Task<PlacementNames> LoadAsync(HrDbContext db, IEnumerable<PlacementIds> placements, CancellationToken ct)
    {
        var all = placements.ToList();
        List<Guid> Pick(Func<PlacementIds, Guid?> id) => all.Select(id).OfType<Guid>().Distinct().ToList();
        var (dept, desig, grade, person) = (Pick(p => p.DepartmentId), Pick(p => p.DesignationId), Pick(p => p.GradeId), Pick(p => p.SupervisorId));
        return new PlacementNames
        {
            departments = await db.Departments.AsNoTracking().Where(x => dept.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name, ct),
            sections = await SectionNameResolver.ResolveAsync(db, all.Select(p => p.SectionId), ct),
            designations = await db.Designations.AsNoTracking().Where(x => desig.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name, ct),
            grades = await db.Grades.AsNoTracking().Where(x => grade.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Name, ct),
            people = await db.Employees.AsNoTracking().Where(x => person.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.FullName, ct),
        };
    }

    public PlacementDto Describe(PlacementIds p) => new(
        p.DepartmentId, Name(departments, p.DepartmentId),
        p.SectionId, Name(sections, p.SectionId),
        p.DesignationId, Name(designations, p.DesignationId),
        p.GradeId, Name(grades, p.GradeId),
        string.IsNullOrWhiteSpace(p.WorkLocation) ? null : p.WorkLocation.Trim(),
        p.SupervisorId, Name(people, p.SupervisorId));

    private static string? Name(IReadOnlyDictionary<Guid, string> names, Guid? id) => id is Guid key ? names.GetValueOrDefault(key) : null;
}
