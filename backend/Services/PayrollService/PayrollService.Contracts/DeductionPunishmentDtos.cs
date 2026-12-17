namespace PayrollService.Contracts;

/// <summary>Employee filters shared by the allowance bill, deduction and punishment lists.</summary>
/// <param name="EmployeeIds">Only these employees (the page resolves department/section/designation/line filters to ids through HR).</param>
/// <param name="Search">Employee ID or name (contains, case-insensitive).</param>
public sealed record PayrollEmployeeFilter(
    IReadOnlyList<Guid>? EmployeeIds = null,
    string? Search = null);

public sealed record AllowanceBillListQuery(
    Guid CompanyId,
    DateOnly? FromDate = null,
    DateOnly? ToDate = null,
    Guid? EmployeeId = null,
    string? AllowanceType = null,
    string? Status = null,
    PayrollEmployeeFilter? Employee = null);

public sealed record DeductionListQuery(
    Guid CompanyId,
    int? YearNo = null,
    int? MonthNo = null,
    Guid? EmployeeId = null,
    string? DeductionType = null,
    string? Status = null,
    PayrollEmployeeFilter? Employee = null);

/// <summary>Approve or reject many pending records at once.</summary>
public sealed record BulkReviewRequest(IReadOnlyList<Guid> Ids, bool Approve, string? Remarks);

public sealed record BulkReviewResult(int Done, int Skipped, IReadOnlyList<string> Messages);

public sealed record DeductionSummaryDto(string DeductionType, int Count, decimal Amount, decimal Quantity);

public sealed record DeductionListDto(IReadOnlyList<DeductionDto> Items, IReadOnlyList<DeductionSummaryDto> Summary);

public sealed record AllowanceBillListDto(IReadOnlyList<AllowanceBillDto> Items, int Pending, int Approved, int Rejected, decimal ApprovedAmount, decimal PendingAmount);

public sealed record PunishmentDto(
    Guid Id, Guid CompanyId, Guid EmployeeId, string PunishmentNo, DateOnly IncidentDate, string PunishmentType, string Reason,
    string? Details, decimal FineAmount, int? DeductYear, int? DeductMonth, DateOnly? SuspensionFrom, DateOnly? SuspensionTo,
    string Status, DateTime CreatedAt, DateTime? ReviewedAt, string? ReviewRemarks,
    string? EmployeeCode = null, string? EmployeeName = null, string? DepartmentName = null, string? SectionName = null,
    string? DesignationName = null, bool IsLocked = false);

public sealed record PunishmentRequest(
    Guid CompanyId, Guid EmployeeId, DateOnly IncidentDate, string PunishmentType, string Reason, string? Details,
    decimal FineAmount, int? DeductYear, int? DeductMonth, DateOnly? SuspensionFrom, DateOnly? SuspensionTo);

public sealed record PunishmentListQuery(
    Guid CompanyId,
    DateOnly? FromDate = null,
    DateOnly? ToDate = null,
    Guid? EmployeeId = null,
    string? PunishmentType = null,
    string? Status = null,
    PayrollEmployeeFilter? Employee = null);

public sealed record PunishmentListDto(IReadOnlyList<PunishmentDto> Items, int Pending, int Approved, int Rejected, decimal ApprovedFines);

public sealed record SalaryAdvanceListQuery(
    Guid CompanyId,
    string? Status = null,
    /// <summary>Advances given in this year (with Month: this month).</summary>
    int? Year = null,
    int? Month = null,
    /// <summary>Only advances that still have a balance to repay.</summary>
    bool OpenOnly = false,
    PayrollEmployeeFilter? Employee = null);

public sealed record SalaryAdvanceListDto(
    IReadOnlyList<SalaryAdvanceDto> Items,
    int Pending, int Active, int Closed, int Rejected,
    decimal TotalAdvanced, decimal TotalRepaid, decimal TotalBalance,
    /// <summary>Installments due in the current month across active advances.</summary>
    decimal DueThisMonth);

public sealed record SalaryAdvanceInstallmentDto(Guid Id, int YearNo, int MonthNo, decimal InstallmentAmount, decimal PaidAmount, string Status, bool IsLocked);

public sealed record UpdateSalaryAdvanceRequest(
    Guid CompanyId, decimal AdvanceAmount, DateOnly AdvanceDate, int DeductionStartMonth, int DeductionStartYear,
    decimal InstallmentAmount, string? Remarks);
