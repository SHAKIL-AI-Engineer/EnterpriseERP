using ComplianceService.Api;
using Xunit;

namespace ComplianceService.Tests;

public class AuditorGuardTests
{
    [Theory]
    [InlineData("GET", "/api/v1/compliance/auditor/job-card")]
    [InlineData("GET", "/api/v1/compliance/auditor/export")]
    [InlineData("GET", "/api/v1/auth/me")]
    [InlineData("GET", "/api/v1/auth/me/companies")]
    [InlineData("POST", "/api/v1/auth/logout")]
    [InlineData("POST", "/api/v1/auth/refresh-token")]
    [InlineData("GET", "/health")]
    public void Allowed(string method, string path) => Assert.True(AuditorRouteAllowList.IsAllowed(method, path));

    [Theory]
    [InlineData("GET", "/api/v1/attendance/job-card")]                  // internal job card
    [InlineData("GET", "/api/v1/payroll/salary-sheet")]                 // internal payroll
    [InlineData("GET", "/api/v1/hr/employees")]
    [InlineData("GET", "/api/v1/compliance/pre-audit/dashboard")]       // internal dashboard
    [InlineData("GET", "/api/v1/compliance/rules/sets")]
    [InlineData("GET", "/api/v1/compliance/audit-log")]
    [InlineData("POST", "/api/v1/compliance/auditor/job-card")]         // auditor area is GET only
    [InlineData("DELETE", "/api/v1/compliance/auditor/scopes/mine")]
    [InlineData("PUT", "/api/v1/attendance/manual-entry")]
    [InlineData("POST", "/api/v1/import-export/reports/compliance/export")] // Go services via the proxy
    [InlineData("GET", "/api/v1/compliance/auditor/../rules/sets")]
    [InlineData("POST", "/api/v1/auth/register")]
    [InlineData("GET", "/api/v1/users")]
    public void Denied(string method, string path) => Assert.False(AuditorRouteAllowList.IsAllowed(method, path));
}
