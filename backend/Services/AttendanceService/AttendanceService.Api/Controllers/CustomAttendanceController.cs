using AttendanceService.Application.Features.CustomAttendance;
using Erp.BuildingBlocks.CommonResponses;
using Erp.BuildingBlocks.CommonSecurity;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AttendanceService.Api.Controllers;

/// <summary>
/// Custom attendance: apply attendance to many employees over a date range in one go
/// (outside duty, training, tour, factory event), with preview, audit trail and revert.
/// </summary>
[ApiController]
[Route("api/v1/attendance/custom")]
[Authorize]
public class CustomAttendanceController(IMediator mediator, ITenantContext tenant) : ControllerBase
{
    [HttpPost("preview")]
    [Authorize(Policy = "Permission:attendance.read")]
    public async Task<ActionResult<ApiResponse<CustomAttendancePreviewDto>>> Preview(
        [FromBody] CustomAttendanceRequest request,
        CancellationToken cancellationToken)
    {
        request.CompanyId = TenantCompanyResolver.ResolveCompanyId(tenant, request.CompanyId);
        var data = await mediator.Send(new PreviewCustomAttendanceQuery(request), cancellationToken);
        return Ok(ApiResponse<CustomAttendancePreviewDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpPost("apply")]
    [Authorize(Policy = "Permission:attendance.write")]
    public async Task<ActionResult<ApiResponse<CustomAttendanceApplyResultDto>>> Apply(
        [FromBody] CustomAttendanceRequest request,
        CancellationToken cancellationToken)
    {
        request.CompanyId = TenantCompanyResolver.ResolveCompanyId(tenant, request.CompanyId);
        var data = await mediator.Send(new ApplyCustomAttendanceCommand(request, tenant.UserId), cancellationToken);
        return Ok(ApiResponse<CustomAttendanceApplyResultDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("batches")]
    [Authorize(Policy = "Permission:attendance.read")]
    public async Task<ActionResult<ApiResponse<CustomAttendanceBatchPageDto>>> GetBatches(
        [FromQuery] Guid companyId,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        companyId = TenantCompanyResolver.ResolveCompanyId(tenant, companyId);
        var data = await mediator.Send(new GetCustomAttendanceBatchesQuery(companyId, page, pageSize), cancellationToken);
        return Ok(ApiResponse<CustomAttendanceBatchPageDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("batches/{id:guid}")]
    [Authorize(Policy = "Permission:attendance.read")]
    public async Task<ActionResult<ApiResponse<CustomAttendanceBatchDetailDto>>> GetBatch(
        Guid id,
        [FromQuery] Guid companyId,
        CancellationToken cancellationToken)
    {
        companyId = TenantCompanyResolver.ResolveCompanyId(tenant, companyId);
        var data = await mediator.Send(new GetCustomAttendanceBatchQuery(companyId, id), cancellationToken);
        if (data is null)
        {
            return NotFound(ApiResponse<CustomAttendanceBatchDetailDto>.Fail(
                HttpContext.TraceIdentifier,
                [new ApiError("NOT_FOUND", "Custom attendance batch not found.")]));
        }

        return Ok(ApiResponse<CustomAttendanceBatchDetailDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpPost("batches/{id:guid}/revert")]
    [Authorize(Policy = "Permission:attendance.write")]
    public async Task<ActionResult<ApiResponse<CustomAttendanceRevertResultDto>>> Revert(
        Guid id,
        [FromQuery] Guid companyId,
        CancellationToken cancellationToken)
    {
        companyId = TenantCompanyResolver.ResolveCompanyId(tenant, companyId);
        var data = await mediator.Send(new RevertCustomAttendanceBatchCommand(companyId, id, tenant.UserId), cancellationToken);
        return Ok(ApiResponse<CustomAttendanceRevertResultDto>.Ok(data, HttpContext.TraceIdentifier));
    }
}
