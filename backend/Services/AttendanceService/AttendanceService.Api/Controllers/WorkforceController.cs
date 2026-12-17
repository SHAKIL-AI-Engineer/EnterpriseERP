using System.Security.Claims;
using AttendanceService.Application.Features.Workforce;
using Erp.BuildingBlocks.CommonResponses;
using Erp.BuildingBlocks.CommonSecurity;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AttendanceService.Api.Controllers;

/// <summary>
/// Monthly sheet, late/early, OT sheets, extra OT, roster and absence letters.
/// All responses use the <see cref="ApiResponse{T}"/> envelope.
/// </summary>
[ApiController]
[Route("api/v1/attendance")]
[Authorize]
public sealed class WorkforceController(IMediator mediator, ITenantContext tenant) : ControllerBase
{
    private Guid Company(Guid requested) => TenantCompanyResolver.ResolveCompanyId(tenant, requested);

    /// <summary>Compliance users see overtime capped at 2 hours per day at read time.</summary>
    private bool CapOvertimeAtComplianceLimit => User.IsInRole("Compliance");

    private ActionResult<ApiResponse<T>> Envelope<T>(T data) => Ok(ApiResponse<T>.Ok(data, HttpContext.TraceIdentifier));

    private string? UserName => User.FindFirstValue("name") ?? User.FindFirstValue(ClaimTypes.Name) ?? User.Identity?.Name;

    // ---- Reports --------------------------------------------------------------

    /// <summary>One row per employee with a status code for every day of the month.</summary>
    [HttpGet("monthly-sheet")]
    public async Task<ActionResult<ApiResponse<MonthlySheetDto>>> MonthlySheet(
        [FromQuery] AttendanceReportQueryParams q, [FromQuery] int year, [FromQuery] int month)
    {
        q.CompanyId = Company(q.CompanyId);
        return Envelope(await mediator.Send(new GetMonthlySheetQuery(
            q.ToFilter(CapOvertimeAtComplianceLimit), year, month)));
    }

    /// <summary>Late arrivals and early departures in the range.</summary>
    [HttpGet("late-early")]
    public async Task<ActionResult<ApiResponse<LateEarlyReportDto>>> LateEarly([FromQuery] AttendanceReportQueryParams q)
    {
        q.CompanyId = Company(q.CompanyId);
        return Envelope(await mediator.Send(new GetLateEarlyReportQuery(q.ToFilter(), EarlyOnly: false)));
    }

    /// <summary>Early departures only, with their gate-pass approval state.</summary>
    [HttpGet("early-departures")]
    public async Task<ActionResult<ApiResponse<LateEarlyReportDto>>> EarlyDepartures([FromQuery] AttendanceReportQueryParams q)
    {
        q.CompanyId = Company(q.CompanyId);
        return Envelope(await mediator.Send(new GetLateEarlyReportQuery(q.ToFilter(), EarlyOnly: true)));
    }

    /// <summary>Accept early departures as gate passes so payroll does not deduct them.</summary>
    [HttpPost("early-departures/approve")]
    public async Task<ActionResult<ApiResponse<ApproveEarlyDeparturesResult>>> ApproveEarly(ApproveEarlyDeparturesRequest request) =>
        Envelope(await mediator.Send(new ApproveEarlyDeparturesCommand(request with { CompanyId = Company(request.CompanyId) })));

