using AuthService.Infrastructure.Identity;
using AuthService.Infrastructure.Options;
using AuthService.Infrastructure.Security;
using Microsoft.Extensions.Options;
using Xunit;

namespace AuthService.Tests;

public sealed class JwtTokenLifetimeTests
{
    // Test-only key, never a real one: tokens here are created and checked in memory.
    private static JwtTokenIssuer Issuer() => new(Options.Create(new JwtOptions
    {
        Issuer = "test",
        Audience = "test",
        SigningKey = new string('k', 48),
        AccessTokenMinutes = 15,
        SessionHours = 24,
    }));

    private static readonly AppUser User = new() { Id = Guid.NewGuid(), UserName = "tester", FullName = "Tester" };

    [Fact]
    public void Access_token_uses_its_normal_lifetime_when_the_session_has_longer_to_run()
    {
        var before = DateTime.UtcNow;
        var (_, expires) = Issuer().CreateAccessToken(User, [], [], new TenantTokenContext(), notAfterUtc: before.AddHours(24));

        Assert.InRange(expires, before.AddMinutes(14), before.AddMinutes(16));
    }

    [Fact]
    public void Access_token_never_outlives_the_sign_in_session()
    {
        var sessionEnd = DateTime.UtcNow.AddMinutes(5);
        var (_, expires) = Issuer().CreateAccessToken(User, [], [], new TenantTokenContext(), notAfterUtc: sessionEnd);

        Assert.Equal(sessionEnd, expires);
    }
}
