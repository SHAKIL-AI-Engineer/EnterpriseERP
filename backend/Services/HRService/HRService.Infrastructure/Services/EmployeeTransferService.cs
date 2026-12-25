using Erp.BuildingBlocks.CommonSecurity;
using Erp.BuildingBlocks.SharedKernel;
using HRService.Application.Employees;
using HRService.Domain.Entities;
using HRService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace HRService.Infrastructure.Services;

public sealed class EmployeeTransferService(HrDbContext db, IPlacementCatalog catalog, ITenantContext? tenant = null) : IEmployeeTransferService
{
    public const int MaxEmployees = 200;
    private const string ErrorCode = "INVALID_TRANSFER";

    public async Task<IReadOnlyList<TransferPlanDto>> PreviewAsync(TransferEmployeesRequest request, CancellationToken cancellationToken = default) =>
        (await PlanAsync(request, cancellationToken)).Select(p => p.Dto).ToList();

    public async Task<IReadOnlyList<TransferPlanDto>> TransferAsync(TransferEmployeesRequest request, CancellationToken cancellationToken = default)
    {
        var reason = request.Reason?.Trim();
        if (string.IsNullOrEmpty(reason)) throw Invalid("Enter the reason for the transfer.");
        if (reason.Length > 512) throw Invalid("The reason can be at most 512 characters.");

        var plans = await PlanAsync(request, cancellationToken);
        var failed = plans.Where(p => p.Dto.Error is not null).ToList();
        if (failed.Count > 0)
        {
            var more = failed.Count > 1 ? $" ({failed.Count - 1} more also can't be moved.)" : "";
            throw Invalid($"Nothing was saved. {failed[0].Dto.EmployeeCode}: {failed[0].Dto.Error}{more}");
        }

        var effective = request.EffectiveDate.Date;
        var now = BusinessTime.NowOffset;
        foreach (var plan in plans)
        {
            var employee = plan.Employee!;
            var to = plan.Dto.To!;
            // HR keeps its own copy of department and designation names; add the ones it hasn't seen.
            await EnsureCopiesAsync(to, employee.CompanyId, cancellationToken);

            foreach (var job in plan.Jobs)
            {
                job.IsCurrent = false;
                job.EffectiveTo = effective.AddDays(-1);
            }

            var transfer = new EmployeeTransfer
            {
                Id = Guid.NewGuid(),
                EmployeeId = employee.Id,
                EffectiveDate = effective,
                Reason = reason,
                CreatedAt = now,
                CreatedBy = tenant?.UserId,
            };
            var next = new EmployeeJobInfo
            {
                Id = Guid.NewGuid(),
                CompanyId = employee.CompanyId,
                EmployeeId = employee.Id,
                DepartmentId = to.DepartmentId,
                SectionId = to.SectionId,
                DesignationId = to.DesignationId,
                GradeId = to.GradeId,
                GroupId = plan.Jobs.FirstOrDefault()?.GroupId,
                SupervisorId = to.SupervisorId,
                WorkLocation = to.WorkLocation,
                EffectiveFrom = effective,
                IsCurrent = true,
            };
            transfer.SetPlacements(plan.Jobs.FirstOrDefault(), next);
            db.EmployeeTransfers.Add(transfer);
            db.EmployeeJobInfos.Add(next);
        }

        await db.SaveChangesAsync(cancellationToken);
        return plans.Select(p => p.Dto).ToList();
    }

    private sealed record Plan(TransferPlanDto Dto, Employee? Employee, List<EmployeeJobInfo> Jobs);

