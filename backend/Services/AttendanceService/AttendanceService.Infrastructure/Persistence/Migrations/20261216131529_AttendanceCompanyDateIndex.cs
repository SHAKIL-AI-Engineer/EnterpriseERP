using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AttendanceService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AttendanceCompanyDateIndex : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateIndex(
                name: "IX_DailyAttendances_CompanyId_AttendanceDate",
                table: "DailyAttendances",
                columns: new[] { "CompanyId", "AttendanceDate" })
                .Annotation("SqlServer:Include", new[] { "HrEmployeeId", "Status", "DayType", "OvertimeMinutes", "LateMinutes", "IsApproved" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_DailyAttendances_CompanyId_AttendanceDate",
                table: "DailyAttendances");
        }
    }
}
