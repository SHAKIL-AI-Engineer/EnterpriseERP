using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application.Handlers;

/// <summary>
/// Create, edit, activate/deactivate and preview payroll policy templates. Every save bumps the version and
/// stores a full snapshot in PayrollPolicyTemplateHistory; payroll runs already record the code, version and
/// snapshot they were processed with, so history stays traceable after a policy changes.
/// </summary>
public sealed class PayrollPolicyEditorHandlers(
    IPayrollDbContext db,
    ISalaryStructureCalculator salaryStructureCalculator,
    IPayrollCalculationService payrollCalculationService) :
    IRequestHandler<CreatePayrollPolicyTemplateCommand, ApiResponse<PayrollPolicyTemplateDto>>,
    IRequestHandler<UpdatePayrollPolicyTemplateCommand, ApiResponse<PayrollPolicyTemplateDto>>,
    IRequestHandler<UpdatePayrollPolicyBonusCommand, ApiResponse<PayrollPolicyTemplateDto>>,
    IRequestHandler<SetPayrollPolicyTemplateStatusCommand, ApiResponse<PayrollPolicyTemplateDto>>,
    IRequestHandler<GetPayrollPolicyTemplateHistoryQuery, ApiResponse<IReadOnlyList<PayrollPolicyHistoryDto>>>,
    IRequestHandler<PreviewPayrollPolicyCalculationQuery, ApiResponse<PolicyPreviewResultDto>>
{
    public async Task<ApiResponse<PayrollPolicyTemplateDto>> Handle(CreatePayrollPolicyTemplateCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var errors = PayrollPolicyRules.Validate(request, isCreate: true);
        if (errors.Count > 0)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail(errors[0], [.. errors]);
        }

        var code = PayrollPolicyRules.NormalizeCode(request.PolicyCode);
        if (db.PayrollPolicyTemplates.Any(x => x.PolicyCode == code))
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail($"A policy with code {code} already exists.");
        }

        var now = BusinessTime.Now;
        var template = new PayrollPolicyTemplate
        {
            PolicyCode = code,
            Version = 1,
            Status = "Active",
            CreatedAt = now,
            CreatedBy = command.UserId,
        };
        PayrollPolicyRules.Apply(request, template);
        db.Add(template);
        db.Add(History(template, "Created", command.UserId, now));
        await db.SaveChangesAsync(cancellationToken);

        return ApiResponse<PayrollPolicyTemplateDto>.Ok(PayrollPolicyRules.ToDto(template), "Payroll policy created.");
    }

    public async Task<ApiResponse<PayrollPolicyTemplateDto>> Handle(UpdatePayrollPolicyTemplateCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var template = db.PayrollPolicyTemplates.FirstOrDefault(x => x.Id == command.Id);
        if (template is null)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail("Payroll policy not found.");
        }

        if (request.ExpectedVersion is { } expected && expected != template.Version)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail(
                $"This policy was changed by someone else (now version {template.Version}). Reload and try again.");
        }

        var errors = PayrollPolicyRules.Validate(request, isCreate: false);
        if (errors.Count > 0)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail(errors[0], [.. errors]);
        }

        var before = PayrollPolicyRules.Snapshot(template);
        PayrollPolicyRules.Apply(request, template);
        if (PayrollPolicyRules.Snapshot(template) == before)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Ok(PayrollPolicyRules.ToDto(template, AssignedCount(template.Id)), "No changes to save.");
        }

        if (string.Equals(template.OtBase, "Fixed", StringComparison.OrdinalIgnoreCase) && template.AllowOvertime &&
            db.CompanyPayrollPolicyAssignments.Any(x => x.PolicyTemplateId == template.Id && x.IsActive &&
                                                        (x.FixedOvertimeRate == null || x.FixedOvertimeRate <= 0)))
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail(
                "A company using this policy has no fixed OT rate. Reassign it with a fixed OT rate before switching OT to Fixed.");
        }

        var now = BusinessTime.Now;
        template.Version++;
        template.UpdatedAt = now;
        template.UpdatedBy = command.UserId;
        db.Add(History(template, "Updated", command.UserId, now));
        await db.SaveChangesAsync(cancellationToken);

        return ApiResponse<PayrollPolicyTemplateDto>.Ok(
            PayrollPolicyRules.ToDto(template, AssignedCount(template.Id)),
            $"Payroll policy saved as version {template.Version}.");
    }

    /// <summary>
    /// Attendance bonus, night bill and holiday bill (with their designation rates) change in place: the policy keeps
    /// its version. Every other setting in the request is ignored. The change is still written to the history.
    /// </summary>
    public async Task<ApiResponse<PayrollPolicyTemplateDto>> Handle(UpdatePayrollPolicyBonusCommand command, CancellationToken cancellationToken)
    {
        var request = command.Request;
        var template = db.PayrollPolicyTemplates.FirstOrDefault(x => x.Id == command.Id);
        if (template is null)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail("Payroll policy not found.");
        }

        if (request.ExpectedVersion is { } expected && expected != template.Version)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail(
                $"This policy was changed by someone else (now version {template.Version}). Reload and try again.");
        }

        var errors = PayrollPolicyRules.Validate(request, isCreate: false);
        if (errors.Count > 0)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail(errors[0], [.. errors]);
        }

        var before = PayrollPolicyRules.Snapshot(template);
        var incoming = PayrollPolicyRules.FromRequest(request);
        template.AllowAttendanceBonus = incoming.AllowAttendanceBonus;
        template.AttendanceBonusAmount = incoming.AttendanceBonusAmount;
        template.AllowedLateDaysForBonus = incoming.AllowedLateDaysForBonus;
        template.NightBillRatePerDay = incoming.NightBillRatePerDay;
        template.HolidayBillRatePerDay = incoming.HolidayBillRatePerDay;
        template.NightBillPayMode = incoming.NightBillPayMode;
        template.HolidayBillPayMode = incoming.HolidayBillPayMode;
        template.AllowNightBill = incoming.AllowNightBill;
        template.DesignationRatesJson = incoming.DesignationRatesJson;

        if (PayrollPolicyRules.Snapshot(template) == before)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Ok(PayrollPolicyRules.ToDto(template, AssignedCount(template.Id)), "No changes to save.");
        }

        var now = BusinessTime.Now;
        template.UpdatedAt = now;
        template.UpdatedBy = command.UserId;
        db.Add(History(template, "Bonus updated", command.UserId, now));
        await db.SaveChangesAsync(cancellationToken);

        return ApiResponse<PayrollPolicyTemplateDto>.Ok(
            PayrollPolicyRules.ToDto(template, AssignedCount(template.Id)),
            $"Attendance bonus and bills updated (still version {template.Version}).");
    }

    public async Task<ApiResponse<PayrollPolicyTemplateDto>> Handle(SetPayrollPolicyTemplateStatusCommand command, CancellationToken cancellationToken)
    {
        var status = PayrollPolicyRules.Statuses.FirstOrDefault(s => string.Equals(s, command.Status?.Trim(), StringComparison.OrdinalIgnoreCase));
        if (status is null)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail("Status must be Active or Inactive.");
        }

        var template = db.PayrollPolicyTemplates.FirstOrDefault(x => x.Id == command.Id);
        if (template is null)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail("Payroll policy not found.");
        }

        var assigned = AssignedCount(template.Id);
        if (template.Status == status)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Ok(PayrollPolicyRules.ToDto(template, assigned), $"Policy is already {status}.");
        }

        if (status == "Inactive" && assigned > 0)
        {
            return ApiResponse<PayrollPolicyTemplateDto>.Fail(
                $"This policy is assigned to {assigned} compan{(assigned == 1 ? "y" : "ies")}. Assign them another policy before deactivating it.");
        }

        var now = BusinessTime.Now;
        template.Status = status;
        template.Version++;
        template.UpdatedAt = now;
        template.UpdatedBy = command.UserId;
        db.Add(History(template, status == "Active" ? "Activated" : "Deactivated", command.UserId, now));
        await db.SaveChangesAsync(cancellationToken);

        return ApiResponse<PayrollPolicyTemplateDto>.Ok(PayrollPolicyRules.ToDto(template, assigned), $"Policy {status.ToLowerInvariant()}.");
    }

    public Task<ApiResponse<IReadOnlyList<PayrollPolicyHistoryDto>>> Handle(GetPayrollPolicyTemplateHistoryQuery query, CancellationToken cancellationToken)
    {
        IReadOnlyList<PayrollPolicyHistoryDto> rows = db.PayrollPolicyTemplateHistory
            .Where(x => x.PolicyTemplateId == query.Id)
            .OrderByDescending(x => x.Version)
            .ThenByDescending(x => x.ChangedAt)
            .Select(x => new PayrollPolicyHistoryDto(x.Id, x.Version, x.Action, x.ChangedBy, x.ChangedAt, x.SnapshotJson))
            .ToList();
        return Task.FromResult(ApiResponse<IReadOnlyList<PayrollPolicyHistoryDto>>.Ok(rows));
    }

    public Task<ApiResponse<PolicyPreviewResultDto>> Handle(PreviewPayrollPolicyCalculationQuery query, CancellationToken cancellationToken)
    {
        var r = query.Request;
        var errors = PayrollPolicyRules.Validate(r.Policy, isCreate: false);
        if (r.GrossSalary <= 0) errors.Add("Gross salary must be greater than 0.");
        if (r.MonthNo is < 1 or > 12 || r.YearNo is < 2000 or > 2100) errors.Add("Choose a valid month.");
        if (r.AbsentDays < 0 || r.LateDays < 0 || r.OvertimeHours < 0) errors.Add("Days and hours cannot be negative.");
        if (errors.Count > 0)
        {
            return Task.FromResult(ApiResponse<PolicyPreviewResultDto>.Fail(errors[0], [.. errors]));
        }

        var template = PayrollPolicyRules.FromRequest(r.Policy);
        var assignment = new CompanyPayrollPolicyAssignment
        {
            PolicyTemplateId = template.Id,
            FixedOvertimeRate = r.FixedOvertimeRate,
            EffectiveFrom = new DateOnly(r.YearNo, r.MonthNo, 1),
            IsActive = true,
        };
        var settings = PolicyResolver.ToSettings(template, assignment) with { UseApprovedAttendanceOnly = false };
        var structure = salaryStructureCalculator.Calculate(r.GrossSalary, template);
        var salary = new EmployeeSalary
        {
            GrossSalary = structure.GrossSalary,
            BasicSalary = structure.BasicSalary,
            HouseRent = structure.HouseRent,
            MedicalAllowance = structure.MedicalAllowance,
            FoodAllowance = structure.FoodAllowance,
            ConveyanceAllowance = structure.ConveyanceAllowance,
            SalaryCalculationType = "Monthly",
        };
        var calendarDays = DateTime.DaysInMonth(r.YearNo, r.MonthNo);
        var absent = r.AbsentDays;
        // Payroll counts whole overtime hours (AttendanceSummary.OvertimeHours is an int).
        var otHours = (int)decimal.Floor(r.OvertimeHours);
        var attendance = new AttendanceSummary(
            Guid.Empty, Guid.Empty, r.YearNo, r.MonthNo, true,
            calendarDays, calendarDays, Math.Max(0, calendarDays - absent), absent,
            0, 0, r.LateDays, 0, 0,
            otHours * 60, otHours, 0, 0, 0);

        var calc = payrollCalculationService.Calculate(settings, salary, attendance, PayrollPolicyRules.Inputs(template), "Monthly");
        return Task.FromResult(ApiResponse<PolicyPreviewResultDto>.Ok(new PolicyPreviewResultDto(
            structure.GrossSalary, structure.BasicSalary, structure.HouseRent, structure.MedicalAllowance,
            structure.FoodAllowance, structure.ConveyanceAllowance,
            calc.TotalDays, calc.PerDaySalary, calc.PayableSalary, calc.OvertimeRate, calc.OvertimeAmount,
            calc.AbsentDeduction, calc.LateDeduction, calc.AttendanceBonusAmount,
            calc.TotalEarnings, calc.TotalDeduction, calc.NetSalary)));
    }

    private int AssignedCount(Guid templateId) =>
        db.CompanyPayrollPolicyAssignments.Count(x => x.PolicyTemplateId == templateId && x.IsActive);

    private static PayrollPolicyTemplateHistory History(PayrollPolicyTemplate t, string action, Guid? userId, DateTime at) => new()
    {
        PolicyTemplateId = t.Id,
        PolicyCode = t.PolicyCode,
        Version = t.Version,
        Action = action,
        SnapshotJson = PayrollPolicyRules.Snapshot(t),
        ChangedBy = userId,
        ChangedAt = at,
    };
}
