using AttendanceService.Application.DTOs;
using AttendanceService.Application.Features.Attendance;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using Xunit;

namespace AttendanceService.Tests;

public class AttendanceReportHelperTests
{
    private static DailyAttendance Row(DateTime? inTime, DateTime? outTime, string? remarks = null) =>
        new()
        {
            Id = Guid.NewGuid(),
            CompanyId = Guid.NewGuid(),
            EmployeeId = Guid.NewGuid(),
            AttendanceDate = new DateTime(2026, 5, 27),
            Status = AttendanceStatus.Present,
            InTime = inTime,
            OutTime = outTime,
            Remarks = remarks,
        };

    [Fact]
    public void IsMissingEntry_InNullOutSet_Included()
    {
        var row = Row(null, new DateTime(2026, 5, 27, 18, 0, 0));
        Assert.True(AttendanceReportHelper.IsMissingEntry(row));
        Assert.Equal("InTime", AttendanceReportHelper.ResolveMissingType(row));
    }

    [Fact]
    public void IsMissingEntry_InSetOutNull_Included()
    {
        var row = Row(new DateTime(2026, 5, 27, 9, 0, 0), null);
        Assert.True(AttendanceReportHelper.IsMissingEntry(row));
        Assert.Equal("OutTime", AttendanceReportHelper.ResolveMissingType(row));
    }

    [Fact]
    public void IsMissingEntry_BothNull_Excluded()
    {
        var row = Row(null, null);
        Assert.False(AttendanceReportHelper.IsMissingEntry(row));
        Assert.Equal("Both", AttendanceReportHelper.ResolveMissingType(row));
    }

    [Fact]
    public void IsMissingEntry_BothSet_Excluded()
    {
        var row = Row(
            new DateTime(2026, 5, 27, 9, 0, 0),
            new DateTime(2026, 5, 27, 18, 0, 0));
        Assert.False(AttendanceReportHelper.IsMissingEntry(row));
        Assert.Equal("None", AttendanceReportHelper.ResolveMissingType(row));
    }

    [Fact]
    public void IsMissingEntry_BothSetWithPunchNotRecordedRemarks_Excluded()
    {
        var row = Row(
            new DateTime(2026, 5, 27, 9, 0, 0),
            new DateTime(2026, 5, 27, 18, 0, 0),
            "punch not recorded");
        Assert.False(AttendanceReportHelper.IsMissingEntry(row));
    }

    [Theory]
    [InlineData(AttendanceStatus.Present, "present", true)]
    [InlineData(AttendanceStatus.Late, "late", true)]
    [InlineData(AttendanceStatus.Absent, "present", false)]
    [InlineData(AttendanceStatus.Leave, "leave", true)]
    [InlineData(AttendanceStatus.Present, "all", true)]
    [InlineData(AttendanceStatus.Present, null, true)]
    public void MatchesAttendanceStatusFilter_respects_status(AttendanceStatus status, string? filter, bool expected)
    {
        Assert.Equal(expected, AttendanceReportHelper.MatchesAttendanceStatusFilter(status, filter));
    }

    private static (DailyAttendance Row, IReadOnlyDictionary<Guid, ShiftDto> Shifts) ComplianceRow(
        DateTime? outTime,
        int overtimeMinutes,
        bool isOtEnabled = true)
    {
        var day = new DateTime(2026, 5, 27);
        var shift = new ShiftDto(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "General",
            "Day",
            day.AddHours(9).TimeOfDay,
            day.AddHours(17).TimeOfDay,
            IsCrossDay: false,
            IsGeneralDuty: false,
            IsDefault: true,
            IsActive: true);
        var row = Row(day.AddHours(9), outTime);
        row.ShiftId = shift.Id;
        row.ShiftName = shift.ShiftName;
        row.OvertimeMinutes = overtimeMinutes;
        return (row, new Dictionary<Guid, ShiftDto> { [shift.Id] = shift });
    }

