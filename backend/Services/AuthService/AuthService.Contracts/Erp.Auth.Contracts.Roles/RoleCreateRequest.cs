namespace AuthService.Contracts.Roles;

public sealed class RoleCreateRequest
{
	public string Name { get; init; } = string.Empty;

	/// <summary>Full, ReadOnly or NoData. Defaults to Full.</summary>
	public string AccessMode { get; init; } = "Full";
}
