using Erp.BuildingBlocks.CommonResponses;
using HRService.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HRService.Api.Controllers;

public sealed record GradeDto(Guid Id, string Name, int? Level);

[ApiController]
[Route("api/v1/hr/[controller]")]
[Authorize]
public sealed class GradesController(HrDbContext db) : ControllerBase
{
    [HttpGet]
    [Authorize(Policy = "Permission:hr.employees.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<GradeDto>>>> List(
        CancellationToken cancellationToken)
    {
        var grades = await db.Grades
            .AsNoTracking()
            .Where(g => !g.IsDeleted)
            .OrderBy(g => g.Level ?? int.MaxValue)
            .ThenBy(g => g.Name)
            .Select(g => new GradeDto(g.Id, g.Name, g.Level))
            .ToListAsync(cancellationToken);

        return Ok(ApiResponse<IReadOnlyList<GradeDto>>.Ok(grades, HttpContext.TraceIdentifier));
    }
}
