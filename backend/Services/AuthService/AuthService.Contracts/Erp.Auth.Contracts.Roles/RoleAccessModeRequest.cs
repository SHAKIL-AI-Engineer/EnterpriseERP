namespace AuthService.Contracts.Roles;

public sealed class RoleAccessModeRequest
{
	/// <summary>Full, ReadOnly or NoData.</summary>
	public string AccessMode { get; init; } = "Full";
}
