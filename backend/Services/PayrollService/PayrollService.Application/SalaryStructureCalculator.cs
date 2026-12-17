using PayrollService.Domain.Entities;

namespace PayrollService.Application;

public sealed record SalaryStructureResult(
    decimal GrossSalary,
    decimal BasicSalary,
    decimal HouseRent,
    decimal MedicalAllowance,
    decimal FoodAllowance,
    decimal ConveyanceAllowance);

/// <summary>
/// Fixed allowances and basic divisor used to split a gross salary. Source is "AllowanceScale" when they come
/// from a dated allowance scale, or "Policy" when no scale covers the month and the policy's amounts are used.
/// </summary>
public sealed record AllowanceAmounts(
    decimal MedicalAllowance,
    decimal ConveyanceAllowance,
    decimal FoodAllowance,
    decimal BasicDivisor,
    string Source = "Policy",
    Guid? ScaleId = null,
    string? ScaleCode = null,
    string? ScaleName = null,
    DateOnly? EffectiveFrom = null,
    DateOnly? EffectiveTo = null)
{
    public decimal Total => MedicalAllowance + ConveyanceAllowance + FoodAllowance;

    public static AllowanceAmounts FromPolicy(PayrollPolicyTemplate template) =>
        new(template.FixedMedical, template.FixedConveyance, template.FixedFood, template.BasicDivisor);

    public static AllowanceAmounts FromScale(PayrollAllowanceScale scale) =>
        new(scale.MedicalAllowance, scale.ConveyanceAllowance, scale.FoodAllowance, scale.BasicDivisor,
            "AllowanceScale", scale.Id, scale.Code, scale.Name, scale.EffectiveFrom, scale.EffectiveTo);
}

/// <summary>
/// Allowance = Medical + Transport + Food; Basic = (Gross - Allowance) / divisor (1.5);
/// House rent = Gross - Basic - Allowance.
/// </summary>
public sealed class SalaryStructureCalculator : ISalaryStructureCalculator
{
    public SalaryStructureResult Calculate(decimal grossSalary, PayrollPolicyTemplate template) =>
        Calculate(grossSalary, AllowanceAmounts.FromPolicy(template));

    public SalaryStructureResult Calculate(decimal grossSalary, AllowanceAmounts amounts)
    {
        var fixedTotal = amounts.Total;
        var divisor = amounts.BasicDivisor <= 0 ? 1.5m : amounts.BasicDivisor;
        var basic = decimal.Round((grossSalary - fixedTotal) / divisor, 2, MidpointRounding.AwayFromZero);
        var houseRent = decimal.Round(grossSalary - basic - fixedTotal, 2, MidpointRounding.AwayFromZero);

        return new SalaryStructureResult(
            grossSalary,
            basic,
            houseRent,
            amounts.MedicalAllowance,
            amounts.FoodAllowance,
            amounts.ConveyanceAllowance);
    }
}
