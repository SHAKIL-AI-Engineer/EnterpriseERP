using Erp.BuildingBlocks.CommonResponses;
using Erp.BuildingBlocks.CommonSecurity;
using Erp.BuildingBlocks.Contracts.Pagination;
using HRService.Application.Separation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace HRService.Api.Controllers;

/// <summary>
/// Employee separations (resign / terminate / retire / dismiss / death) with an approval
/// lifecycle. Approving a separation updates the employee's status and writes the status
/// history, in the same transaction as the separation record.
/// </summary>
[ApiController]
[Route("api/v1/hr/[controller]")]
[Authorize]
public sealed class SeparationController(ISeparationService separations, ITenantContext tenant) : ControllerBase
{
    [HttpGet]
    [Authorize(Policy = "Permission:hr.employees.read")]
    public async Task<ActionResult<ApiResponse<PagedResult<SeparationDto>>>> List(
        [FromQuery] SeparationQuery query,
        CancellationToken cancellationToken)
    {
        query.CompanyId = TenantCompanyResolver.ResolveCompanyId(tenant, query.CompanyId);
        var data = await separations.ListAsync(query, cancellationToken);
        return Ok(ApiResponse<PagedResult<SeparationDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("{id:guid}")]
    [Authorize(Policy = "Permission:hr.employees.read")]
    public async Task<ActionResult<ApiResponse<SeparationDto>>> Get(Guid id, CancellationToken cancellationToken)
    {
        var data = await separations.GetByIdAsync(id, cancellationToken);
        if (data is null)
            return NotFound(ApiResponse<SeparationDto>.Fail(
                HttpContext.TraceIdentifier, [new ApiError("NotFound", "Separation not found")]));

        return Ok(ApiResponse<SeparationDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpPost]
    [Authorize(Policy = "Permission:hr.employees.write")]
    public async Task<ActionResult<ApiResponse<Guid>>> Create(
        [FromBody] CreateSeparationDto dto,
        CancellationToken cancellationToken)
    {
        var effective = dto with { CompanyId = dto.CompanyId ?? tenant.ActiveCompanyId };
        try
        {
            var id = await separations.CreateAsync(effective, cancellationToken);
            return CreatedAtAction(nameof(Get), new { id }, ApiResponse<Guid>.Ok(id, HttpContext.TraceIdentifier));
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
        {
            return BadRequest(ApiResponse<Guid>.Fail(
                HttpContext.TraceIdentifier, [new ApiError("InvalidSeparation", ex.Message)]));
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(ApiResponse<Guid>.Fail(
                HttpContext.TraceIdentifier, [new ApiError("NotFound", ex.Message)]));
        }
        catch (UnauthorizedAccessException ex)
        {
            return StatusCode(StatusCodes.Status403Forbidden, ApiResponse<Guid>.Fail(
                HttpContext.TraceIdentifier, [new ApiError("Forbidden", ex.Message)]));
        }
    }

    [HttpPut("{id:guid}/status")]
    [Authorize(Policy = "Permission:hr.employees.write")]
    public async Task<ActionResult<ApiResponse<string>>> UpdateStatus(
        Guid id,
        [FromBody] UpdateSeparationStatusDto dto,
        CancellationToken cancellationToken)
    {
        try
        {
            await separations.UpdateStatusAsync(id, dto, cancellationToken);
            return Ok(ApiResponse<string>.Ok(
                $"Separation is now {dto.Status}", HttpContext.TraceIdentifier));
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
        {
            return BadRequest(ApiResponse<string>.Fail(
                HttpContext.TraceIdentifier, [new ApiError("InvalidSeparationStatus", ex.Message)]));
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(ApiResponse<string>.Fail(
                HttpContext.TraceIdentifier, [new ApiError("NotFound", ex.Message)]));
        }
    }

    [HttpDelete("{id:guid}")]
    [Authorize(Policy = "Permission:hr.employees.write")]
    public async Task<ActionResult<ApiResponse<string>>> Delete(Guid id, CancellationToken cancellationToken)
    {
        try
        {
            await separations.DeleteAsync(id, cancellationToken);
            return Ok(ApiResponse<string>.Ok("Separation deleted", HttpContext.TraceIdentifier));
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(ApiResponse<string>.Fail(
                HttpContext.TraceIdentifier, [new ApiError("InvalidSeparationStatus", ex.Message)]));
        }
    }
}
