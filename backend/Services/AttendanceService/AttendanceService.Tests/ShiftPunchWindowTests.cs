using AttendanceService.Application.Common;
using Xunit;

namespace AttendanceService.Tests;

public class ShiftPunchWindowTests
{
    // 08:00 shift: window 07:00 .. next day 06:59:59 (24h − 1s), both ends included.
    private static readonly DateTime WindowStart = new(2026, 10, 8, 7, 0, 0);
    private static readonly DateTime WindowEnd = WindowStart + ShiftPunchWindow.Duration;

    [Fact]
    public void Window_end_is_last_second_before_next_window()
    {
        Assert.Equal(new DateTime(2026, 10, 9, 6, 59, 59), WindowEnd);
    }

    [Theory]
    [InlineData(2026, 10, 8, 7, 0, 0, true)]     // first second
    [InlineData(2026, 10, 9, 6, 59, 59, true)]   // last second: punch selected AND its device log replaced
    [InlineData(2026, 10, 8, 6, 59, 59, false)]  // before the window
    [InlineData(2026, 10, 9, 7, 0, 0, false)]    // belongs to the next day's window
    public void Contains_includes_both_ends(int y, int mo, int d, int h, int mi, int s, bool expected)
    {
        Assert.Equal(expected, ShiftPunchWindow.Contains(WindowStart, WindowEnd, new DateTime(y, mo, d, h, mi, s)));
    }
}
