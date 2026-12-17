using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PayrollService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PayrollDeductionQuantitiesAndPunishments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "CreatedBy",
                table: "PayrollDeductionEntries",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Quantity",
                table: "PayrollDeductionEntries",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Rate",
                table: "PayrollDeductionEntries",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "CreatedAt",
                table: "AllowanceBills",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "CreatedBy",
                table: "AllowanceBills",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReviewRemarks",
                table: "AllowanceBills",
                type: "nvarchar(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "Punishments",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CompanyId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    EmployeeId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PunishmentNo = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    IncidentDate = table.Column<DateOnly>(type: "date", nullable: false),
                    PunishmentType = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: false),
                    Details = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    FineAmount = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    DeductYear = table.Column<int>(type: "int", nullable: true),
                    DeductMonth = table.Column<int>(type: "int", nullable: true),
                    SuspensionFrom = table.Column<DateOnly>(type: "date", nullable: true),
                    SuspensionTo = table.Column<DateOnly>(type: "date", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false, defaultValue: "Pending"),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    ReviewedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ReviewedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    ReviewRemarks = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Punishments", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PayrollDeductionEntries_CompanyId_YearNo_MonthNo",
                table: "PayrollDeductionEntries",
                columns: new[] { "CompanyId", "YearNo", "MonthNo" });

            migrationBuilder.CreateIndex(
                name: "IX_AllowanceBills_CompanyId_BillDate",
                table: "AllowanceBills",
                columns: new[] { "CompanyId", "BillDate" });

            migrationBuilder.CreateIndex(
                name: "IX_Punishments_CompanyId_DeductYear_DeductMonth",
                table: "Punishments",
                columns: new[] { "CompanyId", "DeductYear", "DeductMonth" });

            migrationBuilder.CreateIndex(
                name: "IX_Punishments_CompanyId_EmployeeId",
                table: "Punishments",
                columns: new[] { "CompanyId", "EmployeeId" });

            migrationBuilder.CreateIndex(
                name: "IX_Punishments_CompanyId_PunishmentNo",
                table: "Punishments",
                columns: new[] { "CompanyId", "PunishmentNo" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Punishments");

            migrationBuilder.DropIndex(
                name: "IX_PayrollDeductionEntries_CompanyId_YearNo_MonthNo",
                table: "PayrollDeductionEntries");

            migrationBuilder.DropIndex(
                name: "IX_AllowanceBills_CompanyId_BillDate",
                table: "AllowanceBills");

            migrationBuilder.DropColumn(
                name: "CreatedBy",
                table: "PayrollDeductionEntries");

            migrationBuilder.DropColumn(
                name: "Quantity",
                table: "PayrollDeductionEntries");

            migrationBuilder.DropColumn(
                name: "Rate",
                table: "PayrollDeductionEntries");

            migrationBuilder.DropColumn(
                name: "CreatedAt",
                table: "AllowanceBills");

            migrationBuilder.DropColumn(
                name: "CreatedBy",
                table: "AllowanceBills");

            migrationBuilder.DropColumn(
                name: "ReviewRemarks",
                table: "AllowanceBills");
        }
    }
}
