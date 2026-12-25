using System.Security.Claims;
using ShiftService.Api.Models;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ShiftService.Application.Features.Shifts;

namespace ShiftService.Api.Controllers;

/// <summary>Shift roster: view each employee's shift per day and change days (saved as temporary shifts).</summary>
[ApiController]
[Route("api/v1/shift-roster")]
public class ShiftRosterController(IMediator mediator) : ControllerBase
{
    /// <summary>POST because the employee list can be long.</summary>
    [HttpPost("query")]
    public async Task<ActionResult<ApiResponse<ShiftRosterDto>>> Get(GetShiftRosterRequest request)
    {
        try
        {
            var data = await mediator.Send(new GetShiftRosterQuery(request));
            return Ok(ApiResponse<ShiftRosterDto>.Ok(data, HttpContext.TraceIdentifier));
        }
        catch (ShiftRosterValidationException ex)
        {
            return BadRequest(ApiResponse<ShiftRosterDto>.Fail([ex.Message], HttpContext.TraceIdentifier));
        }
    }

    [HttpPost]
    [Authorize(Roles = ShiftWriteRoles.All)]
    public async Task<ActionResult<ApiResponse<SaveShiftRosterResult>>> Save(SaveShiftRosterRequest request)
    {
        try
        {
            var data = await mediator.Send(new SaveShiftRosterCommand(request, CurrentUserId()));
            return Ok(ApiResponse<SaveShiftRosterResult>.Ok(data, HttpContext.TraceIdentifier));
        }
        catch (ShiftRosterValidationException ex)
        {
            return BadRequest(ApiResponse<SaveShiftRosterResult>.Fail([ex.Message], HttpContext.TraceIdentifier));
        }
    }

    /// <summary>A regular shift from a date with no end date, for the chosen employees.</summary>
    [HttpPost("permanent")]
    [Authorize(Roles = ShiftWriteRoles.All)]
    public async Task<ActionResult<ApiResponse<AssignPermanentShiftResult>>> AssignPermanent(AssignPermanentShiftRequest request)
    {
        try
        {
            var data = await mediator.Send(new AssignPermanentShiftCommand(request, CurrentUserId()));
            return Ok(ApiResponse<AssignPermanentShiftResult>.Ok(data, HttpContext.TraceIdentifier));
        }
        catch (ShiftRosterValidationException ex)
        {
            return BadRequest(ApiResponse<AssignPermanentShiftResult>.Fail([ex.Message], HttpContext.TraceIdentifier));
        }
    }

    private Guid? CurrentUserId()
    {
        var raw = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue("sub");
        return Guid.TryParse(raw, out var id) ? id : null;
    }
}
