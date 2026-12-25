using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;

namespace AttendanceService.Application.Common;

/// <summary>What the days of one process run share, so a range reads employees, punches and shifts once instead of every day.</summary>
public sealed class DailyProcessRun(DateTime start, DateTime end)
{
    /// <summary>Punches are read this many days at a time, to bound memory on long ranges.</summary>
    public const int PunchDays = 31;

    public DateTime Start { get; } = start.Date;
    public DateTime End { get; } = end.Date;

    /// <summary>Employees employed on at least one day of the run, after the ID filter. Null until read.</summary>
    public IReadOnlyList<EmployedEmployee>? Employees { get; set; }

    public PunchIndex? Punches { get; set; }
    /// <summary>Days whose complete punches (their own and the next day's) are in <see cref="Punches"/>.</summary>
    public DateTime PunchesFrom { get; set; }
    public DateTime PunchesTo { get; set; }

    /// <summary>Shift evaluations by day. The next day's are needed to process a day, then used again as its own.</summary>
    public Dictionary<DateTime, Dictionary<Guid, ShiftEvaluationDto>> Evaluations { get; } = [];
}
