using PayrollService.Application;
using PayrollService.Domain.Entities;
using PayrollService.Infrastructure.Persistence;
using Xunit;

namespace PayrollService.Tests;

public sealed class AllowanceScaleTests
{
    private static PayrollAllowanceScale Seed(string code) =>
        PayrollAllowanceScaleSeed.CreateScales().First(x => x.Code == code);

    // The three rows of the gazette allowance sheet.
    [Theory]
    [InlineData("WAGE_2018", 8000, 1850, 4100, 2050)]
    [InlineData("WAGE_2024", 12500, 2450, 6700, 3350)]
    [InlineData("WAGE_2026", 17000, 3230, 9180, 4590)]
    public void Calculate_MatchesAllowanceSheet(string code, decimal gross, decimal allowance, decimal basic, decimal houseRent)
    {
        var amounts = AllowanceAmounts.FromScale(Seed(code));
        var result = new SalaryStructureCalculator().Calculate(gross, amounts);

        Assert.Equal(allowance, amounts.Total);
        Assert.Equal(basic, result.BasicSalary);
        Assert.Equal(houseRent, result.HouseRent);
        Assert.Equal(gross, result.BasicSalary + result.HouseRent + amounts.Total);
    }

    [Theory]
    [InlineData(2024, 11, "WAGE_2018")] // salary in last: November 2024
    [InlineData(2024, 12, "WAGE_2024")]
    [InlineData(2026, 11, "WAGE_2024")] // salary in last: November 2026
    [InlineData(2026, 12, "WAGE_2026")]
    [InlineData(2030, 5, "WAGE_2026")]  // running
    public void Resolve_PicksScaleInForceForMonth(int year, int month, string expected)
    {
        var scale = AllowanceScaleRules.Resolve(PayrollAllowanceScaleSeed.CreateScales(), Guid.NewGuid(), new DateOnly(year, month, 1));
        Assert.Equal(expected, scale?.Code);
    }

    [Fact]
    public void Resolve_BeforeFirstScale_ReturnsNull()
    {
        Assert.Null(AllowanceScaleRules.Resolve(PayrollAllowanceScaleSeed.CreateScales(), null, new DateOnly(2017, 1, 1)));
    }

    [Fact]
    public void Resolve_CompanyScaleOverridesAllCompanyScale()
    {
        var company = Guid.NewGuid();
        var scales = PayrollAllowanceScaleSeed.CreateScales().ToList();
        scales.Add(new PayrollAllowanceScale { CompanyId = company, Code = "OWN", EffectiveFrom = new DateOnly(2025, 6, 1), Status = "Active" });

        Assert.Equal("OWN", AllowanceScaleRules.Resolve(scales, company, new DateOnly(2025, 7, 1))?.Code);
        Assert.Equal("WAGE_2024", AllowanceScaleRules.Resolve(scales, company, new DateOnly(2025, 5, 1))?.Code);
        Assert.Equal("WAGE_2024", AllowanceScaleRules.Resolve(scales, Guid.NewGuid(), new DateOnly(2025, 7, 1))?.Code);
    }

    [Fact]
    public void RecalculateTimeline_NewScaleClosesPreviousOne()
    {
        var scales = PayrollAllowanceScaleSeed.CreateScales().ToList();
        var newer = new PayrollAllowanceScale { Code = "WAGE_2028", EffectiveFrom = new DateOnly(2028, 7, 1), Status = "Active" };
        scales.Add(newer);

        var changed = AllowanceScaleRules.RecalculateTimeline(scales);

        var closed = Assert.Single(changed, x => x.Scale.Code == "WAGE_2026");
        Assert.Null(closed.Previous);
        Assert.Equal(new DateOnly(2028, 6, 30), closed.Scale.EffectiveTo);
        Assert.Null(newer.EffectiveTo);
    }

    [Fact]
    public void RecalculateTimeline_DeactivatingMiddleScaleExtendsPreviousOne()
    {
        var scales = PayrollAllowanceScaleSeed.CreateScales().ToList();
        scales.First(x => x.Code == "WAGE_2024").Status = "Inactive";

        AllowanceScaleRules.RecalculateTimeline(scales);

        Assert.Equal(new DateOnly(2026, 11, 30), scales.First(x => x.Code == "WAGE_2018").EffectiveTo);
    }

    [Fact]
    public void SeedTimeline_IsAlreadyLinked()
    {
        Assert.Empty(AllowanceScaleRules.RecalculateTimeline(PayrollAllowanceScaleSeed.CreateScales()));
    }
}
