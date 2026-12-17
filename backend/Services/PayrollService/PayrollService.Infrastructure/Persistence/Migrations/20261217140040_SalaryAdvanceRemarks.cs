using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PayrollService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class SalaryAdvanceRemarks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Remarks",
                table: "SalaryAdvances",
                type: "nvarchar(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReviewRemarks",
                table: "SalaryAdvances",
                type: "nvarchar(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_SalaryAdvances_CompanyId_EmployeeId",
                table: "SalaryAdvances",
                columns: new[] { "CompanyId", "EmployeeId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_SalaryAdvances_CompanyId_EmployeeId",
                table: "SalaryAdvances");

            migrationBuilder.DropColumn(
                name: "Remarks",
                table: "SalaryAdvances");

            migrationBuilder.DropColumn(
                name: "ReviewRemarks",
                table: "SalaryAdvances");
        }
    }
}
