using System.Globalization;
using System.Text;
using Erp.BuildingBlocks.CommonSecurity;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using AttendanceService.Application.Features.Attendance.Commands;
using AttendanceService.Application.Features.Attendance.Queries;
using AttendanceService.Application.Features.Attendance.ManualEntry;
using AttendanceService.Application.DTOs;
using Erp.BuildingBlocks.CommonResponses;

using Erp.BuildingBlocks.SharedKernel;

namespace AttendanceService.Api.Controllers;

[ApiController]
[Route("api/v1/[controller]")]
[Authorize]
public class AttendanceController(IMediator mediator, ITenantContext tenant) : ControllerBase
{
    /// <summary>Compliance users see overtime capped at 2 hours per day at read time.</summary>
    private bool CapOvertimeAtComplianceLimit => User.IsInRole("Compliance");

    [HttpPost("process")]
    [Authorize(Policy = "Permission:attendance.process.write")]
    public async Task<ActionResult<ApiResponse<ProcessDailyAttendanceResult>>> Process(ProcessDailyAttendanceCommand command)
    {
        var result = await mediator.Send(command);
        return Ok(ApiResponse<ProcessDailyAttendanceResult>.Ok(result, HttpContext.TraceIdentifier));
    }

    [HttpPost("process/range")]
    public async Task<ActionResult<ApiResponse<ProcessRangeResult>>> ProcessRange(ProcessDailyAttendanceRangeCommand command)
    {
        var result = await mediator.Send(command);
        return Ok(ApiResponse<ProcessRangeResult>.Ok(result, HttpContext.TraceIdentifier));
    }

