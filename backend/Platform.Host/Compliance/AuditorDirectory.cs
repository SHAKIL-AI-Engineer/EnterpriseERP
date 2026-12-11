using AuthService.Infrastructure.Identity;
using ComplianceService.Api;
using Microsoft.AspNetCore.Identity;

namespace EnterpriseERP.Platform.Host.Compliance;

/// <summary>Lists Auth users that hold the Buyer Auditor role, for granting auditor scopes.</summary>
public sealed class AuditorDirectory(UserManager<AppUser> users) : IAuditorDirectory
{
    public async Task<IReadOnlyList<AuditorCandidateDto>> ListAuditorsAsync(CancellationToken ct) =>
        (await users.GetUsersInRoleAsync(ComplianceRoleNames.BuyerAuditor))
            .Where(u => !u.IsDeleted)
            .OrderBy(u => u.UserName)
            .Select(u => new AuditorCandidateDto(u.Id, u.UserName ?? u.Email ?? u.Id.ToString(), u.FullName, u.Email, u.IsActive))
            .ToList();

    public async Task<bool> IsAuditorAsync(Guid userId, CancellationToken ct)
    {
        var user = await users.FindByIdAsync(userId.ToString());
        return user is { IsDeleted: false, IsActive: true } && await users.IsInRoleAsync(user, ComplianceRoleNames.BuyerAuditor);
    }
}
