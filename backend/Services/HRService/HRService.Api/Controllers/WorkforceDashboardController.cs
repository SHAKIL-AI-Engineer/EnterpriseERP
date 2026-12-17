using Erp.BuildingBlocks.CommonResponses;
using Erp.BuildingBlocks.SharedKernel;
using HRService.Domain.Entities;
using HRService.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HRService.Api.Controllers;

/// <summary>
/// Workforce figures for the management dashboard and Workforce Analytics. Every figure counts only
/// employees whose HR status is Active, except separations, which describe people leaving.
/// </summary>
[ApiController]
[Route("api/v1/dashboard")]
[Authorize]
public sealed class WorkforceDashboardController(HrDbContext db) : ControllerBase
{
    public sealed record NameCount(string Name, int Count);
    public sealed record MonthCount(int Year, int Month, int Count);
    public sealed record PersonDto(Guid Id, string EmployeeId, string Name, string Department, string Designation, DateTime JoinDate);
    public sealed record EventDto(Guid Id, string EmployeeId, string Name, string Department, string Type, DateTime Date, int Years);

    public sealed record WorkforceDashboardDto(
        int ActiveEmployees,
        int Male,
        int Female,
        int OtherGender,
        int JoinedThisMonth,
        int JoinedLastMonth,
        int SeparationsThisMonth,
        int PendingSeparations,
        int OpenPositions,
        int OtEnabled,
        double AverageTenureYears,
        double AverageAge,
        IReadOnlyList<NameCount> Departments,
        IReadOnlyList<NameCount> Designations,
        IReadOnlyList<NameCount> EmploymentTypes,
        IReadOnlyList<NameCount> Tenure,
        IReadOnlyList<NameCount> AgeBands,
        IReadOnlyList<MonthCount> Joiners,
        IReadOnlyList<PersonDto> RecentHires,
        IReadOnlyList<EventDto> UpcomingEvents);

