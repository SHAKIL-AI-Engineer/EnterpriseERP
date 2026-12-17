namespace PayrollService.Application;

public sealed record PayrollCalculationSettings(
    bool UseApprovedAttendanceOnly,
    bool AllowAbsentDeduction,
    bool AllowLateDeduction,
    bool AllowOvertime,
    string OvertimeCalculationType,
    decimal OvertimeMultiplier,
    decimal OvertimeDivisor,
    string MonthDayCalculationType,
    int? FixedMonthDays,
    bool AllowTiffinBill,
    bool AllowNightBill,
    bool AllowAttendanceBonus,
    bool AllowEarnLeaveEncashment,
    decimal? FixedOvertimeRate = null,
    string AbsentDeductionBase = "Basic",
    string AbsentDayDivisor = "FixedDays",
    int? FixedAbsentDays = 30,
    string? PolicyCode = null,
    /// <summary>
    /// Joiners and leavers are paid gross / calendar days of the month x days employed (Bangladesh Labour Act:
    /// wages in proportion to the period worked). On for Full Compliance policies; otherwise the policy's month days.
    /// </summary>
    bool ProratePartialMonthByCalendarDays = false);
