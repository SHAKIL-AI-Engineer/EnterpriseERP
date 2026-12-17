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
[Route("api/v1/allowance-bills")]
public sealed class AllowanceBillsController(IMediator mediator) : ControllerBase
{
    [HttpPost]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> Create(AllowanceBillRequest request) => Ok(await mediator.Send(new CreateAllowanceBillCommand(request, CurrentUserId())));

    [HttpPut("{id:guid}")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> Update(Guid id, AllowanceBillRequest request) => Ok(await mediator.Send(new UpdateAllowanceBillCommand(id, request, CurrentUserId())));

    [HttpDelete("{id:guid}")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> Delete(Guid id) => Ok(await mediator.Send(new DeleteAllowanceBillCommand(id)));

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] Guid companyId, [FromQuery] Guid? employeeId, [FromQuery] DateOnly? fromDate, [FromQuery] DateOnly? toDate) =>
        Ok(await mediator.Send(new GetAllowanceBillsQuery(companyId, employeeId, fromDate, toDate)));

    /// <summary>Filtered list with employee details and totals.</summary>
    [HttpPost("search")]
    public async Task<IActionResult> Search(AllowanceBillListQuery query) => Ok(await mediator.Send(new ListAllowanceBillsQuery(query)));

    [HttpPatch("{id:guid}/approve")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceApprove)]
    public async Task<IActionResult> Approve(Guid id, ApprovalRequest request) => Ok(await mediator.Send(new ApproveAllowanceBillCommand(id, CurrentUserId())));

    [HttpPatch("{id:guid}/reject")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceApprove)]
    public async Task<IActionResult> Reject(Guid id, ApprovalRequest request) => Ok(await mediator.Send(new RejectAllowanceBillCommand(id, CurrentUserId(), request.Remarks)));

    [HttpPost("review")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceApprove)]
    public async Task<IActionResult> Review(BulkReviewRequest request) => Ok(await mediator.Send(new BulkReviewAllowanceBillsCommand(request, CurrentUserId())));

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
