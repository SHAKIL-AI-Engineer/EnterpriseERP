using System.Security.Claims;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PayrollService.Application;
using PayrollService.Contracts;
using PayrollService.Domain.Enums;

namespace PayrollService.Api.Controllers;

[ApiController]
[Authorize(Policy = PayrollPermissions.PayrollPolicyManage)]
public sealed class PayrollPolicyAdminController(IMediator mediator) : ControllerBase
{
    [HttpGet("api/v1/admin/payroll/policy-templates")]
    public async Task<IActionResult> GetTemplates([FromQuery] bool includeInactive = false) =>
        Ok(await mediator.Send(new GetPayrollPolicyTemplatesQuery(includeInactive)));

    [HttpPost("api/v1/admin/payroll/policy-templates")]
    public async Task<IActionResult> CreateTemplate(UpsertPayrollPolicyTemplateRequest request) =>
        Ok(await mediator.Send(new CreatePayrollPolicyTemplateCommand(request, CurrentUserId())));

    [HttpPut("api/v1/admin/payroll/policy-templates/{id:guid}")]
    public async Task<IActionResult> UpdateTemplate(Guid id, UpsertPayrollPolicyTemplateRequest request) =>
        Ok(await mediator.Send(new UpdatePayrollPolicyTemplateCommand(id, request, CurrentUserId())));

    /// <summary>Attendance bonus, night bill and holiday bill: updated in place, the policy version stays the same.</summary>
    [HttpPut("api/v1/admin/payroll/policy-templates/{id:guid}/attendance-bonus")]
    public async Task<IActionResult> UpdateTemplateBonus(Guid id, UpsertPayrollPolicyTemplateRequest request) =>
        Ok(await mediator.Send(new UpdatePayrollPolicyBonusCommand(id, request, CurrentUserId())));

    [HttpPost("api/v1/admin/payroll/policy-templates/{id:guid}/status")]
    public async Task<IActionResult> SetTemplateStatus(Guid id, SetPayrollPolicyStatusRequest request) =>
        Ok(await mediator.Send(new SetPayrollPolicyTemplateStatusCommand(id, request.Status, CurrentUserId())));

    [HttpGet("api/v1/admin/payroll/policy-templates/{id:guid}/history")]
    public async Task<IActionResult> GetTemplateHistory(Guid id) =>
        Ok(await mediator.Send(new GetPayrollPolicyTemplateHistoryQuery(id)));

    [HttpPost("api/v1/admin/payroll/policy-templates/preview")]
    public async Task<IActionResult> PreviewTemplate(PolicyPreviewRequest request) =>
        Ok(await mediator.Send(new PreviewPayrollPolicyCalculationQuery(request)));

    [HttpGet("api/v1/admin/payroll/company-policy/{companyId:guid}")]
    public async Task<IActionResult> GetCompanyPolicy(Guid companyId) =>
        Ok(await mediator.Send(new GetAdminCompanyPayrollPolicyQuery(companyId)));

    [HttpPost("api/v1/admin/payroll/company-policy/assign")]
    public async Task<IActionResult> AssignCompanyPolicy(AssignCompanyPayrollPolicyRequest request) =>
        Ok(await mediator.Send(new AssignCompanyPayrollPolicyCommand(request with { AssignedBy = Guid.Parse(User.FindFirstValue("sub")!) })));

    [HttpPost("api/v1/admin/payroll/policy-templates/{policyCode}/test-calculate")]
    public async Task<IActionResult> TestCalculate(string policyCode, PolicyTestCalculateRequest request) =>
        Ok(await mediator.Send(new TestPayrollPolicyCalculationQuery(policyCode, request)));

    private Guid? CurrentUserId() =>
        Guid.TryParse(User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
