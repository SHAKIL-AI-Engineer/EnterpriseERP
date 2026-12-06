using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AttendanceService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class CustomAttendanceBatches : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "CustomBatchId",
                table: "DailyAttendances",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "ManualStatus",
                table: "DailyAttendances",
                type: "int",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "CustomAttendanceBatches",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CompanyId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    FromDate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    ToDate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Category = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Mode = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    InTime = table.Column<TimeSpan>(type: "time", nullable: true),
                    OutTime = table.Column<TimeSpan>(type: "time", nullable: true),
                    Status = table.Column<int>(type: "int", nullable: true),
                    Reason = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    SkipWeeklyOff = table.Column<bool>(type: "bit", nullable: false),
                    SkipHolidays = table.Column<bool>(type: "bit", nullable: false),
                    OverwriteExisting = table.Column<bool>(type: "bit", nullable: false),
                    EmployeeCount = table.Column<int>(type: "int", nullable: false),
                    CreatedCount = table.Column<int>(type: "int", nullable: false),
                    UpdatedCount = table.Column<int>(type: "int", nullable: false),
                    SkippedCount = table.Column<int>(type: "int", nullable: false),
                    IsReverted = table.Column<bool>(type: "bit", nullable: false),
                    RevertedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    RevertedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CustomAttendanceBatches", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "CustomAttendanceBatchItems",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    BatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CompanyId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    HrEmployeeId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    EmployeeID = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    AttendanceDate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    DailyAttendanceId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    WasCreated = table.Column<bool>(type: "bit", nullable: false),
                    PreviousStateJson = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    ResultStatus = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CustomAttendanceBatchItems", x => x.Id);
                    table.ForeignKey(
                        name: "FK_CustomAttendanceBatchItems_CustomAttendanceBatches_BatchId",
                        column: x => x.BatchId,
                        principalTable: "CustomAttendanceBatches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_DailyAttendances_CustomBatchId",
                table: "DailyAttendances",
                column: "CustomBatchId");

            migrationBuilder.CreateIndex(
                name: "IX_CustomAttendanceBatches_CompanyId_CreatedAt",
                table: "CustomAttendanceBatches",
                columns: new[] { "CompanyId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_CustomAttendanceBatchItems_BatchId_AttendanceDate",
                table: "CustomAttendanceBatchItems",
                columns: new[] { "BatchId", "AttendanceDate" });

            migrationBuilder.CreateIndex(
                name: "IX_CustomAttendanceBatchItems_CompanyId_HrEmployeeId_AttendanceDate",
                table: "CustomAttendanceBatchItems",
                columns: new[] { "CompanyId", "HrEmployeeId", "AttendanceDate" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CustomAttendanceBatchItems");

            migrationBuilder.DropTable(
                name: "CustomAttendanceBatches");

            migrationBuilder.DropIndex(
                name: "IX_DailyAttendances_CustomBatchId",
                table: "DailyAttendances");

            migrationBuilder.DropColumn(
                name: "CustomBatchId",
                table: "DailyAttendances");

            migrationBuilder.DropColumn(
                name: "ManualStatus",
                table: "DailyAttendances");
        }
    }
}