    [HttpGet]
    [Authorize(Policy = "Permission:attendance.read")]
    public async Task<ActionResult<ApiResponse<IEnumerable<DailyAttendanceDto>>>> Get(
        [FromQuery] Guid companyId,
        [FromQuery] DateTime fromDate,
        [FromQuery] DateTime toDate,
        [FromQuery] string? employeeID = null)
    {
        companyId = TenantCompanyResolver.ResolveCompanyId(tenant, companyId);
        var data = await mediator.Send(new GetDailyAttendanceQuery(companyId, fromDate, toDate, employeeID, CapOvertimeAtComplianceLimit));
        return Ok(ApiResponse<IEnumerable<DailyAttendanceDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("daily-report")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<DailyReportRowDto>>>> GetDailyReport(
        [FromQuery] AttendanceReportQueryParams q)
    {
        q.CompanyId = TenantCompanyResolver.ResolveCompanyId(tenant, q.CompanyId);
        var data = await mediator.Send(new GetDailyReportQuery(q.ToFilter(CapOvertimeAtComplianceLimit)));
        return Ok(ApiResponse<IReadOnlyList<DailyReportRowDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("daily-report/export/csv")]
    public async Task<IActionResult> ExportDailyReportCsv([FromQuery] AttendanceReportQueryParams q)
    {
        var data = await mediator.Send(new GetDailyReportQuery(q.ToFilter(CapOvertimeAtComplianceLimit)));
        var csv = BuildDailyReportCsv(data);
        return File(Encoding.UTF8.GetBytes(csv), "text/csv", $"daily-report-{BusinessTime.Now:yyyyMMdd}.csv");
    }

    [HttpGet("daily-summary")]
    public async Task<ActionResult<ApiResponse<DailySummaryReportDto>>> GetDailySummary(
        [FromQuery] AttendanceReportQueryParams q)
    {
        var data = await mediator.Send(new GetDailySummaryReportQuery(q.ToFilter()));
        return Ok(ApiResponse<DailySummaryReportDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("daily-summary/export/csv")]
    public async Task<IActionResult> ExportDailySummaryCsv([FromQuery] AttendanceReportQueryParams q)
    {
        var data = await mediator.Send(new GetDailySummaryReportQuery(q.ToFilter()));
        var csv = BuildDailySummaryCsv(data);
        return File(Encoding.UTF8.GetBytes(csv), "text/csv", $"daily-summary-{BusinessTime.Now:yyyyMMdd}.csv");
    }

    [HttpGet("job-card/roster")]
    public async Task<ActionResult<ApiResponse<PagedJobCardRosterDto>>> GetJobCardRoster(
        [FromQuery] AttendanceReportQueryParams q,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 1)
    {
        var data = await mediator.Send(new GetJobCardRosterQuery(q.ToFilter(), page, pageSize));
        return Ok(ApiResponse<PagedJobCardRosterDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("job-card")]
    public async Task<ActionResult<ApiResponse<JobCardReportDto>>> GetJobCard(
        [FromQuery] AttendanceReportQueryParams q,
        [FromQuery] int? employeeCard = null,
        [FromQuery] string? employeeId = null)
    {
        var data = await mediator.Send(new GetJobCardQuery(q.ToFilter(CapOvertimeAtComplianceLimit), employeeCard, employeeId));
        if (data is null)
        {
            return NotFound(ApiResponse<JobCardReportDto>.Fail(
                HttpContext.TraceIdentifier,
                [new ApiError("NOT_FOUND", "Employee or attendance not found")]));
        }

        return Ok(ApiResponse<JobCardReportDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("missing-entries")]
    public async Task<ActionResult<ApiResponse<MissingEntriesReportDto>>> GetMissingEntries(
        [FromQuery] AttendanceReportQueryParams q)
    {
        if (q.RangeTooLong)
            return BadRequest(ApiResponse<MissingEntriesReportDto>.Fail($"Choose at most {AttendanceReportQueryParams.MaxListDays} days.", []));
        var data = await mediator.Send(new GetMissingEntriesQuery(q.ToFilter(), q.MissingType));
        return Ok(ApiResponse<MissingEntriesReportDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    /// <summary>Recorded days with punch times, for the Custom Attendance editor.</summary>
    [HttpGet("custom-attendance")]
    [Authorize(Policy = "Permission:attendance.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<CustomAttendanceRowDto>>>> GetCustomAttendance(
        [FromQuery] AttendanceReportQueryParams q)
    {
        if (q.RangeTooLong)
            return BadRequest(ApiResponse<IReadOnlyList<CustomAttendanceRowDto>>.Fail($"Choose at most {AttendanceReportQueryParams.MaxListDays} days.", []));
        var data = await mediator.Send(new GetCustomAttendanceQuery(q.ToFilter(CapOvertimeAtComplianceLimit)));
        return Ok(ApiResponse<IReadOnlyList<CustomAttendanceRowDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("absenteeism-records")]
    public async Task<ActionResult<ApiResponse<AbsenteeismReportDto>>> GetAbsenteeism(
        [FromQuery] AttendanceReportQueryParams q)
    {
        var data = await mediator.Send(new GetAbsenteeismRecordsQuery(q.ToFilter()));
        return Ok(ApiResponse<AbsenteeismReportDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("daily-ot-sheet")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<DailyOtSheetRowDto>>>> GetDailyOtSheet(
        [FromQuery] AttendanceReportQueryParams q)
    {
        var data = await mediator.Send(new GetDailyOtSheetQuery(q.ToFilter(CapOvertimeAtComplianceLimit)));
        return Ok(ApiResponse<IReadOnlyList<DailyOtSheetRowDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("daily-ot-summary")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<DailyOtSummaryRowDto>>>> GetDailyOtSummary(
        [FromQuery] AttendanceReportQueryParams q)
    {
        var data = await mediator.Send(new GetDailyOtSummaryQuery(q.ToFilter(CapOvertimeAtComplianceLimit)));
        return Ok(ApiResponse<IReadOnlyList<DailyOtSummaryRowDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpPost("bulk-adjust")]
    [Authorize(Policy = "Permission:attendance.write")]
    public async Task<ActionResult<ApiResponse<BulkAdjustResult>>> BulkAdjust(BulkAdjustAttendanceCommand command)
    {
        command = command with
        {
            CompanyId = TenantCompanyResolver.ResolveCompanyId(tenant, command.CompanyId),
            AdminId = tenant.UserId ?? command.AdminId,
        };
        var result = await mediator.Send(command);
        return Ok(ApiResponse<BulkAdjustResult>.Ok(result, HttpContext.TraceIdentifier));
    }

    /// <summary>
    /// Every employee matching the filters, with the attendance already recorded for the date.
    /// Employees with no record yet are included (attendance fields null) so they can be entered.
    /// </summary>
    [HttpGet("manual-entry/roster")]
    [Authorize(Policy = "Permission:attendance.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<ManualEntryRosterRowDto>>>> GetManualEntryRoster(
        [FromQuery] AttendanceReportQueryParams q)
    {
        q.CompanyId = TenantCompanyResolver.ResolveCompanyId(tenant, q.CompanyId);
        var filter = q.ToFilter();
        var data = await mediator.Send(new GetManualEntryRosterQuery(filter, filter.Date ?? filter.FromDate));
        return Ok(ApiResponse<IReadOnlyList<ManualEntryRosterRowDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    /// <summary>Record the same manual attendance for many employees on one date.</summary>
    [HttpPost("manual-entry")]
    [Authorize(Policy = "Permission:attendance.write")]
    public async Task<ActionResult<ApiResponse<ManualEntryResultDto>>> SaveManualEntries(ManualEntryRequest body)
    {
        var companyId = TenantCompanyResolver.ResolveCompanyId(tenant, body.CompanyId);
        try
        {
            var result = await mediator.Send(new SaveManualEntriesCommand(
                companyId,
                tenant.UserId ?? Guid.Empty,
                body.Date,
                body.Status ?? ManualEntryStatus.Present,
                body.InTime,
                body.OutTime,
                body.OutNextDay,
                body.Remarks,
                body.EmployeeIds ?? []));
            return Ok(ApiResponse<ManualEntryResultDto>.Ok(result, HttpContext.TraceIdentifier));
        }
        catch (ManualEntryValidationException ex)
        {
            return BadRequest(ApiResponse<ManualEntryResultDto>.Fail(
                HttpContext.TraceIdentifier,
                [new ApiError("VALIDATION", ex.Message)]));
        }
    }

    [HttpDelete("{id}")]
    public async Task<ActionResult<ApiResponse<bool>>> Delete(Guid id, [FromQuery] Guid companyId)
    {
        var success = await mediator.Send(new DeleteDailyAttendanceCommand(id, companyId));
        return Ok(ApiResponse<bool>.Ok(success, HttpContext.TraceIdentifier));
    }

    [HttpPatch("adjust")]
    public async Task<ActionResult<ApiResponse<bool>>> Adjust(ManualAdjustmentCommand command)
    {
        // Recorded as the signed-in user, not whoever the request claims to be.
        command = command with { AdminId = tenant.UserId ?? command.AdminId };
        var success = await mediator.Send(command);
        return Ok(ApiResponse<bool>.Ok(success, HttpContext.TraceIdentifier));
    }

    [HttpPatch("{id}/approve")]
    public async Task<ActionResult<ApiResponse<bool>>> Approve(Guid id, [FromQuery] Guid adminId)
    {
        var success = await mediator.Send(new ApproveAttendanceCommand(id, tenant.UserId ?? adminId));
        return Ok(ApiResponse<bool>.Ok(success, HttpContext.TraceIdentifier));
    }

    /// <summary>How many of the month's daily records are approved (payroll needs all of them).</summary>
    [HttpGet("month-approval")]
    [Authorize(Policy = "Permission:attendance.read")]
    public async Task<ActionResult<ApiResponse<MonthApprovalStatusDto>>> GetMonthApproval(
        [FromQuery] Guid companyId,
        [FromQuery] int year,
        [FromQuery] int month,
        CancellationToken ct)
    {
        if (!IsValidMonth(year, month)) return BadRequest(ApiResponse<MonthApprovalStatusDto>.Fail("Invalid year or month.", []));
        var data = await mediator.Send(new GetMonthApprovalStatusQuery(companyId, year, month), ct);
        return Ok(ApiResponse<MonthApprovalStatusDto>.Ok(data, HttpContext.TraceIdentifier));
    }

    /// <summary>Approves every daily record of the month. Approved days are skipped by Daily Process.</summary>
    [HttpPost("month-approval/approve")]
    public async Task<ActionResult<ApiResponse<MonthApprovalResultDto>>> ApproveMonth(ApproveAttendanceMonthCommand command, CancellationToken ct)
    {
        if (!IsValidMonth(command.Year, command.Month)) return BadRequest(ApiResponse<MonthApprovalResultDto>.Fail("Invalid year or month.", []));
        var result = await mediator.Send(command with { ApprovedBy = tenant.UserId }, ct);
        return Ok(ApiResponse<MonthApprovalResultDto>.Ok(result, HttpContext.TraceIdentifier));
    }

    /// <summary>Withdraws the month's approval (payroll-locked days stay approved) so attendance can be corrected.</summary>
    [HttpPost("month-approval/revoke")]
    public async Task<ActionResult<ApiResponse<MonthApprovalResultDto>>> RevokeMonth(RevokeAttendanceMonthApprovalCommand command, CancellationToken ct)
    {
        if (!IsValidMonth(command.Year, command.Month)) return BadRequest(ApiResponse<MonthApprovalResultDto>.Fail("Invalid year or month.", []));
        var result = await mediator.Send(command, ct);
        return Ok(ApiResponse<MonthApprovalResultDto>.Ok(result, HttpContext.TraceIdentifier));
    }

    private static bool IsValidMonth(int year, int month) => year is >= 2000 and <= 2100 && month is >= 1 and <= 12;

    /// <summary>Daily attendance totals for employees active today (management dashboard).</summary>
    [HttpGet("dashboard")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<AttendanceDashboardDayDto>>>> GetDashboard(
        [FromQuery] Guid companyId,
        [FromQuery] DateTime fromDate,
        [FromQuery] DateTime toDate,
        CancellationToken ct)
    {
        var data = await mediator.Send(new GetAttendanceDashboardQuery(companyId, fromDate, toDate), ct);
        return Ok(ApiResponse<IReadOnlyList<AttendanceDashboardDayDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    [HttpGet("summary")]
    public async Task<ActionResult<ApiResponse<IEnumerable<AttendanceSummaryDto>>>> GetSummary(
        [FromQuery] Guid companyId,
        [FromQuery] DateTime fromDate,
        [FromQuery] DateTime toDate,
        [FromQuery] string? employeeID = null)
    {
        var data = await mediator.Send(new GetAttendanceSummaryQuery(companyId, fromDate, toDate, employeeID, CapOvertimeAtComplianceLimit));
        return Ok(ApiResponse<IEnumerable<AttendanceSummaryDto>>.Ok(data, HttpContext.TraceIdentifier));
    }

    private static string BuildDailyReportCsv(IReadOnlyList<DailyReportRowDto> rows)
    {
        var sb = new StringBuilder();
        sb.AppendLine("EmployeeId,Name,Department,Section,Designation,Shift,Date,InTime,OutTime,Status,OtHours");
        foreach (var r in rows)
        {
            sb.AppendLine(string.Join(",",
                Csv(r.EmployeeId),
                Csv(r.EmployeeName),
                Csv(r.Department),
                Csv(r.Section),
                Csv(r.Designation),
                Csv(r.Shift),
                Csv(r.Date),
                Csv(r.InTime),
                Csv(r.OutTime),
                Csv(r.Status),
                r.OtHours.ToString(CultureInfo.InvariantCulture)));
        }

        return sb.ToString();
    }

    private static string BuildDailySummaryCsv(DailySummaryReportDto data)
    {
        var sb = new StringBuilder();
        sb.AppendLine("Level,Name,Total,Present,Absent,Late,OnLeave,Rate");
        foreach (var row in data.DepartmentSummaries)
        {
            sb.AppendLine($"Department,{Csv(row.Name)},{row.TotalEmployees},{row.Present},{row.Absent},{row.Late},{row.OnLeave},{row.AttendanceRate}");
        }

        foreach (var row in data.SectionSummaries)
        {
            sb.AppendLine($"Section,{Csv(row.Name)},{row.TotalEmployees},{row.Present},{row.Absent},{row.Late},{row.OnLeave},{row.AttendanceRate}");
        }

        return sb.ToString();
    }

    private static string Csv(string? value)
    {
        var v = value ?? string.Empty;
        if (v.Contains('"') || v.Contains(',') || v.Contains('\n'))
        {
            return $"\"{v.Replace("\"", "\"\"", StringComparison.Ordinal)}\"";
        }

        return v;
    }
}

public sealed class ManualEntryRequest
{
    public Guid CompanyId { get; set; }
    /// <summary>Attendance date (yyyy-MM-dd).</summary>
    public DateTime Date { get; set; }
    /// <summary>Present | Absent | Leave | LeaveWithoutPay.</summary>
    public string? Status { get; set; }
    /// <summary>"HH:mm" business wall-clock time.</summary>
    public string? InTime { get; set; }
    /// <summary>"HH:mm" business wall-clock time.</summary>
    public string? OutTime { get; set; }
    public bool OutNextDay { get; set; }
    public string? Remarks { get; set; }
    /// <summary>Employee entity ids (GUIDs) from the roster.</summary>
    public List<Guid>? EmployeeIds { get; set; }
}

public sealed class AttendanceReportQueryParams
{
    /// <summary>Longest range the per-day lists (missing punches, custom attendance) load at once.</summary>
    public const int MaxListDays = 62;

    public bool RangeTooLong => (ToDate.Date - FromDate.Date).TotalDays >= MaxListDays;

    public Guid CompanyId { get; set; }
    public DateTime FromDate { get; set; }
    public DateTime ToDate { get; set; }
    public DateTime? Date { get; set; }
    public Guid? DepartmentId { get; set; }
    public Guid? SectionId { get; set; }
    public Guid? DesignationId { get; set; }
    public Guid? GroupId { get; set; }
    public string? LineName { get; set; }
    /// <summary>Job card list only: employees who worked this shift in the period.</summary>
    public Guid? ShiftId { get; set; }
    /// <summary>Missing punches only: InTime or OutTime; empty for both.</summary>
    public string? MissingType { get; set; }
    public string? AttendanceStatus { get; set; }
    /// <summary>The employee's HR status, e.g. Active; empty for everyone.</summary>
    public string? EmployeeStatus { get; set; }
    public string? EmployeeID { get; set; }
    public string? SearchTerm { get; set; }

    public AttendanceFilterDto ToFilter(bool capOvertimeAtComplianceLimit = false)
    {
        var day = Date?.Date;
        var from = FromDate == default && day.HasValue ? day.Value : FromDate.Date;
        var to = ToDate == default && day.HasValue ? day.Value : ToDate.Date;
        if (from == default)
        {
            from = DateTime.UtcNow.Date;
        }

        if (to == default)
        {
            to = from;
        }

        return new AttendanceFilterDto(
            CompanyId,
            from,
            to,
            DepartmentId,
            SectionId,
            DesignationId,
            GroupId,
            string.IsNullOrWhiteSpace(LineName) ? null : LineName.Trim(),
            string.IsNullOrWhiteSpace(AttendanceStatus) ? null : AttendanceStatus.Trim(),
            string.IsNullOrWhiteSpace(EmployeeID) ? null : EmployeeID.Trim(),
            string.IsNullOrWhiteSpace(SearchTerm) ? null : SearchTerm.Trim(),
            day ?? (from == to ? from : null),
            capOvertimeAtComplianceLimit,
            string.IsNullOrWhiteSpace(EmployeeStatus) ? null : EmployeeStatus.Trim(),
            ShiftId);
    }
}

[ApiController]
[Route("api/v1/[controller]")]
public class PunchLogsController(IMediator mediator) : ControllerBase
{
    [HttpPost("upload")]
    public async Task<ActionResult<ApiResponse<int>>> Upload(UploadPunchLogsCommand command)
    {
        var count = await mediator.Send(command);
        return Ok(ApiResponse<int>.Ok(count, HttpContext.TraceIdentifier));
    }
}