    [Theory]
    [InlineData(20, 0, 19, 0)]
    [InlineData(20, 7, 19, 7)]
    [InlineData(22, 12, 19, 12)]
    public void ResolveDisplayOutTime_WhenComplianceOtAboveTwoHours_CapsHourAndKeepsMinutes(
        int outHour,
        int outMinute,
        int expectedHour,
        int expectedMinute)
    {
        var day = new DateTime(2026, 5, 27);
        var (row, shifts) = ComplianceRow(day.AddHours(outHour).AddMinutes(outMinute), overtimeMinutes: 300);

        var result = AttendanceReportHelper.ResolveDisplayOutTime(row, isOtEnabled: true, shifts);

        Assert.Equal(day.AddHours(expectedHour).AddMinutes(expectedMinute), result);
    }

    [Fact]
    public void ResolveDisplayOutTime_WhenComputedOtIsTwoHours_LeavesOutTimeUnchanged()
    {
        var day = new DateTime(2026, 5, 27);
        var actualOut = day.AddHours(19).AddMinutes(30);
        var (row, shifts) = ComplianceRow(actualOut, overtimeMinutes: 150);

        var result = AttendanceReportHelper.ResolveDisplayOutTime(row, isOtEnabled: true, shifts);

        Assert.Equal(actualOut, result);
    }

    [Fact]
    public void ResolveDisplayOutTime_WhenOtDisabled_LeavesOutTimeUnchanged()
    {
        var day = new DateTime(2026, 5, 27);
        var actualOut = day.AddHours(22).AddMinutes(12);
        var (row, shifts) = ComplianceRow(actualOut, overtimeMinutes: 300);

        var result = AttendanceReportHelper.ResolveDisplayOutTime(row, isOtEnabled: false, shifts);

        Assert.Equal(actualOut, result);
    }

    [Fact]
    public void ResolveDisplayOutTime_ForNonCompliance_LeavesOutTimeUnchanged()
    {
        var day = new DateTime(2026, 5, 27);
        var actualOut = day.AddHours(22).AddMinutes(12);
        var (row, _) = ComplianceRow(actualOut, overtimeMinutes: 300);

        var result = AttendanceReportHelper.ResolveDisplayOutTime(row, isOtEnabled: true, complianceShifts: null);

        Assert.Equal(actualOut, result);
    }

    [Theory]
    [InlineData(720, 10)]
    [InlineData(840, 10)]
    [InlineData(600, 10)]
    [InlineData(540, 9)]
    [InlineData(360, 6)]
    public void ResolveTotalHours_WhenComplianceCapped_ShowsStandardPlusTwoHours(int workingMinutes, decimal expectedHours)
    {
        var result = AttendanceReportHelper.ResolveTotalHours(workingMinutes, capAtComplianceLimit: true);

        Assert.Equal(expectedHours, result);
    }

    [Fact]
    public void ResolveTotalHours_ForNonCompliance_KeepsRawHours()
    {
        var result = AttendanceReportHelper.ResolveTotalHours(840, capAtComplianceLimit: false);

        Assert.Equal(14m, result);
    }

    [Theory]
    [InlineData(0, 0)]
    [InlineData(90, 90)]
    [InlineData(120, 120)]
    [InlineData(300, 120)]
    [InlineData(480, 120)]
    public void ResolveOtMinutes_WhenComplianceCapped_LimitsToTwoHours(int otMinutes, int expectedMinutes)
    {
        var result = AttendanceReportHelper.ResolveOtMinutes(otMinutes, capAtComplianceLimit: true);

        Assert.Equal(expectedMinutes, result);
    }

    [Fact]
    public void ResolveOtMinutes_ForNonCompliance_KeepsRawMinutes()
    {
        var result = AttendanceReportHelper.ResolveOtMinutes(300, capAtComplianceLimit: false);

        Assert.Equal(300, result);
    }
}
