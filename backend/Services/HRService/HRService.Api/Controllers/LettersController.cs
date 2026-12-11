using Erp.BuildingBlocks.CommonResponses;
using Erp.BuildingBlocks.CommonSecurity;
using HRService.Application.Letters;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace HRService.Api.Controllers;

/// <summary>Data for printing HR letters. Letter layouts are rendered by the web client.</summary>
[ApiController]
[Route("api/v1/hr/letters")]
[Authorize]
public sealed class LettersController(ILetterProfileService letters, ITenantContext tenant) : ControllerBase
{
    /// <summary>Profile of one employee for a letter.</summary>
    [HttpGet("profile/{employeeId:guid}")]
    [Authorize(Policy = "Permission:hr.employees.read")]
    public async Task<ActionResult<ApiResponse<LetterProfileDto>>> Profile(
        Guid employeeId, [FromQuery] Guid companyId, CancellationToken cancellationToken)
    {
        companyId = TenantCompanyResolver.ResolveCompanyId(tenant, companyId);
        var data = (await letters.GetAsync(companyId, [employeeId], cancellationToken)).FirstOrDefault();
        if (data is null)
            return NotFound(ApiResponse<LetterProfileDto>.Fail(HttpContext.TraceIdentifier,
                [new ApiError("EMPLOYEE_NOT_FOUND", "Employee not found.")]));
        return Ok(ApiResponse<LetterProfileDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    /// <summary>Profiles for up to 500 employees, in the order given (bulk printing).</summary>
    [HttpPost("profiles")]
    [Authorize(Policy = "Permission:hr.employees.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<LetterProfileDto>>>> Profiles(
        LetterProfilesRequest request, CancellationToken cancellationToken)
    {
        var companyId = TenantCompanyResolver.ResolveCompanyId(tenant, request.CompanyId);
        var data = await letters.GetAsync(companyId, request.EmployeeIds, cancellationToken);
        return Ok(ApiResponse<IReadOnlyList<LetterProfileDto>>.Ok(data, HttpContext.TraceIdentifier));
    }
}
