using Microsoft.AspNetCore.Authorization;
using PayrollService.Domain.Enums;
using System.Security.Claims;
using MediatR;
using Microsoft.AspNetCore.Mvc;
using PayrollService.Application;
using PayrollService.Application.Handlers;
using PayrollService.Contracts;

namespace PayrollService.Api.Controllers;

[ApiController]
[Route("api/v1/deductions")]
public sealed class DeductionsController(IMediator mediator) : ControllerBase
{
    [HttpPost]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> Create(CreateDeductionRequest request) => Ok(await mediator.Send(new CreateDeductionCommand(request, CurrentUserId())));

    [HttpPut("{id:guid}")]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> Update(Guid id, CreateDeductionRequest request) => Ok(await mediator.Send(new UpdateDeductionCommand(id, request, CurrentUserId())));

    [HttpDelete("{id:guid}")]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> Delete(Guid id) => Ok(await mediator.Send(new DeleteDeductionCommand(id)));

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] Guid companyId, [FromQuery] Guid? employeeId) => Ok(await mediator.Send(new GetDeductionHistoryQuery(companyId, employeeId)));

    /// <summary>Filtered list with employee details and totals by type.</summary>
    [HttpPost("search")]
    public async Task<IActionResult> Search(DeductionListQuery query) => Ok(await mediator.Send(new ListDeductionsQuery(query)));

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
