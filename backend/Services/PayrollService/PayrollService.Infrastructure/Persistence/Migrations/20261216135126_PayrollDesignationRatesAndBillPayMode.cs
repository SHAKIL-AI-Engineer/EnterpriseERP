using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PayrollService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PayrollDesignationRatesAndBillPayMode : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "DesignationRatesJson",
                table: "PayrollPolicyTemplates",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "[]");

            migrationBuilder.AddColumn<string>(
                name: "HolidayBillPayMode",
                table: "PayrollPolicyTemplates",
                type: "nvarchar(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Daily");

            migrationBuilder.AddColumn<decimal>(
                name: "HolidayBillRatePerDay",
                table: "PayrollPolicyTemplates",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: false,
                defaultValue: 150m);

            migrationBuilder.AddColumn<string>(
                name: "NightBillPayMode",
                table: "PayrollPolicyTemplates",
                type: "nvarchar(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Daily");

            migrationBuilder.AddColumn<decimal>(
                name: "HolidayBillAmount",
                table: "EmployeePayrolls",
                type: "decimal(18,2)",
                precision: 18,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.UpdateData(
                table: "PayrollPolicyTemplates",
                keyColumn: "Id",
                keyValue: new Guid("a1000001-0000-0000-0000-000000000001"),
                columns: new[] { "DesignationRatesJson", "HolidayBillPayMode", "HolidayBillRatePerDay", "NightBillPayMode" },
                values: new object[] { "[]", "Daily", 150m, "Daily" });

            migrationBuilder.UpdateData(
                table: "PayrollPolicyTemplates",
                keyColumn: "Id",
                keyValue: new Guid("a1000002-0000-0000-0000-000000000002"),
                columns: new[] { "DesignationRatesJson", "HolidayBillPayMode", "HolidayBillRatePerDay", "NightBillPayMode" },
                values: new object[] { "[]", "Daily", 150m, "Daily" });

            migrationBuilder.UpdateData(
                table: "PayrollPolicyTemplates",
                keyColumn: "Id",
                keyValue: new Guid("a1000003-0000-0000-0000-000000000003"),
                columns: new[] { "DesignationRatesJson", "HolidayBillPayMode", "HolidayBillRatePerDay", "NightBillPayMode" },
                values: new object[] { "[]", "Daily", 150m, "Daily" });

            migrationBuilder.UpdateData(
                table: "PayrollPolicyTemplates",
                keyColumn: "Id",
                keyValue: new Guid("a1000004-0000-0000-0000-000000000004"),
                columns: new[] { "DesignationRatesJson", "HolidayBillPayMode", "HolidayBillRatePerDay", "NightBillPayMode" },
                values: new object[] { "[]", "Daily", 150m, "Daily" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "DesignationRatesJson",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "HolidayBillPayMode",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "HolidayBillRatePerDay",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "NightBillPayMode",
                table: "PayrollPolicyTemplates");

            migrationBuilder.DropColumn(
                name: "HolidayBillAmount",
                table: "EmployeePayrolls");
        }
    }
}
