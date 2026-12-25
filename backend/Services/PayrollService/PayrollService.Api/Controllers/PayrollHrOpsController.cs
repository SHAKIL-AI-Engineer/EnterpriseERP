using System.Security.Claims;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PayrollService.Application.HrOps;
using PayrollService.Contracts;
using PayrollService.Domain.Enums;

namespace PayrollService.Api.Controllers;

/// <summary>
/// Salary sheet / top sheet, early deduction, salary payments, bonus preview, maternity bills
/// and final settlement report. Responses use the payroll envelope
/// <c>{ success, message, data, errors }</c>; the company is enforced by the tenant DbContext.
/// </summary>
[ApiController]
[Route("api/v1/payroll")]
[Authorize]
public sealed class PayrollHrOpsController(IMediator mediator) : ControllerBase
{
    private Guid? UserId => Guid.TryParse(User.FindFirstValue("sub"), out var id) ? id : null;
    private bool IsCompliance => User.IsInRole("Compliance");

    private static IActionResult Result<T>(ControllerBase c, ApiResponse<T> r) => r.Success ? c.Ok(r) : c.BadRequest(r);

    // ---- Salary sheet & top sheet ----------------------------------------------------

    /// <summary>Processed salary rows for a month, with early deduction computed by the given rule.</summary>
    // Own path: GET api/v1/payroll/salary-sheet belongs to PayrollController (yearNo/monthNo); sharing it made every call a 500.
    [HttpGet("salary-sheet/detailed")]
    [Authorize(Policy = PayrollPermissions.SalarySheetView)]
    public async Task<IActionResult> SalarySheet(
        [FromQuery] Guid companyId, [FromQuery] int year, [FromQuery] int month,
        [FromQuery] string? method, [FromQuery] int graceMinutes = 0, [FromQuery] decimal ratePerMinute = 0,
        [FromQuery] string? department = null, [FromQuery] string? search = null) =>
        Result(this, await mediator.Send(new GetSalarySheetQuery(companyId, year, month,
            HrOpsRule(method, graceMinutes, ratePerMinute), department, search, IsCompliance)));

    /// <summary>Department-wise totals of the processed month.</summary>
    [HttpGet("top-sheet")]
    [Authorize(Policy = PayrollPermissions.SalarySheetView)]
    public async Task<IActionResult> TopSheet([FromQuery] Guid companyId, [FromQuery] int year, [FromQuery] int month) =>
        Result(this, await mediator.Send(new GetTopSheetQuery(companyId, year, month, IsCompliance)));

    // ---- Early deduction -------------------------------------------------------------

    [HttpGet("early-deduction")]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> EarlyDeductionPreview(
        [FromQuery] Guid companyId, [FromQuery] int year, [FromQuery] int month,
        [FromQuery] string? method, [FromQuery] int graceMinutes = 0, [FromQuery] decimal ratePerMinute = 0,
        [FromQuery] string? department = null, [FromQuery] string? search = null) =>
        Result(this, await mediator.Send(new GetEarlyDeductionPreviewQuery(companyId, year, month,
            HrOpsRule(method, graceMinutes, ratePerMinute), department, search)));

    /// <summary>Save early deductions as approved deduction entries; the next salary process includes them.</summary>
    [HttpPost("early-deduction/apply")]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> ApplyEarlyDeduction(ApplyEarlyDeductionRequest request) =>
        Result(this, await mediator.Send(new ApplyEarlyDeductionCommand(request)));

    // ---- Salary payments ---------------------------------------------------------------

    [HttpGet("salary-payments")]
    [Authorize(Policy = PayrollPermissions.SalarySheetView)]
    public async Task<IActionResult> SalaryPayments(
        [FromQuery] Guid companyId, [FromQuery] int year, [FromQuery] int month,
        [FromQuery] string? department = null, [FromQuery] string? search = null) =>
        Result(this, await mediator.Send(new GetSalaryPaymentsQuery(companyId, year, month, department, search)));

    /// <summary>Record payments; an item without amount pays the full due.</summary>
    [HttpPost("salary-payments")]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> CreateSalaryPayments(CreateSalaryPaymentsRequest request) =>
        Result(this, await mediator.Send(new CreateSalaryPaymentsCommand(request, UserId)));

    [HttpDelete("salary-payments/{id:guid}")]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> VoidSalaryPayment(Guid id, [FromQuery] Guid companyId)
    {
        var r = await mediator.Send(new VoidSalaryPaymentCommand(companyId, id));
        return r.Success ? Ok(r) : NotFound(r);
    }

    // ---- Bonus preview -----------------------------------------------------------------

    /// <summary>What process-festival would pay, per active employee, before processing.</summary>
    [HttpGet("bonuses/preview")]
    [Authorize(Policy = PayrollPermissions.SalarySheetView)]
    public async Task<IActionResult> BonusPreview(
        [FromQuery] Guid companyId, [FromQuery] string bonusType = "Festival", [FromQuery] DateOnly? asOf = null,
        [FromQuery] string baseOn = "Basic", [FromQuery] decimal percentage = 0,
        [FromQuery] string? department = null, [FromQuery] string? search = null) =>
        Result(this, await mediator.Send(new GetBonusPreviewQuery(companyId, bonusType,
            asOf ?? DateOnly.FromDateTime(DateTime.Today), baseOn, percentage, department, search)));

    // ---- Maternity bills ----------------------------------------------------------------

    [HttpGet("maternity-bills")]
    [Authorize(Policy = PayrollPermissions.SalarySheetView)]
    public async Task<IActionResult> MaternityBills([FromQuery] Guid companyId, [FromQuery] string? status, [FromQuery] string? search) =>
        Result(this, await mediator.Send(new GetMaternityBillsQuery(companyId, status, search)));

    [HttpPost("maternity-bills")]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> CreateMaternityBill(CreateMaternityBillRequest request) =>
        Result(this, await mediator.Send(new CreateMaternityBillCommand(request)));

    [HttpPatch("maternity-bills/{id:guid}/pay")]
    [Authorize(Policy = PayrollPermissions.PayrollProcess)]
    public async Task<IActionResult> PayMaternityInstallment(Guid id, [FromQuery] Guid companyId, PayMaternityInstallmentRequest request) =>
        Result(this, await mediator.Send(new PayMaternityInstallmentCommand(companyId, id, request)));

    // ---- Final settlement report ---------------------------------------------------------

    [HttpGet("final-settlement-report")]
    [Authorize(Policy = PayrollPermissions.SalarySheetView)]
    public async Task<IActionResult> FinalSettlementReport(
        [FromQuery] Guid companyId, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] string? status, [FromQuery] string? search) =>
        Result(this, await mediator.Send(new GetFinalSettlementReportQuery(companyId, from, to, status, search)));

    private static EarlyDeductionRuleDto HrOpsRule(string? method, int grace, decimal rate) =>
        HrOpsRules.Normalize(method, grace, rate);
}
