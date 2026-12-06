using System.Text.Json;
using AttendanceService.Application.Common;
using AttendanceService.Application.Common.Interfaces;
using AttendanceService.Application.DTOs;
using AttendanceService.Domain.Entities;
using AttendanceService.Domain.Enums;
using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Application.Features.CustomAttendance;

public sealed record PreviewCustomAttendanceQuery(CustomAttendanceRequest Request, int MaxRows = 5000)
    : IRequest<CustomAttendancePreviewDto>;

public sealed record ApplyCustomAttendanceCommand(CustomAttendanceRequest Request, Guid? AdminId)
    : IRequest<CustomAttendanceApplyResultDto>;

public sealed record GetCustomAttendanceBatchesQuery(Guid CompanyId, int Page = 1, int PageSize = 20)
    : IRequest<CustomAttendanceBatchPageDto>;

public sealed record GetCustomAttendanceBatchQuery(Guid CompanyId, Guid BatchId)
    : IRequest<CustomAttendanceBatchDetailDto?>;

public sealed record RevertCustomAttendanceBatchCommand(Guid CompanyId, Guid BatchId, Guid? AdminId)
    : IRequest<CustomAttendanceRevertResultDto>;

/// <summary>Values of a DailyAttendance row before a custom batch touched it.</summary>
internal sealed record DailyAttendanceSnapshot(
    DateTime? InTime,
    DateTime? OutTime,
    Guid? InPunchId,
    Guid? OutPunchId,
    AttendanceStatus Status,
    DayType DayType,
    Guid? ShiftId,
    string? ShiftName,
    int LateMinutes,
    int EarlyOutMinutes,
    int WorkingMinutes,
    int BreakMinutes,
    int OvertimeMinutes,
    bool IsManualIn,
    bool IsManualOut,
    bool IsManualAdjusted,
    AttendanceStatus? ManualStatus,
    Guid? CustomBatchId,
    string? Remarks)
{
    public static DailyAttendanceSnapshot From(DailyAttendance a) => new(
        a.InTime, a.OutTime, a.InPunchId, a.OutPunchId, a.Status, a.DayType, a.ShiftId, a.ShiftName,
        a.LateMinutes, a.EarlyOutMinutes, a.WorkingMinutes, a.BreakMinutes, a.OvertimeMinutes,
        a.IsManualIn, a.IsManualOut, a.IsManualAdjusted, a.ManualStatus, a.CustomBatchId, a.Remarks);

    public void RestoreTo(DailyAttendance a)
    {
        a.InTime = InTime;
        a.OutTime = OutTime;
        a.InPunchId = InPunchId;
        a.OutPunchId = OutPunchId;
        a.Status = Status;
        a.DayType = DayType;
        a.ShiftId = ShiftId;
        a.ShiftName = ShiftName;
        a.LateMinutes = LateMinutes;
        a.EarlyOutMinutes = EarlyOutMinutes;
        a.WorkingMinutes = WorkingMinutes;
        a.BreakMinutes = BreakMinutes;
        a.OvertimeMinutes = OvertimeMinutes;
        a.IsManualIn = IsManualIn;
        a.IsManualOut = IsManualOut;
        a.IsManualAdjusted = IsManualAdjusted;
        a.ManualStatus = ManualStatus;
        a.CustomBatchId = CustomBatchId;
        a.Remarks = Remarks;
    }
}

