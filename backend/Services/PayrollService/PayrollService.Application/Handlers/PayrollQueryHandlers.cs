using MediatR;
using Microsoft.EntityFrameworkCore;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application.Handlers;

public sealed class PayrollQueryHandlers(
    IPayrollDbContext db,
    IEmployeeServiceClient employeeServiceClient,
    IAttendanceServiceClient attendanceServiceClient) :
    IRequestHandler<GetEmployeePayrollQuery, ApiResponse<IReadOnlyList<EmployeePayrollDto>>>,
    IRequestHandler<GetSalarySheetQuery, ApiResponse<IReadOnlyList<SalarySheetRowDto>>>,
    IRequestHandler<GetPayslipQuery, ApiResponse<PayslipDto>>,
    IRequestHandler<GetBankSheetQuery, ApiResponse<IReadOnlyList<BankSheetRowDto>>>,
    IRequestHandler<GetPayrollSummaryQuery, ApiResponse<PayrollSummaryDto>>,
    IRequestHandler<GetPayrollSummaryBreakdownQuery, ApiResponse<PayrollSummaryBreakdownDto>>,
    IRequestHandler<GeneratePayslipCommand, ApiResponse<PayslipDto>>
{
    public async Task<ApiResponse<IReadOnlyList<EmployeePayrollDto>>> Handle(
        GetEmployeePayrollQuery query,
        CancellationToken cancellationToken)
    {
        var employeeMap = await PayrollPeriodEmployees.LoadAsync(employeeServiceClient, query.CompanyId, query.YearNo, query.MonthNo, cancellationToken);
        // Period roster: includes employees who left during the month.

        var payrolls = db.EmployeePayrolls
            .Where(x => x.CompanyId == query.CompanyId && x.YearNo == query.YearNo && x.MonthNo == query.MonthNo &&
                        (!query.EmployeeId.HasValue || x.EmployeeId == query.EmployeeId))
            .ToList()
            .Where(x =>
            {
                employeeMap.TryGetValue(x.EmployeeId, out var employee);
                if (!string.IsNullOrWhiteSpace(query.Status) &&
                    !string.Equals(x.Status, query.Status, StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }

                return PayrollEnrichmentHelper.MatchesEmployeeFilter(
                    employee,
                    query.DepartmentId,
                    query.SectionId,
                    query.DesignationId,
                    query.LineId,
                    query.SearchTerm);
            })
            .ToList();

        var adjustments = await ResolveAdjustmentsAsync(
            query.IsCompliance, query.CompanyId, query.YearNo, query.MonthNo, payrolls, employeeMap, cancellationToken);

        var rows = payrolls
            .Select(x => ToPayrollDto(x, adjustments.GetValueOrDefault(x.EmployeeId)))
            .ToList();

        return ApiResponse<IReadOnlyList<EmployeePayrollDto>>.Ok(rows);
    }

    public async Task<ApiResponse<IReadOnlyList<SalarySheetRowDto>>> Handle(
        GetSalarySheetQuery query,
        CancellationToken cancellationToken)
    {
        var employeeMap = await PayrollPeriodEmployees.LoadAsync(employeeServiceClient, query.CompanyId, query.YearNo, query.MonthNo, cancellationToken);
        // Period roster: includes employees who left during the month.

        var result = db.EmployeePayrolls
            .Where(x => x.CompanyId == query.CompanyId && x.YearNo == query.YearNo && x.MonthNo == query.MonthNo)
            .OrderBy(x => x.EmployeeId)
            .ToList()
            .Where(x =>
            {
                employeeMap.TryGetValue(x.EmployeeId, out var employee);
                if (!string.IsNullOrWhiteSpace(query.Status) &&
                    !string.Equals(x.Status, query.Status, StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }

                return PayrollEnrichmentHelper.MatchesEmployeeFilter(
                    employee,
                    query.DepartmentId,
                    query.SectionId,
                    query.DesignationId,
                    query.LineId,
                    query.SearchTerm);
            })
            .ToList();

        var adjustments = await ResolveAdjustmentsAsync(
            query.IsCompliance, query.CompanyId, query.YearNo, query.MonthNo, result, employeeMap, cancellationToken);

        // Earnings lines for the listed payslips in one query, indexed by payslip.
        var payrollIds = result.Select(x => x.Id).ToList();
        var earnings = db.PayrollEarnings
            .Where(e => payrollIds.Contains(e.EmployeePayrollId))
            .ToList()
            .GroupBy(e => e.EmployeePayrollId)
            .ToDictionary(g => g.Key, g => (IReadOnlyCollection<PayrollEarning>)g.ToList());

        var rows = result
            .Select(x =>
            {
                employeeMap.TryGetValue(x.EmployeeId, out var employee);
                var row = PayrollEnrichmentHelper.ToSalarySheetRow(x, employee, earnings.GetValueOrDefault(x.Id));
                return ComplianceOvertimeAdjustment.Apply(row, adjustments.GetValueOrDefault(x.EmployeeId));
            })
            .ToList();

        return ApiResponse<IReadOnlyList<SalarySheetRowDto>>.Ok(rows);
    }

    public Task<ApiResponse<PayslipDto>> Handle(GetPayslipQuery query, CancellationToken cancellationToken) =>
        GetPayslipAsync(query.CompanyId, query.YearNo, query.MonthNo, query.EmployeeId, query.IsCompliance, cancellationToken);

    public Task<ApiResponse<PayslipDto>> Handle(GeneratePayslipCommand command, CancellationToken cancellationToken) =>
        GetPayslipAsync(command.CompanyId, command.YearNo, command.MonthNo, command.EmployeeId, false, cancellationToken);

    public async Task<ApiResponse<IReadOnlyList<BankSheetRowDto>>> Handle(
        GetBankSheetQuery query,
        CancellationToken cancellationToken)
    {
        var employeeMap = await PayrollPeriodEmployees.LoadAsync(employeeServiceClient, query.CompanyId, query.YearNo, query.MonthNo, cancellationToken);
        var result = db.EmployeePayrolls
            .Where(x => x.CompanyId == query.CompanyId && x.YearNo == query.YearNo && x.MonthNo == query.MonthNo)
            .ToList()
            .Select(x =>
            {
                var employee = employeeMap.GetValueOrDefault(x.EmployeeId);
                return new BankSheetRowDto(
                    x.EmployeeId,
                    employee?.BankAccountNo ?? string.Empty,
                    employee?.BankName ?? string.Empty,
                    x.NetSalary);
            })
            .ToList();
        return ApiResponse<IReadOnlyList<BankSheetRowDto>>.Ok(result);
    }

    public Task<ApiResponse<PayrollSummaryDto>> Handle(GetPayrollSummaryQuery query, CancellationToken cancellationToken)
    {
        var rows = db.EmployeePayrolls
            .Where(x => x.CompanyId == query.CompanyId && x.YearNo == query.YearNo && x.MonthNo == query.MonthNo)
            .ToList();
        var summary = new PayrollSummaryDto(
            query.CompanyId,
            query.YearNo,
            query.MonthNo,
            rows.Count,
            rows.Sum(x => x.GrossSalary),
            rows.Sum(x => x.TotalEarnings),
            rows.Sum(x => x.TotalDeduction),
            rows.Sum(x => x.NetSalary),
            rows.Count > 0 ? "Processed" : "Open");
        return Task.FromResult(ApiResponse<PayrollSummaryDto>.Ok(summary));
    }

    public async Task<ApiResponse<PayrollSummaryBreakdownDto>> Handle(
        GetPayrollSummaryBreakdownQuery query,
        CancellationToken cancellationToken)
    {
        var employeeMap = await PayrollPeriodEmployees.LoadAsync(employeeServiceClient, query.CompanyId, query.YearNo, query.MonthNo, cancellationToken);
        // Period roster: includes employees who left during the month.
        var payrollRows = db.EmployeePayrolls
            .Where(x => x.CompanyId == query.CompanyId && x.YearNo == query.YearNo && x.MonthNo == query.MonthNo)
            .ToList();
        var joined = payrollRows
            .Select(p =>
            {
                employeeMap.TryGetValue(p.EmployeeId, out var employee);
                return (Payroll: p, Employee: employee);
            })
            .ToList();

        var summary = new PayrollSummaryDto(
            query.CompanyId,
            query.YearNo,
            query.MonthNo,
            payrollRows.Count,
            payrollRows.Sum(x => x.GrossSalary),
            payrollRows.Sum(x => x.TotalEarnings),
            payrollRows.Sum(x => x.TotalDeduction),
            payrollRows.Sum(x => x.NetSalary),
            payrollRows.Count > 0 ? "Processed" : "Open");

        var breakdown = new PayrollSummaryBreakdownDto(
            summary,
            PayrollEnrichmentHelper.GroupBy(joined, e => e?.DepartmentName),
            PayrollEnrichmentHelper.GroupBy(joined, e => e?.SectionName),
            PayrollEnrichmentHelper.GroupBy(joined, e => e?.LineName),
            PayrollEnrichmentHelper.GroupBy(joined, e => e?.DesignationName));

        return ApiResponse<PayrollSummaryBreakdownDto>.Ok(breakdown);
    }

    private async Task<IReadOnlyDictionary<Guid, PayrollComplianceAdjustment>> ResolveAdjustmentsAsync(
        bool isCompliance,
        Guid companyId,
        int yearNo,
        int monthNo,
        IReadOnlyList<EmployeePayroll> payrolls,
        IReadOnlyDictionary<Guid, EmployeeSnapshot> employeeMap,
        CancellationToken cancellationToken) =>
        isCompliance
            ? await ComplianceOvertimeAdjustment.ResolveAsync(
                attendanceServiceClient, companyId, yearNo, monthNo, payrolls, employeeMap, cancellationToken)
            : new Dictionary<Guid, PayrollComplianceAdjustment>();

    private async Task<ApiResponse<PayslipDto>> GetPayslipAsync(
        Guid companyId,
        int yearNo,
        int monthNo,
        Guid employeeId,
        bool isCompliance,
        CancellationToken cancellationToken)
    {
        var payroll = await db.EmployeePayrolls.FirstOrDefaultAsync(x =>
            x.CompanyId == companyId && x.YearNo == yearNo && x.MonthNo == monthNo && x.EmployeeId == employeeId,
            cancellationToken);
        if (payroll is null)
        {
            return ApiResponse<PayslipDto>.Fail("Payslip not found.");
        }

        var rows = db.EmployeePayrolls
            .Where(x => x.CompanyId == companyId && x.YearNo == yearNo && x.MonthNo == monthNo)
            .ToList();

        IReadOnlyDictionary<Guid, PayrollComplianceAdjustment> adjustments = new Dictionary<Guid, PayrollComplianceAdjustment>();
        if (isCompliance)
        {
            var employeeMap = await PayrollPeriodEmployees.LoadAsync(employeeServiceClient, companyId, yearNo, monthNo, cancellationToken);
            adjustments = await ComplianceOvertimeAdjustment.ResolveAsync(
                attendanceServiceClient, companyId, yearNo, monthNo, rows, employeeMap, cancellationToken);
        }

        decimal AdjustedEarnings(EmployeePayroll p) =>
            adjustments.TryGetValue(p.EmployeeId, out var a) ? a.TotalEarnings : p.TotalEarnings;
        decimal AdjustedNet(EmployeePayroll p) =>
            adjustments.TryGetValue(p.EmployeeId, out var a) ? a.NetSalary : p.NetSalary;

        var summary = new PayrollSummaryDto(
            companyId,
            yearNo,
            monthNo,
            rows.Count,
            rows.Sum(x => x.GrossSalary),
            rows.Sum(AdjustedEarnings),
            rows.Sum(x => x.TotalDeduction),
            rows.Sum(AdjustedNet),
            "Processed");
        return ApiResponse<PayslipDto>.Ok(new PayslipDto(
            ToPayrollDto(payroll, adjustments.GetValueOrDefault(payroll.EmployeeId)), summary));
    }

    private EmployeePayrollDto ToPayrollDto(EmployeePayroll payroll, PayrollComplianceAdjustment? adjustment = null)
    {
        var earnings = db.PayrollEarnings.Where(x => x.EmployeePayrollId == payroll.Id).ToList();
        var deductions = db.PayrollDeductions.Where(x => x.EmployeePayrollId == payroll.Id).ToList();
        return ComplianceOvertimeAdjustment.Apply(payroll.ToDto(earnings, deductions), adjustment);
    }
}
