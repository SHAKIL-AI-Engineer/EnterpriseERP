using System.Security.Claims;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using Erp.BuildingBlocks.CommonResponses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AttendanceService.Api.Controllers;

[ApiController]
[Route("api/v1/bill-settings")]
[Authorize]
public sealed class BillSettingsController(IAttendanceBillService bills) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ApiResponse<BillSettingsDto>>> Get([FromQuery] Guid companyId, CancellationToken cancellationToken) =>
        Ok(ApiResponse<BillSettingsDto>.Ok(await bills.GetSettingsAsync(companyId, cancellationToken), HttpContext.TraceIdentifier));

    /// <summary>Decides who is paid a night bill, so it is Super Admin only, like the bill rates.</summary>
    [HttpPut]
    [Authorize(Roles = "SuperAdmin")]
    public async Task<ActionResult<ApiResponse<BillSettingsDto>>> Update(UpdateBillSettingsRequest request, CancellationToken cancellationToken)
    {
        var user = User.FindFirstValue("name") ?? User.FindFirstValue(ClaimTypes.Name) ?? User.Identity?.Name;
        return Ok(ApiResponse<BillSettingsDto>.Ok(await bills.UpdateSettingsAsync(request, user, cancellationToken), HttpContext.TraceIdentifier));
    }
}
