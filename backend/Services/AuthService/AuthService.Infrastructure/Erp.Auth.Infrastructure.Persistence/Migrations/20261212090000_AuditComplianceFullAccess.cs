using AuthService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AuthService.Infrastructure.Erp.Auth.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Audit and Compliance users get full access in the Management module (same as HR).
    /// One-time switch from ReadOnly to Full; administrators can still change it later in Roles &amp; access.
    /// Non-Compliance, Buyer and Buyer Auditor stay ReadOnly. Data only, no schema change.
    /// </summary>
    [DbContext(typeof(AuthDbContext))]
    [Migration("20261212090000_AuditComplianceFullAccess")]
    public partial class AuditComplianceFullAccess : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(
                "UPDATE [AspNetRoles] SET [AccessMode] = 'Full' WHERE [Name] IN (N'Audit', N'Compliance');");
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(
                "UPDATE [AspNetRoles] SET [AccessMode] = 'ReadOnly' WHERE [Name] IN (N'Audit', N'Compliance');");
        }
    }
}
