using AttendanceService.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Application.Common.Interfaces;

public interface IAttendanceDbContext
{
    DbSet<DailyAttendance> DailyAttendances { get; }
    DbSet<DeviceLog> DeviceLogs { get; }
    DbSet<AttendanceProcessBatch> AttendanceProcessBatches { get; }
    DbSet<AttendanceProcessError> AttendanceProcessErrors { get; }
    DbSet<AttendanceBillRecord> AttendanceBillRecords { get; }
    DbSet<AttendanceBillSheetRun> AttendanceBillSheetRuns { get; }
    DbSet<AttendanceBillSetting> AttendanceBillSettings { get; }
    DbSet<ExtraOtEntry> ExtraOtEntries { get; }
    DbSet<RosterAssignment> RosterAssignments { get; }
    DbSet<EarlyDepartureApproval> EarlyDepartureApprovals { get; }
    DbSet<AbsenceLetter> AbsenceLetters { get; }

    Task<int> SaveChangesAsync(CancellationToken cancellationToken);
}
