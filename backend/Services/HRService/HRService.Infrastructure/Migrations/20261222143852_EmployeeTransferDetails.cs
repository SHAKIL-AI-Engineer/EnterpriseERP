using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace HRService.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class EmployeeTransferDetails : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "FromDesignationId",
                table: "EmployeeTransfers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "FromGradeId",
                table: "EmployeeTransfers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "FromSectionId",
                table: "EmployeeTransfers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "FromSupervisorId",
                table: "EmployeeTransfers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "FromWorkLocation",
                table: "EmployeeTransfers",
                type: "nvarchar(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ToDesignationId",
                table: "EmployeeTransfers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ToGradeId",
                table: "EmployeeTransfers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ToSectionId",
                table: "EmployeeTransfers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "ToSupervisorId",
                table: "EmployeeTransfers",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ToWorkLocation",
                table: "EmployeeTransfers",
                type: "nvarchar(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_EmployeeTransfers_EffectiveDate",
                table: "EmployeeTransfers",
                column: "EffectiveDate");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_EmployeeTransfers_EffectiveDate",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "FromDesignationId",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "FromGradeId",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "FromSectionId",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "FromSupervisorId",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "FromWorkLocation",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "ToDesignationId",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "ToGradeId",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "ToSectionId",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "ToSupervisorId",
                table: "EmployeeTransfers");

            migrationBuilder.DropColumn(
                name: "ToWorkLocation",
                table: "EmployeeTransfers");
        }
    }
}
