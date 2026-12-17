using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PayrollService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PayrollPolicyEditor : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "AllowedLateDaysForBonus",
                table: "PayrollPolicyTemplates",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "AttendanceBonusAmount",
                table: "PayrollPolicyTemplates",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: false,
                defaultValue: 500m);

            migrationBuilder.AddColumn<Guid>(
                name: "CreatedBy",
                table: "PayrollPolicyTemplates",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Description",
                table: "PayrollPolicyTemplates",
                type: "nvarchar(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "NightBillRatePerDay",
                table: "PayrollPolicyTemplates",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: false,
                defaultValue: 100m);

            migrationBuilder.AddColumn<decimal>(
                name: "TiffinRatePerDay",
                table: "PayrollPolicyTemplates",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: false,
                defaultValue: 50m);

            migrationBuilder.AddColumn<DateTime>(
                name: "UpdatedAt",
                table: "PayrollPolicyTemplates",
                type: "datetime2",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "UpdatedBy",
                table: "PayrollPolicyTemplates",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "PayrollPolicyTemplateHistory",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PolicyTemplateId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PolicyCode = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false),
                    Action = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    SnapshotJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    ChangedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ChangedAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PayrollPolicyTemplateHistory", x => x.Id);
                });

            migrationBuilder.UpdateData(
                table: "PayrollPolicyTemplates",
                keyColumn: "Id",
                keyValue: new Guid("a1000001-0000-0000-0000-000000000001"),
                columns: new[] { "AllowedLateDaysForBonus", "AttendanceBonusAmount", "CreatedBy", "Description", "NightBillRatePerDay", "TiffinRatePerDay", "UpdatedAt", "UpdatedBy" },
                values: new object[] { 0m, 500m, null, null, 100m, 50m, null, null });

            migrationBuilder.UpdateData(
                table: "PayrollPolicyTemplates",
                keyColumn: "Id",
                keyValue: new Guid("a1000002-0000-0000-0000-000000000002"),
                columns: new[] { "AllowedLateDaysForBonus", "AttendanceBonusAmount", "CreatedBy", "Description", "NightBillRatePerDay", "TiffinRatePerDay", "UpdatedAt", "UpdatedBy" },
                values: new object[] { 0m, 500m, null, null, 100m, 50m, null, null });

            migrationBuilder.UpdateData(
                table: "PayrollPolicyTemplates",
                keyColumn: "Id",
                keyValue: new Guid("a1000003-0000-0000-0000-000000000003"),
                columns: new[] { "AllowedLateDaysForBonus", "AttendanceBonusAmount", "CreatedBy", "Description", "NightBillRatePerDay", "TiffinRatePerDay", "UpdatedAt", "UpdatedBy" },
                values: new object[] { 0m, 500m, null, null, 100m, 50m, null, null });

            migrationBuilder.UpdateData(
                table: "PayrollPolicyTemplates",
                keyColumn: "Id",
                keyValue: new Guid("a1000004-0000-0000-0000-000000000004"),
                columns: new[] { "AllowedLateDaysForBonus", "AttendanceBonusAmount", "CreatedBy", "Description", "NightBillRatePerDay", "TiffinRatePerDay", "UpdatedAt", "UpdatedBy" },
                values: new object[] { 0m, 500m, null, null, 100m, 50m, null, null });

            migrationBuilder.CreateIndex(
                name: "IX_PayrollPolicyTemplateHistory_PolicyTemplateId_Version",
                table: "PayrollPolicyTemplateHistory",
                columns: new[] { "PolicyTemplateId", "Version" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PayrollPolicyTemplateHistory");

            migrationBuilder.DropColumn(
                name: "AllowedLateDaysForBonus",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "AttendanceBonusAmount",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "CreatedBy",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "Description",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "NightBillRatePerDay",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "TiffinRatePerDay",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "UpdatedAt",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "UpdatedBy",
                table: "PayrollPolicyTemplates");
        }
    }
}
