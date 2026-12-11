using AuthService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AuthService.Infrastructure.Erp.Auth.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Adds the per-role data access mode used by the central read-only guard.
    /// Full = normal access, ReadOnly = view real data but all writes are blocked,
    /// NoData = sign-in only, transactional reads are blocked.
    /// </summary>
    [DbContext(typeof(AuthDbContext))]
    [Migration("20261211120000_AddRoleAccessMode")]
    public partial class AddRoleAccessMode : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AccessMode",
                table: "AspNetRoles",
                type: "nvarchar(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Full");

            // The legacy auditor role keeps working, but read-only.
            migrationBuilder.Sql(
                "UPDATE [AspNetRoles] SET [AccessMode] = 'ReadOnly' WHERE [Name] = N'Buyer Auditor';");
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AccessMode",
                table: "AspNetRoles");
        }
    }
}
