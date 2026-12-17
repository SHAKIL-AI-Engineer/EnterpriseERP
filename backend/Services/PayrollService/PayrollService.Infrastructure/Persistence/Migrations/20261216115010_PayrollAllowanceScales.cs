using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace PayrollService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PayrollAllowanceScales : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PayrollAllowanceScaleHistory",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ScaleId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(60)", maxLength: 60, nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false),
                    Action = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    Summary = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: true),
                    SnapshotJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    ChangedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ChangedAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PayrollAllowanceScaleHistory", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "PayrollAllowanceScales",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CompanyId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Code = table.Column<string>(type: "nvarchar(60)", maxLength: 60, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(150)", maxLength: 150, nullable: false),
                    EffectiveFrom = table.Column<DateOnly>(type: "date", nullable: false),
                    EffectiveTo = table.Column<DateOnly>(type: "date", nullable: true),
                    MedicalAllowance = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    ConveyanceAllowance = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    FoodAllowance = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    BasicDivisor = table.Column<decimal>(type: "decimal(9,4)", precision: 9, scale: 4, nullable: false),
                    Status = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    Notes = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    Version = table.Column<int>(type: "int", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2", nullable: true),
                    UpdatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PayrollAllowanceScales", x => x.Id);
                });

            migrationBuilder.InsertData(
                table: "PayrollAllowanceScales",
                columns: new[] { "Id", "BasicDivisor", "Code", "CompanyId", "ConveyanceAllowance", "CreatedAt", "CreatedBy", "EffectiveFrom", "EffectiveTo", "FoodAllowance", "MedicalAllowance", "Name", "Notes", "Status", "UpdatedAt", "UpdatedBy", "Version" },
                values: new object[,]
                {
                    { new Guid("a2000001-0000-0000-0000-000000000001"), 1.5m, "WAGE_2018", null, 350m, new DateTime(2026, 12, 16, 0, 0, 0, 0, DateTimeKind.Unspecified), null, new DateOnly(2018, 12, 1), new DateOnly(2024, 11, 30), 900m, 600m, "Wage scale 2018", null, "Active", null, null, 1 },
                    { new Guid("a2000001-0000-0000-0000-000000000002"), 1.5m, "WAGE_2024", null, 450m, new DateTime(2026, 12, 16, 0, 0, 0, 0, DateTimeKind.Unspecified), null, new DateOnly(2024, 12, 1), new DateOnly(2026, 11, 30), 1250m, 750m, "Wage scale 2024", null, "Active", null, null, 1 },
                    { new Guid("a2000001-0000-0000-0000-000000000003"), 1.5m, "WAGE_2026", null, 730m, new DateTime(2026, 12, 16, 0, 0, 0, 0, DateTimeKind.Unspecified), null, new DateOnly(2026, 12, 1), null, 1500m, 1000m, "Wage scale 2026", null, "Active", null, null, 1 }
                });

            migrationBuilder.CreateIndex(
                name: "IX_PayrollAllowanceScaleHistory_ScaleId_ChangedAt",
                table: "PayrollAllowanceScaleHistory",
                columns: new[] { "ScaleId", "ChangedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_PayrollAllowanceScales_CompanyId_EffectiveFrom",
                table: "PayrollAllowanceScales",
                columns: new[] { "CompanyId", "EffectiveFrom" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PayrollAllowanceScaleHistory");

            migrationBuilder.DropTable(
                name: "PayrollAllowanceScales");
        }
    }
}
