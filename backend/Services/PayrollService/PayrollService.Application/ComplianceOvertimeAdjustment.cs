using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application;

/// <summary>
/// Read-time view of an employee's payroll for a Compliance viewer: daily OT capped at the Compliance
/// limit (2 hours) like the Job Card. The stored payroll row is never modified.
/// </summary>
public sealed record PayrollComplianceAdjustment(
    decimal OvertimeHours,
    decimal OvertimeAmount,
    decimal TotalEarnings,
    decimal NetSalary,
    decimal OvertimeAmountReduction);

public static class ComplianceOvertimeAdjustment
{
    /// <summary>
    /// Recalculates OT pay from the capped hours at the stored OT rate and reduces Total Earnings,
    /// Net Payable (and the Overtime earning line) by the difference. Total Deduction is unchanged.
    /// Returns null when there is nothing to cap (not Compliance, no capped source, or no excess).
    /// </summary>
    public static PayrollComplianceAdjustment? For(EmployeePayroll payroll, int? complianceOvertimeHours)
    {
        if (complianceOvertimeHours is not { } cappedHours)
        {
            return null;
        }

        var capped = Math.Max(0, cappedHours);
        if (payroll.OvertimeHours <= 0 || payroll.OvertimeHours <= capped)
        {
            return null;
        }

        // Same rounding as OvertimeCalculationService: rate is stored rounded, amount rounded to 2 decimals.
        var cappedAmount = decimal.Round(capped * payroll.OvertimeRate, 2, MidpointRounding.AwayFromZero);
        // Never increase pay at read time; only remove the OT above the cap.
        var reduction = Math.Max(0m, payroll.OvertimeAmount - cappedAmount);
        return new PayrollComplianceAdjustment(
            capped,
            payroll.OvertimeAmount - reduction,
            payroll.TotalEarnings - reduction,
            payroll.NetSalary - reduction,
            reduction);
    }

    /// <summary>Attendance window for the employee's employment inside the month (null = full month).</summary>
    public static AttendanceWindowRequest AttendanceWindow(
        EmployeePayroll payroll,
        EmployeeSnapshot? employee,
        int year,
        int month)
    {
        var monthStart = new DateOnly(year, month, 1);
        var monthEnd = monthStart.AddMonths(1).AddDays(-1);
        DateOnly? from = payroll.EmploymentStartDate;
        DateOnly? to = payroll.EmploymentEndDate;
        if (employee is not null)
        {
            if (from is null)
            {
                from = employee.JoinDate == default ? null : employee.JoinDate;
            }

            to ??= employee.SeparationDate;
        }

        if (from is { } f && f < monthStart)
        {
            from = monthStart;
        }

        if (to is { } t && t > monthEnd)
        {
            to = monthEnd;
        }

        return new AttendanceWindowRequest(payroll.EmployeeId, from, to);
    }

    /// <summary>
    /// Loads the Compliance-capped OT hours from Attendance for the given payroll rows in one bulk call
    /// and returns adjustments keyed by employee for rows whose OT exceeds the cap.
    /// </summary>
    public static async Task<IReadOnlyDictionary<Guid, PayrollComplianceAdjustment>> ResolveAsync(
        IAttendanceServiceClient attendanceClient,
        Guid companyId,
        int year,
        int month,
        IReadOnlyList<EmployeePayroll> payrolls,
        IReadOnlyDictionary<Guid, EmployeeSnapshot>? employeeMap,
        CancellationToken cancellationToken)
    {
        var result = new Dictionary<Guid, PayrollComplianceAdjustment>();
        if (payrolls.Count == 0)
        {
            return result;
        }

        var windows = payrolls
            .Select(p => AttendanceWindow(p, employeeMap?.GetValueOrDefault(p.EmployeeId), year, month))
            .ToList();
        var summaries = await attendanceClient.GetApprovedMonthlySummariesAsync(
            companyId, year, month, windows, cancellationToken);
        foreach (var payroll in payrolls)
        {
            if (summaries.TryGetValue(payroll.EmployeeId, out var summary) &&
                For(payroll, summary.ComplianceOvertimeHours) is { } adjustment)
            {
                result[payroll.EmployeeId] = adjustment;
            }
        }

        return result;
    }

    public static SalarySheetRowDto Apply(SalarySheetRowDto row, PayrollComplianceAdjustment? adjustment) =>
        adjustment is null
            ? row
            : row with
            {
                OvertimeHours = adjustment.OvertimeHours,
                OvertimeAmount = adjustment.OvertimeAmount,
                TotalEarnings = adjustment.TotalEarnings,
                NetSalary = adjustment.NetSalary,
            };

    public static EmployeePayrollDto Apply(EmployeePayrollDto dto, PayrollComplianceAdjustment? adjustment)
    {
        if (adjustment is null)
        {
            return dto;
        }

        // Reduce the Overtime earning line(s) by the same amount as Total Earnings, never below zero.
        var remaining = adjustment.OvertimeAmountReduction;
        var earnings = dto.Earnings.Select(e =>
        {
            if (remaining <= 0 ||
                !string.Equals(e.EarningCode, "Overtime", StringComparison.OrdinalIgnoreCase))
            {
                return e;
            }

            var applied = Math.Min(Math.Max(0m, e.Amount), remaining);
            remaining -= applied;
            return e with { Amount = e.Amount - applied };
        }).ToList();

        return dto with
        {
            OvertimeHours = adjustment.OvertimeHours,
            OvertimeAmount = adjustment.OvertimeAmount,
            TotalEarnings = adjustment.TotalEarnings,
            NetSalary = adjustment.NetSalary,
            Earnings = earnings,
        };
    }
}
