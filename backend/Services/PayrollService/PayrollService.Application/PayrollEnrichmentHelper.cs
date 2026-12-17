using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application;

public static class PayrollEnrichmentHelper
{
    public static bool MatchesEmployeeFilter(
        EmployeeSnapshot? employee,
        int? departmentId,
        int? sectionId,
        int? designationId,
        int? lineId,
        string? searchTerm)
    {
        if (employee is null)
        {
            return departmentId is null && sectionId is null && designationId is null && lineId is null
                && string.IsNullOrWhiteSpace(searchTerm);
        }

        if (departmentId.HasValue && employee.DepartmentId != departmentId)
        {
            return false;
        }

        if (sectionId.HasValue && employee.SectionId != sectionId)
        {
            return false;
        }

        if (designationId.HasValue && employee.DesignationId != designationId)
        {
            return false;
        }

        if (lineId.HasValue && employee.LineId != lineId)
        {
            return false;
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var needle = searchTerm.Trim();
            var haystack = $"{employee.EmployeeCode} {employee.EmployeeName}".ToLowerInvariant();
            if (!haystack.Contains(needle.ToLowerInvariant()))
            {
                return false;
            }
        }

        return true;
    }

    public static SalarySheetRowDto ToSalarySheetRow(
        EmployeePayroll payroll,
        EmployeeSnapshot? employee,
        IReadOnlyCollection<PayrollEarning>? earnings = null) =>
        WithEarned(ToSalarySheetRowCore(payroll, employee), payroll, earnings);

    /// <summary>
    /// Adds the amounts actually paid for the days employed (the payslip's earnings lines), so a joiner or leaver's
    /// payslip lists what they earned, not the monthly rates, and its lines add up to Total Earnings.
    /// </summary>
    private static SalarySheetRowDto WithEarned(SalarySheetRowDto row, EmployeePayroll payroll, IReadOnlyCollection<PayrollEarning>? earnings)
    {
        var periodDays = payroll.YearNo is >= 1 and <= 9999 && payroll.MonthNo is >= 1 and <= 12
            ? DateTime.DaysInMonth(payroll.YearNo, payroll.MonthNo)
            : 0;
        row = row with
        {
            PeriodCalendarDays = periodDays,
            PayableCalendarDays = payroll.PayableCalendarDays,
            EmploymentStartDate = payroll.EmploymentStartDate,
            EmploymentEndDate = payroll.EmploymentEndDate,
        };
        if (earnings is null || earnings.Count == 0)
        {
            return row;
        }

        // Zero lines are not stored, so a missing code means nothing was paid for it.
        decimal Line(string code) => earnings.Where(e => e.EarningCode == code).Sum(e => e.Amount);
        return row with
        {
            EarnedBasic = Line("Basic"),
            EarnedHouseRent = Line("HouseRent"),
            EarnedMedical = Line("Medical"),
            EarnedFood = Line("Food"),
            EarnedConveyance = Line("Conveyance"),
        };
    }

    private static SalarySheetRowDto ToSalarySheetRowCore(EmployeePayroll payroll, EmployeeSnapshot? employee) => new(
        payroll.EmployeeId,
        employee?.EmployeeCode,
        employee?.EmployeeName,
        employee?.DepartmentName,
        employee?.DesignationName,
        payroll.GrossSalary,
        payroll.BasicSalary,
        payroll.TotalDays,
        payroll.PresentDays,
        payroll.AbsentDays,
        payroll.OvertimeHours,
        payroll.OvertimeAmount,
        payroll.TotalEarnings,
        payroll.TotalDeduction,
        payroll.NetSalary,
        payroll.Status,
        SectionName: employee?.SectionName,
        LineName: employee?.LineName,
        JoinDate: employee is null || employee.JoinDate == default ? null : employee.JoinDate,
        BankName: employee?.BankName,
        BankAccountNo: employee?.BankAccountNo,
        HouseRent: payroll.HouseRent,
        MedicalAllowance: payroll.MedicalAllowance,
        FoodAllowance: payroll.FoodAllowance,
        ConveyanceAllowance: payroll.ConveyanceAllowance,
        WorkingDays: payroll.WorkingDays,
        LeaveDays: payroll.LeaveDays,
        LateDays: payroll.LateDays,
        HolidayPresentDays: payroll.HolidayPresentDays,
        WeeklyOffPresentDays: payroll.WeeklyOffPresentDays,
        OvertimeRate: payroll.OvertimeRate,
        TiffinBillAmount: payroll.TiffinBillAmount,
        NightBillAmount: payroll.NightBillAmount,
        HolidayBillAmount: payroll.HolidayBillAmount,
        AttendanceBonusAmount: payroll.AttendanceBonusAmount,
        FestivalBonusAmount: payroll.FestivalBonusAmount,
        EarnLeaveEncashmentAmount: payroll.EarnLeaveEncashmentAmount,
        AbsentDeduction: payroll.AbsentDeduction,
        LateDeduction: payroll.LateDeduction,
        AdvanceDeduction: payroll.AdvanceDeduction,
        LoanDeduction: payroll.LoanDeduction,
        TaxDeduction: payroll.TaxDeduction,
        ProvidentFundDeduction: payroll.ProvidentFundDeduction,
        OtherDeduction: payroll.OtherDeduction);

    public static IReadOnlyList<SummaryGroupDto> GroupBy(
        IEnumerable<(EmployeePayroll Payroll, EmployeeSnapshot? Employee)> rows,
        Func<EmployeeSnapshot?, string?> groupSelector) =>
        rows
            .GroupBy(x => groupSelector(x.Employee) ?? "Unassigned")
            .Select(g => new SummaryGroupDto(
                g.Key,
                g.Sum(x => x.Payroll.GrossSalary),
                g.Sum(x => x.Payroll.OvertimeAmount),
                g.Sum(x => x.Payroll.TotalDeduction),
                g.Sum(x => x.Payroll.NetSalary),
                g.Count()))
            .OrderBy(x => x.Name)
            .ToList();
}
