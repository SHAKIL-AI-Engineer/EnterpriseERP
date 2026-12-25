using AttendanceService.Application.Common;
using AttendanceService.Application.DTOs;

namespace AttendanceService.Application.Common.Interfaces;

public interface IDailyAttendanceProcessOrchestrator
{
    /// <param name="run">Shared by the days of a range, with the same company and employee filter; null for a single day.</param>
    Task<ProcessDailyAttendanceResult> ProcessDayAsync(
        Guid companyId,
        DateTime date,
        IReadOnlyList<string>? employeeIDs = null,
        CancellationToken cancellationToken = default,
        DailyProcessRun? run = null);
}