public sealed class CustomAttendanceHandlers(
    IAttendanceDbContext db,
    IAttendanceEmployeeQuery employeeQuery,
    IEmployeeDirectory employeeDirectory,
    IShiftServiceClient shiftClient,
    IAttendanceProcessingService processingService) :
    IRequestHandler<PreviewCustomAttendanceQuery, CustomAttendancePreviewDto>,
    IRequestHandler<ApplyCustomAttendanceCommand, CustomAttendanceApplyResultDto>,
    IRequestHandler<GetCustomAttendanceBatchesQuery, CustomAttendanceBatchPageDto>,
    IRequestHandler<GetCustomAttendanceBatchQuery, CustomAttendanceBatchDetailDto?>,
    IRequestHandler<RevertCustomAttendanceBatchCommand, CustomAttendanceRevertResultDto>
{
    private static readonly JsonSerializerOptions SnapshotJson = new(JsonSerializerDefaults.Web);

    public async Task<CustomAttendancePreviewDto> Handle(
        PreviewCustomAttendanceQuery query,
        CancellationToken cancellationToken)
    {
        var spec = CustomAttendancePlanner.Validate(query.Request);
        var (employees, plan) = await BuildPlanAsync(spec, query.Request, cancellationToken);

        var maxRows = Math.Clamp(query.MaxRows, 1, 20000);
        var rows = plan
            .OrderBy(p => p.Employee.EmployeeID, StringComparer.OrdinalIgnoreCase)
            .ThenBy(p => p.Date)
            .Take(maxRows)
            .Select(p => new CustomAttendancePreviewRowDto(
                p.Employee.Id,
                p.Employee.EmployeeID,
                p.Employee.FullName,
                p.Employee.DepartmentName,
                p.Employee.SectionName,
                p.Employee.DesignationName,
                p.Date,
                CustomAttendancePlanner.DayTypeLabel(p.Evaluation),
                p.Evaluation.ShiftName,
                p.Action.ToString(),
                p.SkipReason,
                p.Existing?.Status.ToString(),
                p.Existing?.InTime,
                p.Existing?.OutTime,
                p.Action == CustomAttendanceAction.Skip ? null : p.NewInTime,
                p.Action == CustomAttendanceAction.Skip ? null : p.NewOutTime,
                p.Action == CustomAttendanceAction.Skip ? null : p.ForcedStatus?.ToString() ?? "Computed"))
            .ToList();

        return new CustomAttendancePreviewDto(
            employees.Count,
            (spec.ToDate - spec.FromDate).Days + 1,
            plan.Count,
            plan.Count(p => p.Action == CustomAttendanceAction.Create),
            plan.Count(p => p.Action == CustomAttendanceAction.Update),
            plan.Count(p => p.Action == CustomAttendanceAction.Skip),
            SkipBreakdown(plan),
            rows,
            plan.Count > rows.Count);
    }

    public async Task<CustomAttendanceApplyResultDto> Handle(
        ApplyCustomAttendanceCommand command,
        CancellationToken cancellationToken)
    {
        var spec = CustomAttendancePlanner.Validate(command.Request);
        var (employees, plan) = await BuildPlanAsync(spec, command.Request, cancellationToken);

        var directory = await employeeDirectory.GetEmployeesByIdAsync(spec.CompanyId, cancellationToken);
        var now = BusinessTime.NowOffset;

        var batch = new CustomAttendanceBatch
        {
            Id = Guid.NewGuid(),
            CompanyId = spec.CompanyId,
            FromDate = spec.FromDate,
            ToDate = spec.ToDate,
            Category = spec.Category,
            Mode = spec.Mode,
            InTime = spec.InTime,
            OutTime = spec.OutTime,
            Status = spec.Status,
            Reason = spec.Reason,
            SkipWeeklyOff = spec.SkipWeeklyOff,
            SkipHolidays = spec.SkipHolidays,
            OverwriteExisting = spec.OverwriteExisting,
            EmployeeCount = employees.Count,
            CreatedBy = command.AdminId,
            CreatedAt = now
        };

        foreach (var item in plan.Where(p => p.Action != CustomAttendanceAction.Skip))
        {
            var attendance = item.Existing;
            var wasCreated = attendance is null;
            string? previous = null;

            if (attendance is null)
            {
                attendance = new DailyAttendance
                {
                    Id = Guid.NewGuid(),
                    CompanyId = spec.CompanyId,
                    EmployeeId = item.Employee.Id,
                    PunchNumber = item.Employee.PunchNumber,
                    EmployeeID = item.Employee.EmployeeID,
                    AttendanceDate = item.Date,
                    CreatedAt = now,
                    CreatedBy = command.AdminId
                };
                db.DailyAttendances.Add(attendance);
                batch.CreatedCount++;
            }
            else
            {
                previous = JsonSerializer.Serialize(DailyAttendanceSnapshot.From(attendance), SnapshotJson);
                attendance.UpdatedAt = now;
                attendance.UpdatedBy = command.AdminId;
                batch.UpdatedCount++;
            }

            ApplyToAttendance(attendance, spec, item, batch.Id);

            var isOtEnabled = directory.TryGetValue(item.Employee.Id, out var entry) && entry.IsOtEnabled;
            processingService.Process(attendance, Array.Empty<AttendancePunchInput>(), item.Evaluation, isOtEnabled);
            attendance.Remarks = spec.RemarksText;

            batch.Items.Add(new CustomAttendanceBatchItem
            {
                Id = Guid.NewGuid(),
                BatchId = batch.Id,
                CompanyId = spec.CompanyId,
                EmployeeId = item.Employee.Id,
                EmployeeID = item.Employee.EmployeeID,
                AttendanceDate = item.Date,
                DailyAttendanceId = attendance.Id,
                WasCreated = wasCreated,
                PreviousStateJson = previous,
                ResultStatus = attendance.Status
            });
        }

        batch.SkippedCount = plan.Count(p => p.Action == CustomAttendanceAction.Skip);
        if (batch.Items.Count == 0)
        {
            throw new InvalidOperationException(
                "Nothing to apply: every employee/day in the selection was skipped.");
        }

        db.CustomAttendanceBatches.Add(batch);
        await db.SaveChangesAsync(cancellationToken);

        return new CustomAttendanceApplyResultDto(
            batch.Id,
            employees.Count,
            batch.CreatedCount,
            batch.UpdatedCount,
            batch.SkippedCount,
            SkipBreakdown(plan));
    }

    public async Task<CustomAttendanceBatchPageDto> Handle(
        GetCustomAttendanceBatchesQuery query,
        CancellationToken cancellationToken)
    {
        var page = Math.Max(1, query.Page);
        var pageSize = Math.Clamp(query.PageSize, 1, 100);
        var source = db.CustomAttendanceBatches.AsNoTracking().Where(b => b.CompanyId == query.CompanyId);
        var total = await source.CountAsync(cancellationToken);
        var items = await source
            .OrderByDescending(b => b.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);
        return new CustomAttendanceBatchPageDto(items.Select(ToDto).ToList(), page, pageSize, total);
    }

    public async Task<CustomAttendanceBatchDetailDto?> Handle(
        GetCustomAttendanceBatchQuery query,
        CancellationToken cancellationToken)
    {
        var batch = await db.CustomAttendanceBatches.AsNoTracking()
            .Include(b => b.Items)
            .FirstOrDefaultAsync(b => b.Id == query.BatchId && b.CompanyId == query.CompanyId, cancellationToken);
        if (batch is null) return null;

        var items = batch.Items
            .OrderBy(i => i.EmployeeID, StringComparer.OrdinalIgnoreCase)
            .ThenBy(i => i.AttendanceDate)
            .Select(i => new CustomAttendanceBatchItemDto(
                i.Id,
                i.EmployeeId,
                i.EmployeeID,
                i.AttendanceDate,
                i.DailyAttendanceId,
                i.WasCreated,
                ReadSnapshot(i.PreviousStateJson)?.Status.ToString(),
                i.ResultStatus.ToString()))
            .ToList();
        return new CustomAttendanceBatchDetailDto(ToDto(batch), items);
    }

    public async Task<CustomAttendanceRevertResultDto> Handle(
        RevertCustomAttendanceBatchCommand command,
        CancellationToken cancellationToken)
    {
        var batch = await db.CustomAttendanceBatches
            .Include(b => b.Items)
            .FirstOrDefaultAsync(b => b.Id == command.BatchId && b.CompanyId == command.CompanyId, cancellationToken)
            ?? throw new InvalidOperationException("Custom attendance batch not found.");
        if (batch.IsReverted)
            throw new InvalidOperationException("This batch has already been reverted.");

        var rows = await db.DailyAttendances
            .Where(a => a.CompanyId == command.CompanyId
                && a.AttendanceDate >= batch.FromDate && a.AttendanceDate <= batch.ToDate
                && a.CustomBatchId == batch.Id)
            .ToListAsync(cancellationToken);
        var byId = rows.ToDictionary(a => a.Id);

        var reverted = 0;
        var skipped = 0;
        var messages = new List<string>();
        var now = BusinessTime.NowOffset;

        foreach (var item in batch.Items)
        {
            if (!byId.TryGetValue(item.DailyAttendanceId, out var attendance))
            {
                skipped++;
                messages.Add($"{item.EmployeeID} {item.AttendanceDate:yyyy-MM-dd}: changed by a later entry, left as is.");
                continue;
            }

            if (attendance.IsPayrollLocked || attendance.IsApproved)
            {
                skipped++;
                messages.Add($"{item.EmployeeID} {item.AttendanceDate:yyyy-MM-dd}: " +
                    (attendance.IsPayrollLocked ? "payroll locked." : "approved."));
                continue;
            }

            if (item.WasCreated)
            {
                db.DailyAttendances.Remove(attendance);
            }
            else
            {
                var snapshot = ReadSnapshot(item.PreviousStateJson);
                if (snapshot is null)
                {
                    skipped++;
                    messages.Add($"{item.EmployeeID} {item.AttendanceDate:yyyy-MM-dd}: no previous state stored.");
                    continue;
                }

                snapshot.RestoreTo(attendance);
                attendance.UpdatedAt = now;
                attendance.UpdatedBy = command.AdminId;
            }

            reverted++;
        }

        batch.IsReverted = true;
        batch.RevertedAt = now;
        batch.RevertedBy = command.AdminId;
        await db.SaveChangesAsync(cancellationToken);

        return new CustomAttendanceRevertResultDto(batch.Id, reverted, skipped, messages);
    }

    private static void ApplyToAttendance(
        DailyAttendance attendance,
        CustomAttendanceSpec spec,
        CustomAttendancePlanItem item,
        Guid batchId)
    {
        // Manual flags pin the times so later device-punch reprocessing keeps them.
        attendance.InTime = item.NewInTime;
        attendance.OutTime = item.NewOutTime;
        attendance.InPunchId = null;
        attendance.OutPunchId = null;
        attendance.IsManualIn = true;
        attendance.IsManualOut = item.NewOutTime.HasValue || spec.Mode == CustomAttendanceMode.Status;
        attendance.IsManualAdjusted = true;
        attendance.ManualStatus = item.ForcedStatus;
        attendance.CustomBatchId = batchId;
    }

    private async Task<(IReadOnlyList<AttendanceEmployeeProfile> Employees, List<CustomAttendancePlanItem> Plan)>
        BuildPlanAsync(CustomAttendanceSpec spec, CustomAttendanceRequest request, CancellationToken cancellationToken)
    {
        var filter = new AttendanceEmployeeFilter(
            spec.CompanyId,
            request.DepartmentId,
            request.SectionId,
            request.DesignationId,
            request.GroupId,
            string.IsNullOrWhiteSpace(request.LineName) ? null : request.LineName.Trim());
        var profiles = await employeeQuery.GetProfilesAsync(filter, cancellationToken);
        IEnumerable<AttendanceEmployeeProfile> selected = profiles.Values;

        var explicitIds = (request.EmployeeIDs ?? [])
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => id.Trim())
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (explicitIds.Count > 0)
        {
            selected = selected.Where(p => explicitIds.Contains(p.EmployeeID));
        }

        var employees = selected
            .OrderBy(p => p.EmployeeID, StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (explicitIds.Count > 0)
        {
            var missing = explicitIds
                .Except(employees.Select(e => e.EmployeeID), StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (missing.Count > 0)
                throw new InvalidOperationException(
                    $"Employees not found for the selected filters: {string.Join(", ", missing.Take(10))}" +
                    (missing.Count > 10 ? $" (+{missing.Count - 10} more)" : string.Empty));
        }

        if (employees.Count == 0)
            throw new InvalidOperationException("No employees match the selection.");

        var days = CustomAttendancePlanner.EachDay(spec.FromDate, spec.ToDate).ToList();
        var cells = (long)employees.Count * days.Count;
        if (cells > CustomAttendancePlanner.MaxCells)
            throw new InvalidOperationException(
                $"Selection covers {cells:N0} employee-days; the limit is {CustomAttendancePlanner.MaxCells:N0}. " +
                "Narrow the employees or the date range.");

        var employeeIds = employees.Select(e => e.Id).ToHashSet();
        var existing = (await db.DailyAttendances
                .Where(a => a.CompanyId == spec.CompanyId
                    && a.AttendanceDate >= spec.FromDate
                    && a.AttendanceDate <= spec.ToDate)
                .ToListAsync(cancellationToken))
            .Where(a => employeeIds.Contains(a.EmployeeId))
            .ToDictionary(a => (a.EmployeeId, a.AttendanceDate.Date));

        var plan = new List<CustomAttendancePlanItem>(employees.Count * days.Count);
        foreach (var day in days)
        {
            var evaluations = (await shiftClient.GetShiftEvaluationsAsync(
                    spec.CompanyId, employeeIds, day, cancellationToken))
                .GroupBy(e => e.EmployeeId)
                .ToDictionary(g => g.Key, g => g.First());

            foreach (var employee in employees)
            {
                var evaluation = evaluations.TryGetValue(employee.Id, out var found)
                    ? found
                    : ShiftEvaluationFallback.Create(spec.CompanyId, employee.Id, day);
                evaluation = ShiftEvaluationNormalizer.Normalize(evaluation);
                existing.TryGetValue((employee.Id, day), out var row);
                plan.Add(CustomAttendancePlanner.PlanDay(spec, employee, day, evaluation, row));
            }
        }

        return (employees, plan);
    }

    private static IReadOnlyList<CustomAttendanceSkipCountDto> SkipBreakdown(
        IEnumerable<CustomAttendancePlanItem> plan) =>
        plan.Where(p => p.SkipReason is not null)
            .GroupBy(p => p.SkipReason!)
            .Select(g => new CustomAttendanceSkipCountDto(g.Key, g.Count()))
            .OrderByDescending(s => s.Count)
            .ToList();

    private static DailyAttendanceSnapshot? ReadSnapshot(string? json) =>
        string.IsNullOrWhiteSpace(json)
            ? null
            : JsonSerializer.Deserialize<DailyAttendanceSnapshot>(json, SnapshotJson);

    private static CustomAttendanceBatchDto ToDto(CustomAttendanceBatch b) => new(
        b.Id,
        b.FromDate,
        b.ToDate,
        b.Category.ToString(),
        b.Mode.ToString(),
        CustomAttendancePlanner.FormatTime(b.InTime),
        CustomAttendancePlanner.FormatTime(b.OutTime),
        b.Status?.ToString(),
        b.Reason,
        b.SkipWeeklyOff,
        b.SkipHolidays,
        b.OverwriteExisting,
        b.EmployeeCount,
        b.CreatedCount,
        b.UpdatedCount,
        b.SkippedCount,
        b.IsReverted,
        b.RevertedAt,
        b.CreatedBy,
        b.CreatedAt);
}
