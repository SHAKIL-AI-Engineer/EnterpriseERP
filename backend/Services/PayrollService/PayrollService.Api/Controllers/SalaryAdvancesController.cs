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
[Route("api/v1/salary-advances")]
public sealed class SalaryAdvancesController(IMediator mediator) : ControllerBase
{
    [HttpPost]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> Create(SalaryAdvanceRequest request) => Ok(await mediator.Send(new CreateSalaryAdvanceCommand(request with { RequestedBy = CurrentUserId() })));

    [HttpPut("{id:guid}")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> Update(Guid id, UpdateSalaryAdvanceRequest request) => Ok(await mediator.Send(new UpdateSalaryAdvanceCommand(id, request)));

    [HttpGet("list")]
    public async Task<IActionResult> List(
        [FromQuery] Guid companyId,
        [FromQuery] string? status,
        [FromQuery] int? year,
        [FromQuery] int? month) =>
        Ok(await mediator.Send(new ListSalaryAdvancesQuery(companyId, status, year, month)));

    /// <summary>Filtered list with employee details, repayment progress and totals.</summary>
    [HttpPost("search")]
    public async Task<IActionResult> Search(SalaryAdvanceListQuery query) => Ok(await mediator.Send(new SearchSalaryAdvancesQuery(query)));

    [HttpGet("{id:guid}/installments")]
    public async Task<IActionResult> Installments(Guid id) => Ok(await mediator.Send(new GetSalaryAdvanceInstallmentsQuery(id)));

    [HttpGet("summary")]
    public async Task<IActionResult> Summary(
        [FromQuery] Guid companyId,
        [FromQuery] int? year,
        [FromQuery] int? month) =>
        Ok(await mediator.Send(new GetSalaryAdvanceSummaryQuery(companyId, year, month)));

    [HttpPost("batch")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> BatchCreate(BatchSalaryAdvanceRequest request) =>
        Ok(await mediator.Send(new BatchCreateSalaryAdvanceCommand(request with { RequestedBy = CurrentUserId() })));

    [HttpPost("batch-delete")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceRequest)]
    public async Task<IActionResult> BatchDelete(BatchDeleteSalaryAdvanceRequest request) =>
        Ok(await mediator.Send(new BatchDeleteSalaryAdvanceCommand(request)));

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] Guid companyId, [FromQuery] Guid employeeId) =>
        Ok(await mediator.Send(new GetSalaryAdvanceBalanceQuery(companyId, employeeId)));

    [HttpPatch("{id:guid}/approve")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceApprove)]
    public async Task<IActionResult> Approve(Guid id, ApprovalRequest request) => Ok(await mediator.Send(new ApproveSalaryAdvanceCommand(id, CurrentUserId())));

    [HttpPatch("{id:guid}/reject")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceApprove)]
    public async Task<IActionResult> Reject(Guid id, ApprovalRequest request) => Ok(await mediator.Send(new RejectSalaryAdvanceCommand(id, CurrentUserId(), request.Remarks)));

    /// <summary>Approve or reject many pending advances.</summary>
    [HttpPost("review")]
    [Authorize(Policy = PayrollPermissions.SalaryAdvanceApprove)]
    public async Task<IActionResult> Review(BulkReviewRequest request) => Ok(await mediator.Send(new ReviewSalaryAdvancesCommand(request, CurrentUserId())));

    [HttpGet("{employeeId:guid}/balance")]
    public async Task<IActionResult> Balance(Guid employeeId, [FromQuery] Guid companyId) => Ok(await mediator.Send(new GetSalaryAdvanceBalanceQuery(companyId, employeeId)));

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
