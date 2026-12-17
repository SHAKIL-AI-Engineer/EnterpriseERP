namespace ShiftService.Api.Controllers;

/// <summary>
/// Roles that may create or change shifts, rules, breaks and assignments. Read-only roles (Audit, Compliance) can
/// view shifts but not change them.
/// </summary>
internal static class ShiftWriteRoles
{
    public const string All = "SuperAdmin,Admin,HR,Management,HR Officer,IT Officer";
}