    /// <summary>Per-employee early minutes for a month (consumed by payroll early deduction).</summary>
    [HttpGet("early-minutes")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<EmployeeEarlyMinutesDto>>>> EarlyMinutes(
        [FromQuery] Guid companyId, [FromQuery] int year, [FromQuery] int month) =>
        Envelope(await mediator.Send(new GetEarlyMinutesQuery(Company(companyId), year, month)));

    /// <summary>OT per employee per day; regular OT capped at 2 h/day, the rest is extra OT.</summary>
    [HttpGet("ot-sheet")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<OtSheetRowDto>>>> OtSheet([FromQuery] AttendanceReportQueryParams q)
    {
        q.CompanyId = Company(q.CompanyId);
        return Envelope(await mediator.Send(new GetOtSheetQuery(
            q.ToFilter(CapOvertimeAtComplianceLimit), PerDay: true)));
    }

    /// <summary>OT totals per employee for the range (normally a month).</summary>
    [HttpGet("monthly-ot-sheet")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<OtSheetRowDto>>>> MonthlyOtSheet([FromQuery] AttendanceReportQueryParams q)
    {
        q.CompanyId = Company(q.CompanyId);
        return Envelope(await mediator.Send(new GetOtSheetQuery(
            q.ToFilter(CapOvertimeAtComplianceLimit), PerDay: false)));
    }

    // ---- Extra OT manual ------------------------------------------------------

    [HttpGet("extra-ot")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<ExtraOtEntryDto>>>> ExtraOt([FromQuery] AttendanceReportQueryParams q)
    {
        q.CompanyId = Company(q.CompanyId);
        return Envelope(await mediator.Send(new GetExtraOtEntriesQuery(q.ToFilter())));
    }

    [HttpPost("extra-ot")]
    public async Task<ActionResult<ApiResponse<ExtraOtEntryDto>>> CreateExtraOt(CreateExtraOtRequest request) =>
        Envelope(await mediator.Send(new CreateExtraOtCommand(request with { CompanyId = Company(request.CompanyId) }, UserName)));

    [HttpDelete("extra-ot/{id:guid}")]
    public async Task<ActionResult<ApiResponse<bool>>> DeleteExtraOt(Guid id, [FromQuery] Guid companyId)
    {
        var deleted = await mediator.Send(new DeleteExtraOtCommand(Company(companyId), id));
        if (!deleted)
            return NotFound(ApiResponse<bool>.Fail(HttpContext.TraceIdentifier, [new ApiError("NOT_FOUND", "Extra OT entry not found.")]));
        return Envelope(true);
    }

    // ---- Roster ----------------------------------------------------------------

    /// <summary>Planned shifts from fromDate for N days (1–31). Unplanned cells carry the default.</summary>
    [HttpGet("roster")]
    public async Task<ActionResult<ApiResponse<RosterDto>>> Roster([FromQuery] AttendanceReportQueryParams q, [FromQuery] int days = 7)
    {
        q.CompanyId = Company(q.CompanyId);
        return Envelope(await mediator.Send(new GetRosterQuery(q.ToFilter(), days)));
    }

    /// <summary>Upsert roster cells (employee + date + shift). Shift "Off" marks a rest day.</summary>
    [HttpPut("roster")]
    public async Task<ActionResult<ApiResponse<SaveRosterResult>>> SaveRoster(SaveRosterRequest request) =>
        Envelope(await mediator.Send(new SaveRosterCommand(request with { CompanyId = Company(request.CompanyId) })));

    // ---- Absence (left) letters -------------------------------------------------

    /// <summary>Employees absent without leave for at least minAbsentDays (default 10) as of a date.</summary>
    [HttpGet("absence-letters")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<AbsenceLetterRowDto>>>> AbsenceLetters(
        [FromQuery] AttendanceReportQueryParams q, [FromQuery] DateTime? asOf, [FromQuery] int minAbsentDays = 10)
    {
        q.CompanyId = Company(q.CompanyId);
        return Envelope(await mediator.Send(new GetAbsenceLettersQuery(q.ToFilter(), asOf ?? DateTime.Today, Math.Max(1, minAbsentDays))));
    }

    /// <summary>Record that a letter of the given stage (1, 2 or 3) was issued.</summary>
    [HttpPost("absence-letters")]
    public async Task<ActionResult<ApiResponse<AbsenceLetterDto>>> IssueAbsenceLetter(IssueAbsenceLetterRequest request) =>
        Envelope(await mediator.Send(new IssueAbsenceLetterCommand(request with { CompanyId = Company(request.CompanyId) })));
}