    private async Task<List<Plan>> PlanAsync(TransferEmployeesRequest request, CancellationToken ct)
    {
        var codes = (request.EmployeeCodes ?? [])
            .Select(c => c?.Trim() ?? "").Where(c => c.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (codes.Count == 0) throw Invalid("Choose at least one employee.");
        if (codes.Count > MaxEmployees) throw Invalid($"Move at most {MaxEmployees} employees at a time.");

        var effective = request.EffectiveDate.Date;
        // Placements change as soon as they are saved, so a future date would move people early.
        if (effective > BusinessTime.Now.Date) throw Invalid("The effective date can't be in the future. Record the transfer on or after the day it happens.");

        PlacementSection? section = null;
        if (request.SectionId is Guid sectionId)
        {
            section = await catalog.GetSectionAsync(sectionId, ct);
            if (section is null || section.CompanyId != request.CompanyId) throw Invalid("The new section was not found in this company.");
        }

        Grade? grade = null;
        if (request.GradeId is Guid gradeId)
            grade = await db.Grades.AsNoTracking().FirstOrDefaultAsync(g => g.Id == gradeId, ct) ?? throw Invalid("The new grade was not found.");

        Employee? supervisor = null;
        if (!string.IsNullOrWhiteSpace(request.SupervisorCode))
        {
            var code = request.SupervisorCode.Trim();
            supervisor = await db.Employees.AsNoTracking().FirstOrDefaultAsync(
                e => e.CompanyId == request.CompanyId && e.EmployeeID == code && !e.IsDeleted && e.Status == "Active", ct)
                ?? throw Invalid($"No active employee has the ID {code} to be the supervisor.");
        }

        var employees = (await db.Employees
                .Where(e => e.CompanyId == request.CompanyId && codes.Contains(e.EmployeeID) && !e.IsDeleted)
                .ToListAsync(ct))
            .ToDictionary(e => e.EmployeeID, StringComparer.OrdinalIgnoreCase);
        var ids = employees.Values.Select(e => e.Id).ToList();
        var jobs = (await db.EmployeeJobInfos
                .Where(j => j.IsCurrent && ids.Contains(j.EmployeeId))
                .OrderByDescending(j => j.EffectiveFrom)
                .ToListAsync(ct))
            .ToLookup(j => j.EmployeeId);
        var names = await PlacementNames.LoadAsync(db, jobs.SelectMany(g => g).Select(PlacementNames.Ids), ct);

        var designations = new Dictionary<Guid, IReadOnlyList<PlacementDesignation>>();
        async Task<IReadOnlyList<PlacementDesignation>> DesignationsIn(Guid id) =>
            designations.TryGetValue(id, out var list) ? list : designations[id] = await catalog.GetDesignationsAsync(id, ct);
        var lines = new Dictionary<Guid, IReadOnlyList<string>>();
        async Task<IReadOnlyList<string>> LinesIn(Guid id) =>
            lines.TryGetValue(id, out var list) ? list : lines[id] = await catalog.GetLineNamesAsync(id, ct);

        var plans = new List<Plan>();
        foreach (var code in codes)
        {
            if (!employees.TryGetValue(code, out var employee))
            {
                plans.Add(new Plan(new TransferPlanDto { EmployeeCode = code, Error = "No employee has this ID in this company." }, null, []));
                continue;
            }

            var current = jobs[employee.Id].ToList();
            var job = current.FirstOrDefault();
            var from = names.Describe(PlacementNames.Ids(job));
            var to = from;
            string? note = null;
            string? error = null;

            var sectionChanged = section is not null && section.Id != from.SectionId;
            if (section is not null)
                to = to with { DepartmentId = section.DepartmentId, DepartmentName = section.DepartmentName, SectionId = section.Id, SectionName = section.Name };

            if (request.DesignationId is Guid designationId)
            {
                var match = to.SectionId is Guid s ? (await DesignationsIn(s)).FirstOrDefault(d => d.Id == designationId) : null;
                if (match is null) error = $"The new designation doesn't belong to {to.SectionName ?? "this employee's section"}.";
                else to = to with { DesignationId = match.Id, DesignationName = match.Name };
            }
            else if (sectionChanged && from.DesignationId is not null)
            {
                // Designations belong to a section: keep the title, using the new section's entry for it.
                var match = (await DesignationsIn(section!.Id)).FirstOrDefault(d => SameName(d.Name, from.DesignationName));
                if (match is null) error = $"{section.Name} has no \"{from.DesignationName}\" designation. Choose the new designation.";
                else to = to with { DesignationId = match.Id, DesignationName = match.Name };
            }

            if (grade is not null) to = to with { GradeId = grade.Id, GradeName = grade.Name };

            if (request.WorkLocation is not null)
            {
                var line = request.WorkLocation.Trim();
                if (line.Length == 0) to = to with { WorkLocation = null };
                else if (to.SectionId is Guid s && (await LinesIn(s)).FirstOrDefault(l => SameName(l, line)) is { } match) to = to with { WorkLocation = match };
                else error ??= $"{to.SectionName ?? "The section"} has no line called {line}.";
            }
            else if (sectionChanged && from.WorkLocation is not null
                     && from.SectionId is Guid old && (await LinesIn(old)).Any(l => SameName(l, from.WorkLocation))
                     && !(await LinesIn(section!.Id)).Any(l => SameName(l, from.WorkLocation)))
            {
                note = $"Line {from.WorkLocation} belongs to the old section, so it will be cleared. Choose a new line to set one.";
                to = to with { WorkLocation = null };
            }

            if (supervisor is not null)
            {
                if (supervisor.Id == employee.Id) error ??= "An employee can't be their own supervisor.";
                to = to with { SupervisorId = supervisor.Id, SupervisorName = supervisor.FullName };
            }

            if (!string.Equals(employee.Status, "Active", StringComparison.OrdinalIgnoreCase))
                error = $"Only active employees can be moved. This employee is {employee.Status}.";
            else if (error is null && SamePlacement(from, to))
                error = "This is the employee's current placement. Choose something to change.";
            else if (effective < employee.JoinDate.Date)
                error ??= $"The effective date is before the joining date ({employee.JoinDate:dd MMM yyyy}).";
            else if (job is not null && effective <= job.EffectiveFrom.Date)
                error ??= $"The current placement started on {job.EffectiveFrom:dd MMM yyyy}. Choose a later effective date.";

            plans.Add(new Plan(new TransferPlanDto
            {
                EmployeeCode = employee.EmployeeID,
                EmployeeEntityId = employee.Id,
                FullName = employee.FullName,
                CurrentSince = job?.EffectiveFrom,
                From = from,
                To = to,
                Note = note,
                Error = error,
            }, employee, current));
        }
        return plans;
    }

    private async Task EnsureCopiesAsync(PlacementDto to, Guid companyId, CancellationToken ct)
    {
        if (to.DepartmentId is Guid dept && db.Departments.Local.All(d => d.Id != dept) && !await db.Departments.AnyAsync(d => d.Id == dept, ct))
            db.Departments.Add(new Department { Id = dept, CompanyId = companyId, Name = to.DepartmentName ?? "", CreatedAt = BusinessTime.NowOffset });
        if (to.DesignationId is Guid desig && db.Designations.Local.All(d => d.Id != desig) && !await db.Designations.AnyAsync(d => d.Id == desig, ct))
            db.Designations.Add(new Designation { Id = desig, Name = to.DesignationName ?? "", CreatedAt = BusinessTime.NowOffset });
    }

    private static bool SamePlacement(PlacementDto a, PlacementDto b) =>
        a.DepartmentId == b.DepartmentId && a.SectionId == b.SectionId && a.DesignationId == b.DesignationId
        && a.GradeId == b.GradeId && a.SupervisorId == b.SupervisorId && SameName(a.WorkLocation, b.WorkLocation);

    private static bool SameName(string? a, string? b) =>
        string.Equals(a?.Trim() ?? "", b?.Trim() ?? "", StringComparison.OrdinalIgnoreCase);

    private static BusinessRuleException Invalid(string message) => new(ErrorCode, message);
}
