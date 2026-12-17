using AttendanceService.Application.Features.Attendance.Queries;
using Erp.BuildingBlocks.CommonSecurity;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AttendanceService.Api.Controllers;

[ApiController]
[Route("api/v1/attendance/monthly-summary")]
[Authorize]
public sealed class MonthlyAttendanceSummaryController(IMediator mediator, ITenantContext tenant) : ControllerBase
{
    [HttpGet("approved")]
    public async Task<IActionResult> GetApproved(
        [FromQuery] Guid companyId,
        [FromQuery] Guid employeeId,
        [FromQuery] int year,
        [FromQuery] int month,
        [FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to,
        CancellationToken cancellationToken)
    {
        companyId = TenantCompanyResolver.ResolveCompanyId(tenant, companyId);
        var summary = await mediator.Send(
            new GetApprovedMonthlyAttendanceSummaryQuery(companyId, employeeId, year, month, from, to),
            cancellationToken);

        if (summary is null)
        {
            return NotFound();
        }

        return Ok(summary);
    }

    public sealed record BulkSummaryRequest(Guid CompanyId, int Year, int Month, IReadOnlyList<AttendanceWindow> Employees);

    /// <summary>Monthly summaries for many employees in one request (salary processing).</summary>
    [HttpPost("approved/bulk")]
    public async Task<IActionResult> GetApprovedBulk([FromBody] BulkSummaryRequest request, CancellationToken cancellationToken)
    {
        if (request.Year is < 2000 or > 2100 || request.Month is < 1 or > 12)
        {
            return BadRequest(new { message = "Choose a valid month." });
        }

        if (request.Employees is null || request.Employees.Count > 20000)
        {
            return BadRequest(new { message = "Send between 0 and 20,000 employees." });
        }

        var companyId = TenantCompanyResolver.ResolveCompanyId(tenant, request.CompanyId);
        var summaries = await mediator.Send(
            new GetApprovedMonthlyAttendanceSummariesQuery(companyId, request.Year, request.Month, request.Employees),
            cancellationToken);
        return Ok(summaries);
    }

    public sealed record BillTotalsRequest(Guid CompanyId, int Year, int Month, IReadOnlyList<string>? BillTypes);

    /// <summary>The month's night/holiday bills per employee (salary processing, when a policy pays them in salary).</summary>
    [HttpPost("bill-totals")]
    public async Task<IActionResult> GetBillTotals(
        [FromBody] BillTotalsRequest request,
        [FromServices] AttendanceService.Application.Common.Interfaces.IAttendanceBillService bills,
        CancellationToken cancellationToken)
    {
        if (request.Year is < 2000 or > 2100 || request.Month is < 1 or > 12)
        {
            return BadRequest(new { message = "Choose a valid month." });
        }

        var types = (request.BillTypes ?? []).Where(t => t is "Night" or "Holiday").ToList();
        var companyId = TenantCompanyResolver.ResolveCompanyId(tenant, request.CompanyId);
        return Ok(await bills.GetMonthlyTotalsAsync(companyId, request.Year, request.Month, types, cancellationToken));
    }

    [HttpGet("is-approved")]
    public async Task<IActionResult> IsApproved(
        [FromQuery] Guid companyId,
        [FromQuery] int year,
        [FromQuery] int month,
        CancellationToken cancellationToken)
    {
        companyId = TenantCompanyResolver.ResolveCompanyId(tenant, companyId);
        var approved = await mediator.Send(
            new IsMonthlyAttendanceApprovedQuery(companyId, year, month),
            cancellationToken);
        return Ok(approved);
    }
}
