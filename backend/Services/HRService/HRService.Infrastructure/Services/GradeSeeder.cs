using Erp.BuildingBlocks.SharedKernel;
using HRService.Domain.Entities;
using HRService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace HRService.Infrastructure.Services;

/// <summary>
/// Ensures the standard employee grades exist: <c>Grade - 1</c> through <c>Grade - 4</c>.
/// The legacy seeded <c>G1</c> grade is renamed to <c>Grade - 1</c> so existing
/// employee job-info rows keep a valid grade reference.
/// </summary>
public static class GradeSeeder
{
    public static readonly IReadOnlyList<string> DefaultGradeNames =
    [
        "Grade - 1",
        "Grade - 2",
        "Grade - 3",
        "Grade - 4",
    ];

    public static async Task EnsureDefaultGradesAsync(HrDbContext db, CancellationToken cancellationToken = default)
    {
        var grades = await db.Grades.Where(g => !g.IsDeleted).ToListAsync(cancellationToken);

        var legacy = grades.FirstOrDefault(g => string.Equals(g.Name, "G1", StringComparison.OrdinalIgnoreCase));
        var hasGradeOne = grades.Any(g => string.Equals(g.Name, DefaultGradeNames[0], StringComparison.OrdinalIgnoreCase));
        if (legacy is not null && !hasGradeOne)
        {
            legacy.Name = DefaultGradeNames[0];
            legacy.Level = 1;
            legacy.UpdatedAt = BusinessTime.NowOffset;
            hasGradeOne = true;
        }

        for (var i = 0; i < DefaultGradeNames.Count; i++)
        {
            var name = DefaultGradeNames[i];
            if (grades.Any(g => string.Equals(g.Name, name, StringComparison.OrdinalIgnoreCase)))
            {
                continue;
            }

            db.Grades.Add(new Grade
            {
                Id = Guid.NewGuid(),
                Name = name,
                Level = i + 1,
                CreatedAt = BusinessTime.NowOffset,
            });
        }

        await db.SaveChangesAsync(cancellationToken);
    }
}
