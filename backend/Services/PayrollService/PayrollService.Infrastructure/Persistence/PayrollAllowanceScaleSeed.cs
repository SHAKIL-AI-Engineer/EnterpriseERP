using PayrollService.Domain.Entities;

namespace PayrollService.Infrastructure.Persistence;

/// <summary>Gazette allowance scales for every company. Each closes the month before the next one starts.</summary>
public static class PayrollAllowanceScaleSeed
{
    public static readonly Guid Scale2018Id = Guid.Parse("a2000001-0000-0000-0000-000000000001");
    public static readonly Guid Scale2024Id = Guid.Parse("a2000001-0000-0000-0000-000000000002");
    public static readonly Guid Scale2026Id = Guid.Parse("a2000001-0000-0000-0000-000000000003");

    private static readonly DateTime SeededAt = new(2026, 12, 16, 0, 0, 0, DateTimeKind.Unspecified);

    public static PayrollAllowanceScale[] CreateScales() =>
    [
        Scale(Scale2018Id, "WAGE_2018", "Wage scale 2018", new DateOnly(2018, 12, 1), new DateOnly(2024, 11, 30), 600, 350, 900),
        Scale(Scale2024Id, "WAGE_2024", "Wage scale 2024", new DateOnly(2024, 12, 1), new DateOnly(2026, 11, 30), 750, 450, 1250),
        Scale(Scale2026Id, "WAGE_2026", "Wage scale 2026", new DateOnly(2026, 12, 1), null, 1000, 730, 1500),
    ];

    private static PayrollAllowanceScale Scale(
        Guid id, string code, string name, DateOnly from, DateOnly? to, decimal medical, decimal transport, decimal food) => new()
    {
        Id = id,
        CompanyId = null,
        Code = code,
        Name = name,
        EffectiveFrom = from,
        EffectiveTo = to,
        MedicalAllowance = medical,
        ConveyanceAllowance = transport,
        FoodAllowance = food,
        BasicDivisor = 1.5m,
        Status = "Active",
        Version = 1,
        CreatedAt = SeededAt,
    };
}
