namespace AttendanceService.Domain.Entities;

/// <summary>
/// One processing of a bill sheet (type and date range). Payroll uses it to tell "processed, no bills" from
/// "never processed".
/// </summary>
public sealed class AttendanceBillSheetRun
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CompanyId { get; set; }
    public string BillType { get; set; } = string.Empty;
    public DateTime FromDate { get; set; }
    public DateTime ToDate { get; set; }
    /// <summary>Bills created by this run.</summary>
    public int Created { get; set; }
    public DateTime ProcessedAt { get; set; }
}
