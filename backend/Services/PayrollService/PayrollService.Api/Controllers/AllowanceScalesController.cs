using System.Security.Claims;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PayrollService.Application;
using PayrollService.Contracts;
using PayrollService.Domain.Enums;

namespace PayrollService.Api.Controllers;

/// <summary>Dated fixed allowances (medical, transport, food) that split gross salary for each payroll month.</summary>
[ApiController]
[Authorize]
public sealed class AllowanceScalesController(IMediator mediator) : ControllerBase
{
    [HttpGet("api/v1/admin/payroll/allowance-scales")]
    [Authorize(Policy = PayrollPermissions.PayrollPolicyManage)]
    public async Task<IActionResult> Get([FromQuery] Guid? companyId, [FromQuery] bool includeInactive = true) =>
        Ok(await mediator.Send(new GetAllowanceScalesQuery(companyId, includeInactive)));

    [HttpPost("api/v1/admin/payroll/allowance-scales")]
    [Authorize(Policy = PayrollPermissions.PayrollPolicyManage)]
    public async Task<IActionResult> Create(UpsertAllowanceScaleRequest request) =>
        Ok(await mediator.Send(new CreateAllowanceScaleCommand(request, CurrentUserId())));

    [HttpPut("api/v1/admin/payroll/allowance-scales/{id:guid}")]
    [Authorize(Policy = PayrollPermissions.PayrollPolicyManage)]
    public async Task<IActionResult> Update(Guid id, UpsertAllowanceScaleRequest request) =>
        Ok(await mediator.Send(new UpdateAllowanceScaleCommand(id, request, CurrentUserId())));

    [HttpPost("api/v1/admin/payroll/allowance-scales/{id:guid}/status")]
    [Authorize(Policy = PayrollPermissions.PayrollPolicyManage)]
    public async Task<IActionResult> SetStatus(Guid id, SetPayrollPolicyStatusRequest request) =>
        Ok(await mediator.Send(new SetAllowanceScaleStatusCommand(id, request.Status, CurrentUserId())));

    [HttpGet("api/v1/admin/payroll/allowance-scales/{id:guid}/history")]
    [Authorize(Policy = PayrollPermissions.PayrollPolicyManage)]
    public async Task<IActionResult> History(Guid id) =>
        Ok(await mediator.Send(new GetAllowanceScaleHistoryQuery(id)));

    /// <summary>Scale in force on a date and the breakup of a gross. Used by the employee salary form.</summary>
    [HttpGet("api/v1/payroll/allowance-scales/resolve")]
    public async Task<IActionResult> Resolve([FromQuery] Guid? companyId, [FromQuery] DateOnly? date, [FromQuery] decimal gross = 0) =>
        Ok(await mediator.Send(new ResolveAllowanceScaleQuery(
            companyId, date ?? DateOnly.FromDateTime(Erp.BuildingBlocks.SharedKernel.BusinessTime.Now), gross)));

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
