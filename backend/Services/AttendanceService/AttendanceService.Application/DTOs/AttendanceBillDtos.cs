namespace AttendanceService.Application.DTOs;

public sealed record BillSummaryDto(decimal TotalAmount, int TotalEmployees, int TotalRecords);

public sealed record BillDto(
    int Id,
    int EmployeeCard,
    string EmployeeId,
    string EmployeeName,
    string Department,
    string Designation,
    string Date,
    decimal Amount,
    string Status,
    string CreatedAt,
    string ShiftName,
    string CompanyName,
    string? InTime,
    string? OutTime,
    int? TiffinCount);

/// <param name="PayMode">Daily: paid from this sheet. Salary: the month's bills are added to salary by payroll.</param>
public sealed record BillResponseDto(BillSummaryDto Summary, IReadOnlyList<BillDto> Records, string PayMode = "Daily");

/// <summary>One employee's bills of one type in a month.</summary>
public sealed record BillMonthlyTotalDto(Guid EmployeeId, string BillType, int Days, decimal Amount);

/// <param name="ProcessedTypes">Bill types with at least one bill in the month.</param>
public sealed record BillMonthlyTotalsDto(IReadOnlyList<BillMonthlyTotalDto> Totals, IReadOnlyList<string> ProcessedTypes);

public sealed record ProcessBillsRequest(
    Guid CompanyId,
    DateTime FromDate,
    DateTime ToDate,
    Guid? DepartmentId = null,
    string? EmployeeType = null,
    string? SearchTerm = null);

public sealed record DeleteMultipleBillsRequest(IReadOnlyList<int> Ids);