    [HttpGet("workforce")]
    public async Task<ActionResult<ApiResponse<WorkforceDashboardDto>>> GetWorkforce(
        [FromQuery] Guid companyId,
        CancellationToken cancellationToken)
    {
        if (companyId == Guid.Empty)
        {
            return BadRequest(ApiResponse<WorkforceDashboardDto>.Fail(HttpContext.TraceIdentifier, [new ApiError("CompanyRequired", "Choose a company.")]));
        }

        var today = BusinessTime.Now.Date;
        var monthStart = new DateTime(today.Year, today.Month, 1);
        var lastMonthStart = monthStart.AddMonths(-1);
        var nextMonthStart = monthStart.AddMonths(1);

        var people = await db.Employees.AsNoTracking()
            .Where(e => e.CompanyId == companyId && !e.IsDeleted && e.Status == "Active")
            .Select(e => new
            {
                e.Id,
                e.EmployeeID,
                e.FullName,
                e.Gender,
                e.DateOfBirth,
                e.JoinDate,
                e.EmploymentType,
                e.IsOtEnabled,
                Department = e.JobInfos.Where(j => j.IsCurrent).Select(j => j.Department != null ? j.Department.Name : null).FirstOrDefault(),
                Designation = e.JobInfos.Where(j => j.IsCurrent).Select(j => j.Designation != null ? j.Designation.Name : null).FirstOrDefault(),
            })
            .ToListAsync(cancellationToken);

        var separations = await db.EmployeeSeparations.AsNoTracking()
            .Where(s => s.CompanyId == companyId
                && s.Status != SeparationStatuses.Rejected
                && s.Status != SeparationStatuses.Cancelled)
            .Select(s => new { s.Status, s.LastWorkingDate })
            .ToListAsync(cancellationToken);

        var openPositions = await db.ManpowerRequirements.AsNoTracking()
            .Where(r => r.CompanyId == companyId && !r.IsDeleted && (r.Status == "Pending" || r.Status == "Approved"))
            .SumAsync(r => (int?)r.RequiredNumber, cancellationToken) ?? 0;

        static string Gender(string? g) => (g ?? "").Trim().ToLowerInvariant() switch
        {
            "male" or "m" => "Male",
            "female" or "f" => "Female",
            _ => "Other",
        };
        static double Years(DateTime from, DateTime to) => Math.Max(0, (to - from).TotalDays / 365.25);
        static List<NameCount> Count(IEnumerable<string?> names, int take = int.MaxValue) => names
            .Select(n => string.IsNullOrWhiteSpace(n) ? "Not set" : n.Trim())
            .GroupBy(n => n)
            .Select(g => new NameCount(g.Key, g.Count()))
            .OrderByDescending(x => x.Count)
            .ThenBy(x => x.Name)
            .Take(take)
            .ToList();

        var tenureBands = new (string Name, double Min, double Max)[]
        {
            ("Under 1 year", 0, 1), ("1–3 years", 1, 3), ("3–5 years", 3, 5), ("5–10 years", 5, 10), ("10+ years", 10, double.MaxValue),
        };
        var ageBands = new (string Name, double Min, double Max)[]
        {
            ("Under 25", 0, 25), ("25–34", 25, 35), ("35–44", 35, 45), ("45–54", 45, 55), ("55+", 55, double.MaxValue),
        };

        var tenures = people.Select(p => Years(p.JoinDate, today)).ToList();
        var ages = people.Where(p => p.DateOfBirth.HasValue && p.DateOfBirth.Value < today)
            .Select(p => Years(p.DateOfBirth!.Value, today)).ToList();

        var joiners = Enumerable.Range(0, 12)
            .Select(i => monthStart.AddMonths(-11 + i))
            .Select(m => new MonthCount(m.Year, m.Month, people.Count(p => p.JoinDate >= m && p.JoinDate < m.AddMonths(1))))
            .ToList();

        // Birthdays and work anniversaries in the next 30 days.
        var horizon = today.AddDays(30);
        DateTime? NextOccurrence(DateTime date)
        {
            if (date.Month == 2 && date.Day == 29 && !DateTime.IsLeapYear(today.Year)) date = date.AddDays(-1);
            var next = new DateTime(today.Year, date.Month, Math.Min(date.Day, DateTime.DaysInMonth(today.Year, date.Month)));
            if (next < today) next = next.AddYears(1);
            return next <= horizon ? next : null;
        }

        var events = new List<EventDto>();
        foreach (var p in people)
        {
            if (p.DateOfBirth is { } dob && NextOccurrence(dob) is { } birthday)
            {
                events.Add(new EventDto(p.Id, p.EmployeeID, p.FullName, p.Department ?? "—", "Birthday", birthday, birthday.Year - dob.Year));
            }

            if (NextOccurrence(p.JoinDate) is { } anniversary && anniversary.Year - p.JoinDate.Year >= 1)
            {
                events.Add(new EventDto(p.Id, p.EmployeeID, p.FullName, p.Department ?? "—", "Work anniversary", anniversary, anniversary.Year - p.JoinDate.Year));
            }
        }

        var dto = new WorkforceDashboardDto(
            people.Count,
            people.Count(p => Gender(p.Gender) == "Male"),
            people.Count(p => Gender(p.Gender) == "Female"),
            people.Count(p => Gender(p.Gender) == "Other"),
            people.Count(p => p.JoinDate >= monthStart && p.JoinDate < nextMonthStart),
            people.Count(p => p.JoinDate >= lastMonthStart && p.JoinDate < monthStart),
            separations.Count(s => s.LastWorkingDate >= monthStart && s.LastWorkingDate < nextMonthStart),
            separations.Count(s => s.Status == SeparationStatuses.Pending),
            openPositions,
            people.Count(p => p.IsOtEnabled),
            tenures.Count == 0 ? 0 : Math.Round(tenures.Average(), 1),
            ages.Count == 0 ? 0 : Math.Round(ages.Average(), 1),
            Count(people.Select(p => p.Department)),
            Count(people.Select(p => p.Designation), 10),
            Count(people.Select(p => p.EmploymentType)),
            tenureBands.Select(b => new NameCount(b.Name, tenures.Count(t => t >= b.Min && t < b.Max))).ToList(),
            ageBands.Select(b => new NameCount(b.Name, ages.Count(a => a >= b.Min && a < b.Max))).ToList(),
            joiners,
            people.OrderByDescending(p => p.JoinDate).Take(6)
                .Select(p => new PersonDto(p.Id, p.EmployeeID, p.FullName, p.Department ?? "—", p.Designation ?? "—", p.JoinDate))
                .ToList(),
            events.OrderBy(e => e.Date).ThenBy(e => e.Name).Take(12).ToList());

        return Ok(ApiResponse<WorkforceDashboardDto>.Ok(dto, HttpContext.TraceIdentifier));
    }
}
