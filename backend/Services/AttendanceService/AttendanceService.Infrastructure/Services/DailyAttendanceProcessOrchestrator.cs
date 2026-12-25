using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using Erp.BuildingBlocks.SharedKernel;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Infrastructure.Services;

public sealed class DailyAttendanceProcessOrchestrator(
    IAttendanceDbContext db,
    IShiftServiceClient shiftClient,
    IAttendanceProcessingService processingService,
    IPunchRecordReader punchRecordReader,
    IEmployeeDirectory employeeDirectory,
    IPunchCompanyIdResolver punchCompanyIdResolver,
    IPayrollLockQuery? payrollLocks = null) : IDailyAttendanceProcessOrchestrator
{
    private const int SqlParameterChunkSize = 1000;
    private const int ClaimDays = 3;

    public async Task<ProcessDailyAttendanceResult> ProcessDayAsync(
        Guid companyId,
        DateTime date,
        IReadOnlyList<string>? employeeIDs = null,
        CancellationToken cancellationToken = default,
        DailyProcessRun? run = null)
    {
        var punchCompanyId = punchCompanyIdResolver.Resolve(companyId);
        if (punchCompanyId is null or <= 0)
        {
            throw new InvalidOperationException(
                $"No PunchData company mapping for company {companyId}. " +
                "Set PunchData:CompanyIdByGuid or PunchData:DefaultCompanyId in configuration.");
        }

        var processDate = AttendanceDateRange.ToCalendarDate(date);

        run ??= new DailyProcessRun(processDate, processDate);
        run.Employees ??= await LoadEmployeesAsync(companyId, run, employeeIDs, cancellationToken);

        // Only from the joining date to the last working day.
        var workday = DateOnly.FromDateTime(processDate);
        var employees = run.Employees
            .Where(e => e.Employment.IsEmployedOn(workday))
            .Select(e => e.Employee)
            .ToList();
        if (employees.Count == 0)
        {
            return new ProcessDailyAttendanceResult(0, 0, 0, 0, 0, 0, 0);
        }

        var punches = await LoadPunchesAsync(punchCompanyId.Value, processDate, run, cancellationToken);

        var employeePlans = await BuildEmployeePlansAsync(
            companyId,
            processDate,
            employees,
            punches,
            run,
            cancellationToken);

        var employeeIds = employeePlans
            .Select(p => p.Employee.Id)
            .ToList();

        var existingAttendances = await GetCurrentAttendancesAsync(
            companyId,
            processDate,
            employeeIds,
            cancellationToken);

        var claimedPunchIdsByEmployee = await GetClaimedPunchIdsByEmployeeAsync(
            companyId,
            processDate,
            employeePlans.Where(p => p.PunchRows.Count > 0).Select(p => p.Employee.Id).ToHashSet(),
            cancellationToken);

        var existingDeviceLogs = await GetExistingDeviceLogsAsync(
            companyId,
            employeeIds,
            employeePlans.Min(p => ShiftPunchWindow.Start(p.Evaluation)),
            employeePlans.Max(p => ShiftPunchWindow.End(p.Evaluation)),
            cancellationToken);

        // A month whose salary is approved or paid is left exactly as it was paid.
        var monthLocked = payrollLocks is not null && await payrollLocks.IsLockedAsync(companyId, processDate, cancellationToken);

        var createdCount = 0;
        var updatedCount = 0;
        var skippedLockedCount = 0;
        var presentCount = 0;
        var absentCount = 0;
        var lateCount = 0;

        foreach (var plan in employeePlans)
        {
            var employee = plan.Employee;
            var evaluation = plan.Evaluation;
            var dayPunchRows = plan.PunchRows;
            claimedPunchIdsByEmployee.TryGetValue(employee.Id, out var claimedPunchIds);
            if (claimedPunchIds is not null)
            {
                dayPunchRows = dayPunchRows.Where(p => !claimedPunchIds.Contains(p.Id)).ToList();
            }

            existingAttendances.TryGetValue(employee.Id, out var attendance);

            if (monthLocked || attendance is { IsPayrollLocked: true } or { IsApproved: true })
            {
                skippedLockedCount++;
                continue;
            }

            // Manual Absent / Leave entries are an operator decision: keep them.
            if (attendance is { HasManualStatusOverride: true })
            {
                MarkUnchanged(attendance);
                continue;
            }

            var manualRemarks = attendance is { IsManualAdjusted: true } ? attendance.Remarks : null;

            var punchInputs = dayPunchRows
                .Select(p => new AttendancePunchInput(p.PunchTime, p.Id))
                .ToList();

            var isNew = false;
            AttendanceSnapshot? before = null;
            if (attendance is null)
            {
                isNew = true;
                attendance = new DailyAttendance
                {
                    Id = Guid.NewGuid(),
                    CompanyId = companyId,
                    EmployeeId = employee.Id,
                    PunchNumber = employee.PunchNumber,
                    EmployeeID = employee.EmployeeID,
                    AttendanceDate = processDate,
                    CreatedAt = BusinessTime.NowOffset,
                };
            }
            else
            {
                before = AttendanceSnapshot.Create(attendance);
                attendance.PunchNumber = employee.PunchNumber;
                attendance.EmployeeID = employee.EmployeeID;
            }

            processingService.Process(attendance, punchInputs, evaluation, employee.IsOtEnabled);
            if (!string.IsNullOrWhiteSpace(manualRemarks))
            {
                attendance.Remarks = manualRemarks;
            }

            if (isNew)
            {
                db.DailyAttendances.Add(attendance);
                createdCount++;
            }
            else if (before is not null && before.HasChanged(attendance))
            {
                attendance.UpdatedAt = BusinessTime.NowOffset;
                updatedCount++;
            }
            else
            {
                MarkUnchanged(attendance);
            }

            SyncDeviceLogsInWindow(
                companyId,
                employee,
                ShiftPunchWindow.Start(evaluation),
                ShiftPunchWindow.End(evaluation),
                dayPunchRows,
                existingDeviceLogs);

            switch (attendance.Status)
            {
                case AttendanceStatus.Absent:
                    absentCount++;
                    break;
                case AttendanceStatus.Late:
                    lateCount++;
                    presentCount++;
                    break;
                case AttendanceStatus.Present:
                case AttendanceStatus.EarlyOut:
                case AttendanceStatus.HolidayPresent:
                case AttendanceStatus.WeeklyOffPresent:
                    presentCount++;
                    break;
            }
        }

        await db.SaveChangesAsync(cancellationToken);

        return new ProcessDailyAttendanceResult(
            employees.Count,
            presentCount,
            absentCount,
            lateCount,
            createdCount,
            updatedCount,
            skippedLockedCount);
    }

    /// <summary>Employees employed during the run, narrowed to the given IDs.</summary>
    private async Task<IReadOnlyList<EmployedEmployee>> LoadEmployeesAsync(
        Guid companyId,
        DailyProcessRun run,
        IReadOnlyList<string>? employeeIDs,
        CancellationToken cancellationToken)
    {
        var employees = await employeeDirectory.ListEmployedAsync(companyId, run.Start, run.End, cancellationToken);
        if (employeeIDs is not { Count: > 0 })
        {
            return employees;
        }

        var filter = new EmployeeIdFilter(employeeIDs);
        var matched = employees.Where(e => filter.Matches(e.Employee)).ToList();
        if (matched.Count == 0)
        {
            // Not employed in this period is an answer (nothing to process); an unknown ID is a mistake.
            var all = await employeeDirectory.ListByCompanyAsync(companyId, cancellationToken);
            if (!all.Any(filter.Matches))
            {
                throw new InvalidOperationException("No employees matched the provided EmployeeIDs filter.");
            }
        }

        return matched;
    }

    /// <summary>The run's punches, covering the day and the one after it (a night shift ends the next day).</summary>
    private async Task<PunchIndex> LoadPunchesAsync(
        int punchCompanyId,
        DateTime processDate,
        DailyProcessRun run,
        CancellationToken cancellationToken)
    {
        if (run.Punches is not null && processDate >= run.PunchesFrom && processDate <= run.PunchesTo)
        {
            return run.Punches;
        }

        var last = processDate.AddDays(DailyProcessRun.PunchDays - 1);
        if (last > run.End)
        {
            last = run.End > processDate ? run.End : processDate;
        }

        try
        {
            run.Punches = new PunchIndex(await punchRecordReader.GetForCompanyAndRangeAsync(
                punchCompanyId,
                processDate,
                last.AddDays(2),
                cancellationToken));
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            throw new InvalidOperationException(
                $"Failed to read punch data for company {punchCompanyId} on {processDate:yyyy-MM-dd}. {ex.Message}",
                ex);
        }

        run.PunchesFrom = processDate;
        run.PunchesTo = last;
        return run.Punches;
    }

    private async Task<IReadOnlyList<EmployeeProcessPlan>> BuildEmployeePlansAsync(
        Guid companyId,
        DateTime processDate,
        IReadOnlyList<EmployeeDirectoryEntry> employees,
        PunchIndex punches,
        DailyProcessRun run,
        CancellationToken cancellationToken)
    {
        var plans = new EmployeeProcessPlan[employees.Count];

        var employeeIds = employees.Select(e => e.Id).ToList();
        var evaluations = await GetEvaluationsByEmployeeAsync(
            companyId,
            processDate,
            employeeIds,
            run,
            cancellationToken);

        var nextDayCandidates = evaluations
            .Where(kv => IsGeneralDutyDayShift(kv.Value)
                && kv.Value.PunchWindowEnd.Date > processDate.Date
                && !string.Equals(kv.Value.AssignmentSource, "Temporary", StringComparison.OrdinalIgnoreCase))
            .Select(kv => kv.Key)
            .ToList();

        var nextDayEvaluations = nextDayCandidates.Count == 0
            ? new Dictionary<Guid, ShiftEvaluationDto>()
            : await GetEvaluationsByEmployeeAsync(
                companyId,
                processDate.AddDays(1),
                nextDayCandidates,
                run,
                cancellationToken);

        for (var index = 0; index < employees.Count; index++)
        {
            var employee = employees[index];
            if (!evaluations.TryGetValue(employee.Id, out var evaluation))
            {
                evaluation = ShiftEvaluationFallback.Create(companyId, employee.Id, processDate);
            }

            var windowStart = ShiftPunchWindow.Start(evaluation);
            List<PunchRecordRow> dayPunchRows = [.. punches.Between(
                employee.PunchNumber,
                windowStart > processDate ? windowStart : processDate,
                ShiftPunchWindow.End(evaluation))];

            nextDayEvaluations.TryGetValue(employee.Id, out var nextEvaluation);
            dayPunchRows = ExcludeNextDayTemporaryPunches(
                processDate,
                evaluation,
                nextEvaluation,
                dayPunchRows);

            plans[index] = new EmployeeProcessPlan(employee, evaluation, dayPunchRows);
        }

        return plans;
    }

    private async Task<Dictionary<Guid, ShiftEvaluationDto>> GetEvaluationsByEmployeeAsync(
        Guid companyId,
        DateTime processDate,
        IReadOnlyCollection<Guid> employeeIds,
        DailyProcessRun run,
        CancellationToken cancellationToken)
    {
        // Days before this one are finished.
        foreach (var past in run.Evaluations.Keys.Where(d => d < processDate.AddDays(-1)).ToList())
        {
            run.Evaluations.Remove(past);
        }

        if (!run.Evaluations.TryGetValue(processDate, out var known))
        {
            run.Evaluations[processDate] = known = [];
        }

        var missing = employeeIds.Where(id => !known.ContainsKey(id)).ToList();
        if (missing.Count == 0)
        {
            return known;
        }

        var rows = await shiftClient.GetShiftEvaluationsAsync(
            companyId,
            missing,
            processDate,
            cancellationToken);
        foreach (var row in rows)
        {
            known.TryAdd(row.EmployeeId, ShiftEvaluationNormalizer.Normalize(row));
        }

        return known;
    }

    private async Task<Dictionary<Guid, DailyAttendance>> GetCurrentAttendancesAsync(
        Guid companyId,
        DateTime processDate,
        IReadOnlyList<Guid> employeeIds,
        CancellationToken cancellationToken)
    {
        var attendances = new Dictionary<Guid, DailyAttendance>();
        foreach (var chunk in employeeIds.Chunk(SqlParameterChunkSize))
        {
            var chunkAttendances = await db.DailyAttendances
                .Where(a => a.CompanyId == companyId
                    && a.AttendanceDate == processDate
                    && chunk.Contains(a.EmployeeId))
                .ToListAsync(cancellationToken);

            foreach (var attendance in chunkAttendances)
            {
                attendances[attendance.EmployeeId] = attendance;
            }
        }

        return attendances;
    }

    /// <summary>
    /// Punches already used as In or Out on another day. A shift window is 24 hours, so only the days next to this
    /// one can share a punch with it; one read of those days replaces looking up every punch ID.
    /// </summary>
    private async Task<Dictionary<Guid, HashSet<Guid>>> GetClaimedPunchIdsByEmployeeAsync(
        Guid companyId,
        DateTime processDate,
        IReadOnlySet<Guid> employeesWithPunches,
        CancellationToken cancellationToken)
    {
        if (employeesWithPunches.Count == 0)
        {
            return [];
        }

        var from = processDate.AddDays(-ClaimDays);
        var to = processDate.AddDays(ClaimDays);
        var claims = await db.DailyAttendances
            .AsNoTracking()
            .Where(a => a.CompanyId == companyId
                && a.AttendanceDate >= from
                && a.AttendanceDate <= to
                && a.AttendanceDate != processDate
                && (a.InPunchId != null || a.OutPunchId != null))
            .Select(a => new { a.EmployeeId, a.InPunchId, a.OutPunchId })
            .ToListAsync(cancellationToken);

        var claimsByEmployee = new Dictionary<Guid, HashSet<Guid>>();
        foreach (var claim in claims)
        {
            if (!employeesWithPunches.Contains(claim.EmployeeId))
            {
                continue;
            }

            if (!claimsByEmployee.TryGetValue(claim.EmployeeId, out var punchIds))
            {
                claimsByEmployee[claim.EmployeeId] = punchIds = [];
            }

            if (claim.InPunchId is { } inId)
            {
                punchIds.Add(inId);
            }

            if (claim.OutPunchId is { } outId)
            {
                punchIds.Add(outId);
            }
        }

        // Punches without a usable ID can't be claimed.
        foreach (var punchIds in claimsByEmployee.Values)
        {
            punchIds.Remove(Guid.Empty);
        }

        return claimsByEmployee;
    }

    private async Task<Dictionary<Guid, List<DeviceLog>>> GetExistingDeviceLogsAsync(
        Guid companyId,
        IReadOnlyList<Guid> employeeIds,
        DateTime windowStart,
        DateTime windowEnd,
        CancellationToken cancellationToken)
    {
        var logsByEmployee = new Dictionary<Guid, List<DeviceLog>>();
        foreach (var chunk in employeeIds.Chunk(SqlParameterChunkSize))
        {
            var logs = await db.DeviceLogs
                .Where(l => l.CompanyId == companyId
                    && l.EmployeeId.HasValue
                    && chunk.Contains(l.EmployeeId.Value)
                    && l.PunchTime >= windowStart
                    && l.PunchTime <= windowEnd)
                .ToListAsync(cancellationToken);

            foreach (var log in logs)
            {
                if (!log.EmployeeId.HasValue)
                {
                    continue;
                }

                if (!logsByEmployee.TryGetValue(log.EmployeeId.Value, out var employeeLogs))
                {
                    employeeLogs = [];
                    logsByEmployee[log.EmployeeId.Value] = employeeLogs;
                }

                employeeLogs.Add(log);
            }
        }

        return logsByEmployee;
    }

    private static List<PunchRecordRow> ExcludeNextDayTemporaryPunches(
        DateTime processDate,
        ShiftEvaluationDto evaluation,
        ShiftEvaluationDto? nextEvaluation,
        List<PunchRecordRow> punches)
    {
        if (!IsGeneralDutyDayShift(evaluation)
            || evaluation.PunchWindowEnd.Date <= processDate.Date
            || string.Equals(evaluation.AssignmentSource, "Temporary", StringComparison.OrdinalIgnoreCase))
        {
            return punches;
        }

        if (nextEvaluation is null)
        {
            return punches;
        }

        nextEvaluation = ShiftEvaluationNormalizer.Normalize(nextEvaluation);
        if (!string.Equals(nextEvaluation.AssignmentSource, "Temporary", StringComparison.OrdinalIgnoreCase))
        {
            return punches;
        }

        return punches
            .Where(p => p.PunchTime < nextEvaluation.PunchWindowStart || p.PunchTime >= nextEvaluation.PunchWindowEnd)
            .ToList();
    }

    private static bool IsGeneralDutyDayShift(ShiftEvaluationDto evaluation) =>
        !evaluation.IsCrossDay
        && string.Equals(evaluation.ShiftCategory, "GeneralDuty", StringComparison.OrdinalIgnoreCase);

    private void SyncDeviceLogsInWindow(
        Guid companyId,
        EmployeeDirectoryEntry employee,
        DateTime windowStart,
        DateTime windowEnd,
        List<PunchRecordRow> dayPunchRows,
        IReadOnlyDictionary<Guid, List<DeviceLog>> existingDeviceLogs)
    {
        var logsInWindow = new List<DeviceLog>();
        if (existingDeviceLogs.TryGetValue(employee.Id, out var existing))
        {
            logsInWindow = existing
                .Where(l => ShiftPunchWindow.Contains(windowStart, windowEnd, l.PunchTime))
                .ToList();
        }

        if (AreDeviceLogsInSync(logsInWindow, dayPunchRows, employee))
        {
            return;
        }

        if (logsInWindow.Count > 0)
        {
            db.DeviceLogs.RemoveRange(logsInWindow);
        }

        foreach (var punch in dayPunchRows)
        {
            db.DeviceLogs.Add(new DeviceLog
            {
                Id = Guid.NewGuid(),
                CompanyId = companyId,
                EmployeeId = employee.Id,
                PunchNumber = employee.PunchNumber,
                EmployeeID = employee.EmployeeID,
                PunchTime = punch.PunchTime,
                DeviceSerial = punch.DeviceId,
                IsProcessed = true,
                CreatedAt = BusinessTime.Now,
            });
        }
    }

    private static bool AreDeviceLogsInSync(
        IReadOnlyList<DeviceLog> existingLogs,
        IReadOnlyList<PunchRecordRow> punchRows,
        EmployeeDirectoryEntry employee)
    {
        if (existingLogs.Count != punchRows.Count)
        {
            return false;
        }

        var expected = punchRows
            .Select(p => new DeviceLogKey(employee.PunchNumber, employee.EmployeeID, p.PunchTime, p.DeviceId ?? string.Empty))
            .OrderBy(p => p.PunchTime)
            .ThenBy(p => p.DeviceSerial, StringComparer.Ordinal)
            .ToList();

        var actual = existingLogs
            .Select(l => new DeviceLogKey(l.PunchNumber, l.EmployeeID, l.PunchTime, l.DeviceSerial ?? string.Empty))
            .OrderBy(l => l.PunchTime)
            .ThenBy(l => l.DeviceSerial, StringComparer.Ordinal)
            .ToList();

        return actual.SequenceEqual(expected);
    }

    private void MarkUnchanged(DailyAttendance attendance)
    {
        if (db is DbContext efDb)
        {
            efDb.Entry(attendance).State = EntityState.Unchanged;
        }
    }

    private sealed record EmployeeProcessPlan(
        EmployeeDirectoryEntry Employee,
        ShiftEvaluationDto Evaluation,
        List<PunchRecordRow> PunchRows);

    private sealed record DeviceLogKey(
        int PunchNumber,
        string EmployeeID,
        DateTime PunchTime,
        string DeviceSerial);

    private sealed record AttendanceSnapshot(
        int PunchNumber,
        string EmployeeID,
        Guid? ShiftId,
        string? ShiftName,
        DateTime? InTime,
        DateTime? OutTime,
        Guid? InPunchId,
        Guid? OutPunchId,
        AttendanceStatus Status,
        DayType DayType,
        int LateMinutes,
        int EarlyOutMinutes,
        int WorkingMinutes,
        int BreakMinutes,
        int OvertimeMinutes,
        string? Remarks)
    {
        public static AttendanceSnapshot Create(DailyAttendance attendance) =>
            new(
                attendance.PunchNumber,
                attendance.EmployeeID,
                attendance.ShiftId,
                attendance.ShiftName,
                attendance.InTime,
                attendance.OutTime,
                attendance.InPunchId,
                attendance.OutPunchId,
                attendance.Status,
                attendance.DayType,
                attendance.LateMinutes,
                attendance.EarlyOutMinutes,
                attendance.WorkingMinutes,
                attendance.BreakMinutes,
                attendance.OvertimeMinutes,
                attendance.Remarks);

        public bool HasChanged(DailyAttendance attendance) =>
            PunchNumber != attendance.PunchNumber
            || !string.Equals(EmployeeID, attendance.EmployeeID, StringComparison.Ordinal)
            || ShiftId != attendance.ShiftId
            || !string.Equals(ShiftName, attendance.ShiftName, StringComparison.Ordinal)
            || InTime != attendance.InTime
            || OutTime != attendance.OutTime
            || InPunchId != attendance.InPunchId
            || OutPunchId != attendance.OutPunchId
            || Status != attendance.Status
            || DayType != attendance.DayType
            || LateMinutes != attendance.LateMinutes
            || EarlyOutMinutes != attendance.EarlyOutMinutes
            || WorkingMinutes != attendance.WorkingMinutes
            || BreakMinutes != attendance.BreakMinutes
            || OvertimeMinutes != attendance.OvertimeMinutes
            || !string.Equals(Remarks, attendance.Remarks, StringComparison.Ordinal);
    }
}
