using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PayrollService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PayrollEmploymentPeriod : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "EmployeeStatus",
                table: "EmployeePayrolls",
                type: "nvarchar(50)",
                maxLength: 50,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "EmploymentEndDate",
                table: "EmployeePayrolls",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "EmploymentStartDate",
                table: "EmployeePayrolls",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "PayableCalendarDays",
                table: "EmployeePayrolls",
                type: "int",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "EmployeeStatus",
                table: "EmployeePayrolls");

            migrationBuilder.DropColumn(
                name: "EmploymentEndDate",
                table: "EmployeePayrolls");

            migrationBuilder.DropColumn(
                name: "EmploymentStartDate",
                table: "EmployeePayrolls");

            migrationBuilder.DropColumn(
                name: "PayableCalendarDays",
                table: "EmployeePayrolls");
        }
    }
}
