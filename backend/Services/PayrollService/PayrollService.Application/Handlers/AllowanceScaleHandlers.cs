using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application.Handlers;

/// <summary>
/// Allowance scales: dated fixed allowances used to split gross salary. After every change the scope's
/// timeline is re-linked ("salary in last" = day before the next scale starts) and each change, including
/// automatic closes and reopens, is written to PayrollAllowanceScaleHistory.
/// </summary>
public sealed class AllowanceScaleHandlers(IPayrollDbContext db, ISalaryStructureCalculator calculator) :
    IRequestHandler<GetAllowanceScalesQuery, ApiResponse<IReadOnlyList<AllowanceScaleDto>>>,
    IRequestHandler<CreateAllowanceScaleCommand, ApiResponse<AllowanceScaleDto>>,
    IRequestHandler<UpdateAllowanceScaleCommand, ApiResponse<AllowanceScaleDto>>,
    IRequestHandler<SetAllowanceScaleStatusCommand, ApiResponse<AllowanceScaleDto>>,
    IRequestHandler<GetAllowanceScaleHistoryQuery, ApiResponse<IReadOnlyList<AllowanceScaleHistoryDto>>>,
    IRequestHandler<ResolveAllowanceScaleQuery, ApiResponse<AllowanceBreakupDto>>
{
    public Task<ApiResponse<IReadOnlyList<AllowanceScaleDto>>> Handle(GetAllowanceScalesQuery query, CancellationToken cancellationToken)
    {
        var rows = db.PayrollAllowanceScales
            .Where(x => x.CompanyId == query.CompanyId)
            .Where(x => query.IncludeInactive || x.Status == "Active")
            .OrderByDescending(x => x.EffectiveFrom)
            .ToList()
            .Select(AllowanceScaleRules.ToDto)
            .ToList();
        return Task.FromResult(ApiResponse<IReadOnlyList<AllowanceScaleDto>>.Ok(rows));
    }

    public async Task<ApiResponse<AllowanceScaleDto>> Handle(CreateAllowanceScaleCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var errors = AllowanceScaleRules.Validate(request);
        if (errors.Count > 0) return ApiResponse<AllowanceScaleDto>.Fail(errors[0], [.. errors]);

        var scope = ScopeScales(request.CompanyId);
        var conflict = Conflict(scope, request, exceptId: null);
        if (conflict is not null) return ApiResponse<AllowanceScaleDto>.Fail(conflict);

        var now = BusinessTime.Now;
        var scale = new PayrollAllowanceScale { Status = "Active", Version = 1, CreatedAt = now, CreatedBy = command.UserId };
        AllowanceScaleRules.Apply(request, scale);
        db.Add(scale);
        scope.Add(scale);

        var timeline = Relink(scope, command.UserId, now, exclude: scale);
        db.Add(History(scale, "Created", $"From {AllowanceScaleRules.MonthLabel(scale.EffectiveFrom)}, salary in last {AllowanceScaleRules.MonthLabel(scale.EffectiveTo)}", command.UserId, now));
        await db.SaveChangesAsync(cancellationToken);

        return ApiResponse<AllowanceScaleDto>.Ok(AllowanceScaleRules.ToDto(scale), Message("Allowance scale created.", timeline));
    }

    public async Task<ApiResponse<AllowanceScaleDto>> Handle(UpdateAllowanceScaleCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var scale = db.PayrollAllowanceScales.FirstOrDefault(x => x.Id == command.Id);
        if (scale is null) return ApiResponse<AllowanceScaleDto>.Fail("Allowance scale not found.");
        if (request.ExpectedVersion is { } expected && expected != scale.Version)
        {
            return ApiResponse<AllowanceScaleDto>.Fail(
                $"This allowance scale was changed by someone else (now version {scale.Version}). Reload and try again.");
        }

        if (request.CompanyId != scale.CompanyId)
        {
            return ApiResponse<AllowanceScaleDto>.Fail("A scale cannot be moved to another company. Create a new scale instead.");
        }

        var errors = AllowanceScaleRules.Validate(request);
        if (errors.Count > 0) return ApiResponse<AllowanceScaleDto>.Fail(errors[0], [.. errors]);

        var scope = ScopeScales(scale.CompanyId);
        var conflict = Conflict(scope, request, exceptId: scale.Id);
        if (conflict is not null) return ApiResponse<AllowanceScaleDto>.Fail(conflict);

        var before = AllowanceScaleRules.Snapshot(scale);
        AllowanceScaleRules.Apply(request, scale);
        if (AllowanceScaleRules.Snapshot(scale) == before)
        {
            return ApiResponse<AllowanceScaleDto>.Ok(AllowanceScaleRules.ToDto(scale), "No changes to save.");
        }

        var now = BusinessTime.Now;
        Touch(scale, command.UserId, now);
        var timeline = Relink(scope, command.UserId, now, exclude: scale);
        db.Add(History(scale, "Updated", Describe(scale), command.UserId, now));
        await db.SaveChangesAsync(cancellationToken);

        return ApiResponse<AllowanceScaleDto>.Ok(AllowanceScaleRules.ToDto(scale), Message("Allowance scale saved.", timeline));
    }

    public async Task<ApiResponse<AllowanceScaleDto>> Handle(SetAllowanceScaleStatusCommand command, CancellationToken cancellationToken)
    {
        var status = string.Equals(command.Status, "Inactive", StringComparison.OrdinalIgnoreCase) ? "Inactive"
            : string.Equals(command.Status, "Active", StringComparison.OrdinalIgnoreCase) ? "Active"
            : null;
        if (status is null) return ApiResponse<AllowanceScaleDto>.Fail("Status must be Active or Inactive.");

        var scale = db.PayrollAllowanceScales.FirstOrDefault(x => x.Id == command.Id);
        if (scale is null) return ApiResponse<AllowanceScaleDto>.Fail("Allowance scale not found.");
        if (scale.Status == status) return ApiResponse<AllowanceScaleDto>.Ok(AllowanceScaleRules.ToDto(scale), $"Already {status.ToLowerInvariant()}.");

        var scope = ScopeScales(scale.CompanyId);
        if (status == "Active" && scope.Any(x => x.Id != scale.Id && AllowanceScaleRules.IsActive(x) && x.EffectiveFrom == scale.EffectiveFrom))
        {
            return ApiResponse<AllowanceScaleDto>.Fail(
                $"Another active scale already starts in {AllowanceScaleRules.MonthLabel(scale.EffectiveFrom)}.");
        }

        var now = BusinessTime.Now;
        scale.Status = status;
        Touch(scale, command.UserId, now);
        if (status == "Inactive") scale.EffectiveTo = null;
        var timeline = Relink(scope, command.UserId, now, exclude: scale);
        db.Add(History(scale, status == "Active" ? "Activated" : "Deactivated", Describe(scale), command.UserId, now));
        await db.SaveChangesAsync(cancellationToken);

        return ApiResponse<AllowanceScaleDto>.Ok(
            AllowanceScaleRules.ToDto(scale),
            Message(status == "Active" ? "Allowance scale activated." : "Allowance scale deactivated.", timeline));
    }

    public Task<ApiResponse<IReadOnlyList<AllowanceScaleHistoryDto>>> Handle(GetAllowanceScaleHistoryQuery query, CancellationToken cancellationToken)
    {
        var rows = db.PayrollAllowanceScaleHistory
            .Where(x => x.ScaleId == query.Id)
            .OrderByDescending(x => x.ChangedAt)
            .ThenByDescending(x => x.Version)
            .ToList()
            .Select(x => new AllowanceScaleHistoryDto(x.Id, x.Version, x.Action, x.Summary, x.ChangedBy, x.ChangedAt, x.SnapshotJson))
            .ToList();
        return Task.FromResult(ApiResponse<IReadOnlyList<AllowanceScaleHistoryDto>>.Ok(rows));
    }

    public Task<ApiResponse<AllowanceBreakupDto>> Handle(ResolveAllowanceScaleQuery query, CancellationToken cancellationToken)
    {
        var date = query.Date;
        var candidates = db.PayrollAllowanceScales
            .Where(x => x.Status == "Active" && (x.CompanyId == null || x.CompanyId == query.CompanyId) && x.EffectiveFrom <= date)
            .ToList();
        var scale = AllowanceScaleRules.Resolve(candidates, query.CompanyId, date);

        AllowanceAmounts amounts;
        if (scale is not null)
        {
            amounts = AllowanceAmounts.FromScale(scale);
        }
        else
        {
            // No scale covers the date: fall back to the company's policy (or the first active policy).
            var template = query.CompanyId is { } companyId
                ? db.CompanyPayrollPolicyAssignments
                    .Where(x => x.CompanyId == companyId && x.IsActive && x.EffectiveFrom <= date)
                    .OrderByDescending(x => x.EffectiveFrom)
                    .Select(x => x.PolicyTemplate)
                    .FirstOrDefault()
                : null;
            template ??= db.PayrollPolicyTemplates.Where(x => x.Status == "Active").OrderBy(x => x.PolicyCode).FirstOrDefault();
            amounts = template is null ? new AllowanceAmounts(0, 0, 0, 1.5m) : AllowanceAmounts.FromPolicy(template);
        }

        var structure = calculator.Calculate(Math.Max(0, query.GrossSalary), amounts);
        return Task.FromResult(ApiResponse<AllowanceBreakupDto>.Ok(new AllowanceBreakupDto(
            amounts.Source, amounts.ScaleId, amounts.ScaleCode, amounts.ScaleName, amounts.EffectiveFrom, amounts.EffectiveTo,
            amounts.MedicalAllowance, amounts.ConveyanceAllowance, amounts.FoodAllowance, amounts.Total, amounts.BasicDivisor,
            structure.GrossSalary, structure.BasicSalary, structure.HouseRent)));
    }

    private List<PayrollAllowanceScale> ScopeScales(Guid? companyId) =>
        db.PayrollAllowanceScales.Where(x => x.CompanyId == companyId).ToList();

    private static string? Conflict(List<PayrollAllowanceScale> scope, UpsertAllowanceScaleRequest request, Guid? exceptId)
    {
        var code = AllowanceScaleRules.NormalizeCode(request.Code);
        if (scope.Any(x => x.Id != exceptId && x.Code == code))
        {
            return $"A scale with code {code} already exists.";
        }

        var month = AllowanceScaleRules.MonthStart(request.EffectiveFrom);
        var clash = scope.FirstOrDefault(x => x.Id != exceptId && AllowanceScaleRules.IsActive(x) && x.EffectiveFrom == month);
        return clash is null
            ? null
            : $"Scale {clash.Code} already starts in {AllowanceScaleRules.MonthLabel(month)}. Pick another month or edit that scale.";
    }

    /// <summary>Re-links the timeline and records every other scale whose "salary in last" moved.</summary>
    private List<string> Relink(List<PayrollAllowanceScale> scope, Guid? userId, DateTime now, PayrollAllowanceScale exclude)
    {
        var notes = new List<string>();
        foreach (var (scale, previous) in AllowanceScaleRules.RecalculateTimeline(scope))
        {
            if (scale.Id == exclude.Id) continue;
            Touch(scale, userId, now);
            var action = scale.EffectiveTo is null ? "Reopened" : "AutoClosed";
            var summary = $"Salary in last changed from {AllowanceScaleRules.MonthLabel(previous)} to {AllowanceScaleRules.MonthLabel(scale.EffectiveTo)}";
            db.Add(History(scale, action, summary, userId, now));
            notes.Add($"{scale.Code}: salary in last is now {AllowanceScaleRules.MonthLabel(scale.EffectiveTo)}");
        }

        return notes;
    }

    private static void Touch(PayrollAllowanceScale scale, Guid? userId, DateTime now)
    {
        scale.Version++;
        scale.UpdatedAt = now;
        scale.UpdatedBy = userId;
    }

    private static string Describe(PayrollAllowanceScale x) =>
        $"From {AllowanceScaleRules.MonthLabel(x.EffectiveFrom)}, salary in last {AllowanceScaleRules.MonthLabel(x.EffectiveTo)}; " +
        $"medical {x.MedicalAllowance:0.##}, transport {x.ConveyanceAllowance:0.##}, food {x.FoodAllowance:0.##}";

    private static string Message(string head, List<string> timeline) =>
        timeline.Count == 0 ? head : $"{head} {string.Join("; ", timeline)}.";

    private static PayrollAllowanceScaleHistory History(PayrollAllowanceScale x, string action, string? summary, Guid? userId, DateTime now) => new()
    {
        ScaleId = x.Id,
        Code = x.Code,
        Version = x.Version,
        Action = action,
        Summary = summary is { Length: > 300 } ? summary[..300] : summary,
        SnapshotJson = AllowanceScaleRules.Snapshot(x),
        ChangedBy = userId,
        ChangedAt = now,
    };
}
