namespace Erp.BuildingBlocks.SharedKernel;

/// <summary>
/// A request broke a business rule. The host returns 400 with
/// <c>{ success:false, errors:[{ code, message }] }</c>, keeping <see cref="Code"/>.
/// </summary>
public class BusinessRuleException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}
