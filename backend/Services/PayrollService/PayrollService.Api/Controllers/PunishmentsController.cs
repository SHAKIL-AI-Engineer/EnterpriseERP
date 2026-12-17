using Microsoft.AspNetCore.Authorization;
using PayrollService.Domain.Enums;
using System.Security.Claims;
using MediatR;
using Microsoft.AspNetCore.Mvc;
using PayrollService.Application;
using PayrollService.Application.Handlers;
using PayrollService.Contracts;

namespace PayrollService.Api.Controllers;

/// <summary>Disciplinary actions. An approved punishment with a fine is deducted in the chosen salary month.</summary>
[ApiController]
[Route("api/v1/punishments")]
public sealed class PunishmentsController(IMediator mediator) : ControllerBase
{
    [HttpPost]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> Create(PunishmentRequest request) => Ok(await mediator.Send(new CreatePunishmentCommand(request, CurrentUserId())));

    [HttpPut("{id:guid}")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> Update(Guid id, PunishmentRequest request) => Ok(await mediator.Send(new UpdatePunishmentCommand(id, request, CurrentUserId())));

    [HttpDelete("{id:guid}")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> Delete(Guid id) => Ok(await mediator.Send(new DeletePunishmentCommand(id)));

    [HttpPost("search")]
    public async Task<IActionResult> Search(PunishmentListQuery query) => Ok(await mediator.Send(new ListPunishmentsQuery(query)));

    [HttpPost("review")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceApprove)]
    public async Task<IActionResult> Review(BulkReviewRequest request) => Ok(await mediator.Send(new ReviewPunishmentsCommand(request, CurrentUserId())));

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
