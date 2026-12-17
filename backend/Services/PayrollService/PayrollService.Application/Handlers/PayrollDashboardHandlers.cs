using MediatR;
using PayrollService.Contracts;

namespace PayrollService.Application.Handlers;

/// <summary>One processed payroll month, totalled over employees who are active in HR today.</summary>
public sealed record PayrollDashboardMonthDto(
    int YearNo,
    int MonthNo,
    int Employees,
    decimal GrossSalary,
    decimal TotalEarnings,
    decimal OvertimeHours,
    decimal OvertimeAmount,
    decimal TotalDeduction,
    decimal NetSalary,
    int ApprovedEmployees,
    int PaidEmployees);

/// <summary>Payroll totals for the <paramref name="Months"/> months ending with <paramref name="ToYear"/>/<paramref name="ToMonth"/>.</summary>
public sealed record GetPayrollDashboardQuery(Guid CompanyId, int ToYear, int ToMonth, int Months)
    : IRequest<ApiResponse<IReadOnlyList<PayrollDashboardMonthDto>>>;

public sealed class PayrollDashboardHandlers(IPayrollDbContext db, IEmployeeServiceClient employeeServiceClient) :
    IRequestHandler<GetPayrollDashboardQuery, ApiResponse<IReadOnlyList<PayrollDashboardMonthDto>>>
{
    public async Task<ApiResponse<IReadOnlyList<PayrollDashboardMonthDto>>> Handle(
        GetPayrollDashboardQuery query,
        CancellationToken cancellationToken)
    {
        var months = Math.Clamp(query.Months, 1, 36);
        var to = new DateOnly(query.ToYear, query.ToMonth, 1);
        var from = to.AddMonths(-(months - 1));
        var fromKey = from.Year * 100 + from.Month;
        var toKey = to.Year * 100 + to.Month;

        var active = await employeeServiceClient.GetActiveEmployeesAsync(query.CompanyId, cancellationToken);
        var activeIds = active.Where(e => e.IsActive).Select(e => e.EmployeeId).Distinct().ToList();

        var totals = activeIds.Count == 0
            ? []
            : db.EmployeePayrolls
                .Where(p => p.CompanyId == query.CompanyId
                    && p.YearNo * 100 + p.MonthNo >= fromKey
                    && p.YearNo * 100 + p.MonthNo <= toKey
                    && activeIds.Contains(p.EmployeeId))
                .GroupBy(p => new { p.YearNo, p.MonthNo })
                .Select(g => new
                {
                    g.Key.YearNo,
                    g.Key.MonthNo,
                    Employees = g.Count(),
                    Gross = g.Sum(p => p.GrossSalary),
                    Earnings = g.Sum(p => p.TotalEarnings),
                    OtHours = g.Sum(p => p.OvertimeHours),
                    OtAmount = g.Sum(p => p.OvertimeAmount),
                    Deduction = g.Sum(p => p.TotalDeduction),
                    Net = g.Sum(p => p.NetSalary),
                    Approved = g.Sum(p => p.Status == "Approved" || p.Status == "Paid" ? 1 : 0),
                    Paid = g.Sum(p => p.Status == "Paid" ? 1 : 0),
                })
                .ToList()
                .ToDictionary(x => x.YearNo * 100 + x.MonthNo);

        // One row per month in the window, so charts keep empty months in place.
        var rows = Enumerable.Range(0, months)
            .Select(i => from.AddMonths(i))
            .Select(m => totals.TryGetValue(m.Year * 100 + m.Month, out var t)
                ? new PayrollDashboardMonthDto(m.Year, m.Month, t.Employees, t.Gross, t.Earnings, t.OtHours, t.OtAmount, t.Deduction, t.Net, t.Approved, t.Paid)
                : new PayrollDashboardMonthDto(m.Year, m.Month, 0, 0, 0, 0, 0, 0, 0, 0, 0))
            .ToList();

        return ApiResponse<IReadOnlyList<PayrollDashboardMonthDto>>.Ok(rows);
    }
}
