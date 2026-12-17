using AttendanceService.Application.Features.Attendance.Queries;
using Xunit;

namespace AttendanceService.Tests;

/// <summary>The payroll attendance summary counts only days inside the employment window.</summary>
public class EmploymentRangeTests
{
    [Fact]
    public void Whole_month_when_no_window()
    {
        var (start, end) = PayrollMonthlyAttendanceQueryHandlers.EmploymentRange(2026, 10, null, null);

        Assert.Equal(new DateTime(2026, 10, 1), start);
        Assert.Equal(new DateTime(2026, 11, 1), end);
    }

    [Fact]
    public void Joined_mid_month_starts_on_joining_day()
    {
        var (start, end) = PayrollMonthlyAttendanceQueryHandlers.EmploymentRange(2026, 10, new DateOnly(2026, 10, 10), null);

        Assert.Equal(new DateTime(2026, 10, 10), start);
        Assert.Equal(new DateTime(2026, 11, 1), end);
    }

    [Fact]
    public void Separated_mid_month_includes_last_working_day_only()
    {
        var (start, end) = PayrollMonthlyAttendanceQueryHandlers.EmploymentRange(2026, 10, null, new DateOnly(2026, 10, 15));

        Assert.Equal(new DateTime(2026, 10, 1), start);
        Assert.Equal(new DateTime(2026, 10, 16), end); // exclusive: the 15th is counted, the 16th is not
    }

    [Fact]
    public void Window_outside_the_month_never_widens_it()
    {
        var (start, end) = PayrollMonthlyAttendanceQueryHandlers.EmploymentRange(2026, 10, new DateOnly(2026, 9, 1), new DateOnly(2026, 12, 31));

        Assert.Equal(new DateTime(2026, 10, 1), start);
        Assert.Equal(new DateTime(2026, 11, 1), end);
    }
}
