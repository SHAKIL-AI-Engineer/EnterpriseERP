using ComplianceService.Application;
using ComplianceService.Domain;
using ComplianceService.Infrastructure.Services;
using Erp.BuildingBlocks.CommonResponses;
using Erp.BuildingBlocks.ReportExport;
using Erp.BuildingBlocks.ReportExport.Mvc;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ComplianceService.Api;

public sealed class ReasonRequest
{
    public string? Reason { get; set; }
    public string? Note { get; set; }
}

public sealed class CompanyStandardsRequest
{
    public List<string> EnabledCodes { get; set; } = [];
}

/// <summary>
/// Buyer / Auditor mode, pre-audit dashboard, rule administration, auditor scopes and the audit log.
/// Auditor endpoints are GET only; BuyerAuditorGuardMiddleware in the host blocks every other route for
/// users holding the Buyer Auditor role.
/// </summary>
[ApiController]
[Authorize]
[Route("api/v1/compliance")]
public sealed class ComplianceController(
    ComplianceAccess access,
    ComplianceReportService reports,
    RuleAdminService rules,
    AuditorScopeService scopes,
    ComplianceAuditLog audit,
    ComplianceExportClient exporter,
    IAuditorDirectory directory) : ControllerBase
{
    private ActionResult<ApiResponse<T>> Ok<T>(T data) => base.Ok(ApiResponse<T>.Ok(data, HttpContext.TraceIdentifier));

    private static (DateOnly From, DateOnly To) Period(DateOnly? from, DateOnly? to)
    {
        var today = AuditorScopeService.Today();
        var end = to ?? today;
        return (from ?? new DateOnly(end.Year, end.Month, 1), end);
    }

    // ------------------------------------------------------------------ auditor (read-only)

    [HttpGet("auditor/scopes/mine")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<AuditorScopeDto>>>> MyScopes(CancellationToken ct)
    {
        var mine = await scopes.ListAsync(null, access.UserId ?? Guid.Empty, ct);
        return Ok<IReadOnlyList<AuditorScopeDto>>(mine.Where(s => s.IsActive).ToList());
    }

    [HttpGet("auditor/work-locations")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<string>>>> AuditorLocations(CancellationToken ct)
    {
        var today = AuditorScopeService.Today();
        var scope = await access.AuditorScopeAsync("work-locations", null, null, today, today, ct);
        return Ok(scope.WorkLocations.Count > 0 ? scope.WorkLocations : await reports.WorkLocationsAsync(scope.CompanyId, ct));
    }

    [HttpGet("auditor/employees")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<EmployeeRef>>>> AuditorEmployees([FromQuery] string? workLocation, [FromQuery] string? search,
        CancellationToken ct)
    {
        var (from, to) = Period(null, null);
        var scope = await access.AuditorScopeAsync("employees", workLocation, null, from, to, ct);
        var rows = await reports.EmployeesAsync(scope, search, ct);
        return Ok(rows);
    }

    [HttpGet("auditor/job-card")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<JobCardDto>>> JobCard([FromQuery] Guid employeeId, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] string? workLocation, [FromQuery] string? standard, CancellationToken ct)
    {
        var (f, t) = Period(from, to);
        var scope = await access.AuditorScopeAsync("job-card", workLocation, standard, f, t, ct);
        var data = await reports.JobCardAsync(scope, employeeId, f, t, ct);
        await access.ViewedAsync(AuditAction.ReportView, "job-card", scope, f, t, new { employeeId, data.Employee.EmployeeCode }, ct);
        return Ok(data);
    }

    [HttpGet("auditor/attendance-summary")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<TableReportDto<AttendanceSummaryRowDto>>>> AttendanceSummary([FromQuery] DateOnly? from,
        [FromQuery] DateOnly? to, [FromQuery] string? workLocation, [FromQuery] string? standard, CancellationToken ct)
    {
        var (f, t) = Period(from, to);
        var scope = await access.AuditorScopeAsync("attendance-summary", workLocation, standard, f, t, ct);
        var data = await reports.AttendanceSummaryAsync(scope, f, t, ct);
        await access.ViewedAsync(AuditAction.ReportView, "attendance-summary", scope, f, t, new { rows = data.Rows.Count }, ct);
        return Ok(data);
    }

    [HttpGet("auditor/overtime")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<TableReportDto<OvertimeWeekRowDto>>>> Overtime([FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] string? workLocation, [FromQuery] string? standard, CancellationToken ct)
    {
        var (f, t) = Period(from, to);
        var scope = await access.AuditorScopeAsync("overtime", workLocation, standard, f, t, ct);
        var data = await reports.OvertimeAsync(scope, f, t, ct);
        await access.ViewedAsync(AuditAction.ReportView, "overtime", scope, f, t, new { rows = data.Rows.Count }, ct);
        return Ok(data);
    }

    [HttpGet("auditor/payroll")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<TableReportDto<PayrollRowDto>>>> Payroll([FromQuery] int year, [FromQuery] int month,
        [FromQuery] string? workLocation, [FromQuery] string? standard, CancellationToken ct)
    {
        var (f, t) = MonthPeriod(year, month);
        var scope = await access.AuditorScopeAsync("payroll", workLocation, standard, f, t, ct);
        var data = await reports.PayrollAsync(scope, year, month, ct);
        await access.ViewedAsync(AuditAction.ReportView, "payroll", scope, f, t, new { rows = data.Rows.Count }, ct);
        return Ok(data);
    }

    [HttpGet("auditor/leave")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<TableReportDto<LeaveRowDto>>>> Leave([FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] string? workLocation, [FromQuery] string? standard, CancellationToken ct)
    {
        var (f, t) = Period(from, to);
        var scope = await access.AuditorScopeAsync("leave", workLocation, standard, f, t, ct);
        var data = await reports.LeaveAsync(scope, f, t, ct);
        await access.ViewedAsync(AuditAction.ReportView, "leave", scope, f, t, new { rows = data.Rows.Count }, ct);
        return Ok(data);
    }

    [HttpGet("auditor/findings")]
    [Authorize(Policy = "Permission:compliance.auditor.read")]
    public async Task<ActionResult<ApiResponse<TableReportDto<ComplianceFinding>>>> Findings([FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] string? workLocation, [FromQuery] string? standard, CancellationToken ct)
    {
        var (f, t) = Period(from, to);
        var scope = await access.AuditorScopeAsync("findings", workLocation, standard, f, t, ct);
        var data = await reports.FindingsAsync(scope, f, t, ct);
        await access.ViewedAsync(AuditAction.ReportView, "findings", scope, f, t, new { findings = data.Rows.Count }, ct);
        return Ok(data);
    }

    [HttpGet("auditor/corrections")]
    [Authorize(Policy = "Permission:compliance.corrections.read")]
    public async Task<ActionResult<ApiResponse<TableReportDto<CorrectionRowDto>>>> Corrections([FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] Guid? employeeId, [FromQuery] string? workLocation, CancellationToken ct)
    {
        var (f, t) = Period(from, to);
        var scope = await access.AuditorScopeAsync("corrections", workLocation, null, f, t, ct);
        var data = await reports.CorrectionsAsync(scope, f, t, employeeId, ct);
        await access.ViewedAsync(AuditAction.ReportView, "corrections", scope, f, t, new { employeeId, rows = data.Rows.Count }, ct);
        return Ok(data);
    }

    /// <summary>PDF or Excel export of any auditor report. Same data and scope as the on-screen report; logged as an export.</summary>
    [HttpGet("auditor/export")]
    [Authorize(Policy = "Permission:compliance.auditor.export")]
    public async Task<IActionResult> Export([FromQuery] string report, [FromQuery] string? format, [FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] int? year, [FromQuery] int? month, [FromQuery] Guid? employeeId, [FromQuery] string? workLocation, [FromQuery] string? standard,
        CancellationToken ct)
    {
        var fmt = ReportExportControllerExtensions.NormalizeFormat(format);
        var (f, t) = report == "payroll" ? MonthPeriod(year ?? 0, month ?? 0) : Period(from, to);
        var scope = await access.AuditorScopeAsync("export:" + report, workLocation, standard, f, t, ct);
        ReportExportRequestDto request;
        int rows;
        switch (report)
        {
            case "job-card":
                if (employeeId is not { } emp) throw new ComplianceReportException("VALIDATION", "employeeId is required for the job card.");
                var jc = await reports.JobCardAsync(scope, emp, f, t, ct);
                var (jcCols, jcRows) = ComplianceExports.JobCard(jc);
                request = ComplianceExports.Build(fmt, jc.Header with { Title = $"Job card – {jc.Employee.EmployeeCode} {jc.Employee.Name}" }, jcCols, jcRows, jc.Findings);
                rows = jc.Days.Count;
                break;
            case "attendance-summary":
                var a = await reports.AttendanceSummaryAsync(scope, f, t, ct);
                var (aCols, aRows) = ComplianceExports.Attendance(a.Rows);
                request = ComplianceExports.Build(fmt, a.Header, aCols, aRows, a.Findings);
                rows = a.Rows.Count;
                break;
            case "overtime":
                var o = await reports.OvertimeAsync(scope, f, t, ct);
                var (oCols, oRows) = ComplianceExports.Overtime(o.Rows);
                request = ComplianceExports.Build(fmt, o.Header, oCols, oRows, o.Findings);
                rows = o.Rows.Count;
                break;
            case "payroll":
                var p = await reports.PayrollAsync(scope, f.Year, f.Month, ct);
                var (pCols, pRows) = ComplianceExports.Payroll(p.Rows);
                request = ComplianceExports.Build(fmt, p.Header, pCols, pRows, p.Findings);
                rows = p.Rows.Count;
                break;
            case "leave":
                var l = await reports.LeaveAsync(scope, f, t, ct);
                var (lCols, lRows) = ComplianceExports.Leave(l.Rows);
                request = ComplianceExports.Build(fmt, l.Header, lCols, lRows, l.Findings);
                rows = l.Rows.Count;
                break;
            case "findings":
                var w = await reports.FindingsAsync(scope, f, t, ct);
                request = ComplianceExports.Build(fmt, w.Header, ComplianceExports.FindingColumns, w.Rows.Select(ComplianceExports.FindingRow).ToList(), []);
                rows = w.Rows.Count;
                break;
            case "corrections":
                var c = await reports.CorrectionsAsync(scope, f, t, employeeId, ct);
                var (cCols, cRows) = ComplianceExports.Corrections(c.Rows);
                request = ComplianceExports.Build(fmt, c.Header, cCols, cRows, []);
                rows = c.Rows.Count;
                break;
            default:
                throw new ComplianceReportException("VALIDATION", "report must be job-card, attendance-summary, overtime, payroll, leave, findings or corrections.");
        }
        await access.ViewedAsync(AuditAction.ReportExport, report, scope, f, t, new { format = fmt, rows, employeeId }, ct);
        return await this.ExportFileAsync(exporter, request, ct);
    }

    private static (DateOnly, DateOnly) MonthPeriod(int year, int month)
    {
        if (month is < 1 or > 12 || year is < 2000 or > 2100) throw new ComplianceReportException("VALIDATION", "Give a valid year and month.");
        var start = new DateOnly(year, month, 1);
        return (start, start.AddMonths(1).AddDays(-1));
    }

    // ------------------------------------------------------------------ internal pre-audit

    [HttpGet("pre-audit/dashboard")]
    [Authorize(Policy = "Permission:compliance.preaudit.read")]
    public async Task<ActionResult<ApiResponse<PreAuditDashboardDto>>> Dashboard([FromQuery] DateOnly? from, [FromQuery] DateOnly? to,
        [FromQuery] string? workLocation, [FromQuery] string? standard, CancellationToken ct)
    {
        InternalOnly();
        var (f, t) = Period(from, to);
        var scope = new ReportScope(access.ActiveCompany, string.IsNullOrWhiteSpace(workLocation) ? [] : [workLocation.Trim()],
            string.IsNullOrWhiteSpace(standard) ? [] : [standard.Trim()], access.Actor.Display);
        var data = await reports.DashboardAsync(scope, f, t, ct);
        await access.ViewedAsync(AuditAction.ReportView, "pre-audit", scope, f, t, new { findings = data.Findings.Count }, ct);
        return Ok(data);
    }

    [HttpGet("pre-audit/work-locations")]
    [Authorize(Policy = "Permission:compliance.preaudit.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<string>>>> WorkLocations(CancellationToken ct)
    {
        InternalOnly();
        return Ok(await reports.WorkLocationsAsync(access.ActiveCompany, ct));
    }

    // ------------------------------------------------------------------ rules

    [HttpGet("rules/kinds")]
    [Authorize(Policy = "Permission:compliance.rules.read")]
    public ActionResult<ApiResponse<IReadOnlyList<RuleKindDto>>> Kinds() { InternalOnly(); return Ok(rules.Kinds()); }

    [HttpGet("rules/sets")]
    [Authorize(Policy = "Permission:compliance.rules.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<RuleSetDto>>>> Sets(CancellationToken ct) { InternalOnly(); return Ok(await rules.ListAsync(ct)); }

    [HttpGet("rules/versions/{id:guid}")]
    [Authorize(Policy = "Permission:compliance.rules.read")]
    public async Task<ActionResult<ApiResponse<RuleVersionDto>>> Version(Guid id, CancellationToken ct) { InternalOnly(); return Ok(await rules.GetVersionAsync(id, ct)); }

    [HttpPost("rules/sets/{code}/versions")]
    [Authorize(Policy = "Permission:compliance.rules.manage")]
    public async Task<ActionResult<ApiResponse<RuleVersionDto>>> NewDraft(string code, CancellationToken ct)
    { InternalOnly(); return Ok(await rules.CreateDraftAsync(code.ToUpperInvariant(), access.Actor, ct)); }

    [HttpPut("rules/versions/{id:guid}")]
    [Authorize(Policy = "Permission:compliance.rules.manage")]
    public async Task<ActionResult<ApiResponse<RuleVersionDto>>> UpdateDraft(Guid id, [FromBody] UpdateDraftRequest body, CancellationToken ct)
    { InternalOnly(); return Ok(await rules.UpdateDraftAsync(id, body, access.Actor, ct)); }

    [HttpPost("rules/versions/{id:guid}/rules")]
    [Authorize(Policy = "Permission:compliance.rules.manage")]
    public async Task<ActionResult<ApiResponse<RuleDto>>> AddRule(Guid id, [FromBody] RuleInput body, CancellationToken ct)
    { InternalOnly(); return Ok(await rules.UpsertRuleAsync(id, null, body, access.Actor, ct)); }

    [HttpPut("rules/versions/{id:guid}/rules/{ruleId:guid}")]
    [Authorize(Policy = "Permission:compliance.rules.manage")]
    public async Task<ActionResult<ApiResponse<RuleDto>>> UpdateRule(Guid id, Guid ruleId, [FromBody] RuleInput body, CancellationToken ct)
    { InternalOnly(); return Ok(await rules.UpsertRuleAsync(id, ruleId, body, access.Actor, ct)); }

    [HttpDelete("rules/versions/{id:guid}/rules/{ruleId:guid}")]
    [Authorize(Policy = "Permission:compliance.rules.manage")]
    public async Task<ActionResult<ApiResponse<bool>>> DeleteRule(Guid id, Guid ruleId, CancellationToken ct)
    { InternalOnly(); await rules.DeleteRuleAsync(id, ruleId, access.Actor, ct); return Ok(true); }

    [HttpPost("rules/versions/{id:guid}/rules/{ruleId:guid}/verify")]
    [Authorize(Policy = "Permission:compliance.rules.manage")]
    public async Task<ActionResult<ApiResponse<RuleDto>>> VerifyRule(Guid id, Guid ruleId, [FromBody] ReasonRequest body, CancellationToken ct)
    { InternalOnly(); return Ok(await rules.VerifyRuleAsync(id, ruleId, body.Note ?? body.Reason, access.Actor, ct)); }

    [HttpPost("rules/versions/{id:guid}/publish")]
    [Authorize(Policy = "Permission:compliance.rules.publish")]
    public async Task<ActionResult<ApiResponse<RuleVersionDto>>> Publish(Guid id, CancellationToken ct)
    { InternalOnly(); return Ok(await rules.PublishAsync(id, access.Actor, ct)); }

    [HttpGet("rules/company-standards")]
    [Authorize(Policy = "Permission:compliance.rules.read")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<CompanyStandardDto>>>> CompanyStandards(CancellationToken ct)
    { InternalOnly(); return Ok(await rules.GetCompanyStandardsAsync(access.ActiveCompany, ct)); }

    [HttpPut("rules/company-standards")]
    [Authorize(Policy = "Permission:compliance.rules.manage")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<CompanyStandardDto>>>> SetCompanyStandards([FromBody] CompanyStandardsRequest body, CancellationToken ct)
    { InternalOnly(); return Ok(await rules.SetCompanyStandardsAsync(access.ActiveCompany, body.EnabledCodes, access.Actor, ct)); }

    // ------------------------------------------------------------------ auditor scopes

    [HttpGet("auditors/candidates")]
    [Authorize(Policy = "Permission:compliance.auditors.manage")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<AuditorCandidateDto>>>> Candidates(CancellationToken ct)
    { InternalOnly(); return Ok(await directory.ListAuditorsAsync(ct)); }

    [HttpGet("auditors/scopes")]
    [Authorize(Policy = "Permission:compliance.auditors.manage")]
    public async Task<ActionResult<ApiResponse<IReadOnlyList<AuditorScopeDto>>>> ListScopes([FromQuery] Guid? userId, CancellationToken ct)
    { InternalOnly(); return Ok(await scopes.ListAsync(access.ActiveCompany, userId, ct)); }

    [HttpPost("auditors/scopes")]
    [Authorize(Policy = "Permission:compliance.auditors.manage")]
    public async Task<ActionResult<ApiResponse<AuditorScopeDto>>> Grant([FromBody] GrantScopeRequest body, CancellationToken ct)
    {
        InternalOnly();
        body.CompanyId = access.ActiveCompany;
        if (!await directory.IsAuditorAsync(body.UserId, ct))
            throw new ComplianceRuleException("NOT_AUDITOR", "Scopes can only be granted to active users with the Buyer Auditor role.");
        return Ok(await scopes.GrantAsync(body, access.Actor, ct));
    }

    [HttpPost("auditors/scopes/{id:guid}/revoke")]
    [Authorize(Policy = "Permission:compliance.auditors.manage")]
    public async Task<ActionResult<ApiResponse<AuditorScopeDto>>> Revoke(Guid id, [FromBody] ReasonRequest body, CancellationToken ct)
    { InternalOnly(); return Ok(await scopes.RevokeAsync(id, body.Reason, access.Actor, ct)); }

    // ------------------------------------------------------------------ audit log

    [HttpGet("audit-log")]
    [Authorize(Policy = "Permission:compliance.auditlog.read")]
    public async Task<ActionResult<ApiResponse<AuditLogPage>>> AuditLog([FromQuery] string? action, [FromQuery] string? actor,
        [FromQuery] DateOnly? from, [FromQuery] DateOnly? to, [FromQuery] bool allCompanies = false, [FromQuery] int page = 1,
        [FromQuery] int pageSize = 50, CancellationToken ct = default)
    {
        InternalOnly();
        // Access denials without a company and rule changes (not company-bound) are only visible across companies.
        var company = allCompanies ? (Guid?)null : access.ActiveCompany;
        return Ok(await audit.QueryAsync(new AuditLogQuery(company, action, actor, from, to, page, pageSize), ct));
    }

    [HttpGet("audit-log/verify")]
    [Authorize(Policy = "Permission:compliance.auditlog.read")]
    public async Task<ActionResult<ApiResponse<AuditChainCheck>>> VerifyLog(CancellationToken ct) { InternalOnly(); return Ok(await audit.VerifyAsync(ct)); }

    /// <summary>Internal endpoints are never available to Buyer Auditors, whatever other roles they hold.</summary>
    private void InternalOnly()
    {
        if (access.IsBuyerAuditor) throw new UnauthorizedAccessException("This page is for internal compliance users only.");
    }
}
