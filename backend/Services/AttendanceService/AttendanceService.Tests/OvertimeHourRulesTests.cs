using Erp.BuildingBlocks.SharedKernel;
using Xunit;

namespace AttendanceService.Tests;

public class OvertimeHourRulesTests
{
    [Theory]
    [InlineData(44, 0)]
    [InlineData(45, 1)]
    [InlineData(104, 1)]
    [InlineData(105, 2)]
    [InlineData(164, 2)]
    [InlineData(165, 3)]
    public void ConvertMinutesToHours_MatchesBucketRule(int minutes, int expectedHours)
    {
        Assert.Equal(expectedHours, OvertimeHourRules.ConvertMinutesToHours(minutes));
    }

    [Fact]
    public void ResolveOtHours_WhenDisabled_ReturnsZeroRegardlessOfMinutes()
    {
        Assert.Equal(0, OvertimeHourRules.ResolveOtHours(165, isOtEnabled: false));
        Assert.Equal(0, OvertimeHourRules.ResolveOtHours(775, isOtEnabled: false));
    }

    [Fact]
    public void ResolveOtHours_WhenEnabled_DelegatesToConvertMinutesToHours()
    {
        Assert.Equal(3, OvertimeHourRules.ResolveOtHours(165, isOtEnabled: true));
    }

    [Theory]
    [InlineData(120, 2)]
    [InlineData(165, 2)]
    [InlineData(300, 2)]
    [InlineData(775, 2)]
    public void ResolveOtHours_WhenCapped_ForCompliance_LimitsToTwoHours(int minutes, int expectedHours)
    {
        Assert.Equal(
            expectedHours,
            OvertimeHourRules.ResolveOtHours(minutes, isOtEnabled: true, capAtComplianceLimit: true));
    }

    [Fact]
    public void ResolveOtHours_WhenCapped_ButOtDisabled_ReturnsZero()
    {
        Assert.Equal(
            0,
            OvertimeHourRules.ResolveOtHours(775, isOtEnabled: false, capAtComplianceLimit: true));
    }

    [Theory]
    [InlineData(60, 1)]
    [InlineData(104, 1)]
    [InlineData(105, 2)]
    public void ResolveOtHours_WhenCapped_KeepsValuesBelowTheCap(int minutes, int expectedHours)
    {
        Assert.Equal(
            expectedHours,
            OvertimeHourRules.ResolveOtHours(minutes, isOtEnabled: true, capAtComplianceLimit: true));
    }
}
