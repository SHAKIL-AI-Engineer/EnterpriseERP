namespace AuthService.Infrastructure.Options;

public sealed class JwtOptions
{
	public const string SectionName = "Jwt";

	public string Issuer { get; set; } = string.Empty;

	public string Audience { get; set; } = string.Empty;

	public string SigningKey { get; set; } = string.Empty;

	public int AccessTokenMinutes { get; set; } = 1440;

	public int RefreshTokenDays { get; set; } = 7;

	/// <summary>
	/// How long a sign-in lasts, in hours, counted from the moment of signing in. Renewing the access token does
	/// not extend it: after this the user must sign in again. 0 or less keeps the older sliding behaviour, where
	/// each renewal issues a fresh <see cref="RefreshTokenDays"/> refresh token.
	/// </summary>
	public int SessionHours { get; set; }
}
