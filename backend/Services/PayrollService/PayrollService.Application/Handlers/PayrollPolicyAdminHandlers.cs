using MediatR;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

using Erp.BuildingBlocks.SharedKernel;

namespace PayrollService.Application.Handlers;

public sealed class PayrollPolicyAdminHandlers(
    IPayrollDbContext db,
    ISalaryStructureCalculator salaryStructureCalculator,
    IPayrollCalculationService payrollCalculationService) :
    IRequestHandler<GetPayrollPolicyTemplatesQuery, ApiResponse<IReadOnlyList<PayrollPolicyTemplateDto>>>,
    IRequestHandler<GetAdminCompanyPayrollPolicyQuery, ApiResponse<CompanyPayrollPolicyAssignmentDto?>>,
    IRequestHandler<GetCompanyPayrollPolicySummaryQuery, ApiResponse<CompanyPayrollPolicySummaryDto?>>,
    IRequestHandler<AssignCompanyPayrollPolicyCommand, ApiResponse<CompanyPayrollPolicyAssignmentDto>>,
    IRequestHandler<TestPayrollPolicyCalculationQuery, ApiResponse<PolicyTestCalculateResultDto>>
{
    public Task<ApiResponse<IReadOnlyList<PayrollPolicyTemplateDto>>> Handle(
        GetPayrollPolicyTemplatesQuery query,
        CancellationToken cancellationToken)
    {
        var assigned = db.CompanyPayrollPolicyAssignments
            .Where(x => x.IsActive)
            .Select(x => x.PolicyTemplateId)
            .ToList()
            .GroupBy(x => x)
            .ToDictionary(g => g.Key, g => g.Count());
        var templates = db.PayrollPolicyTemplates
            .Where(x => query.IncludeInactive || x.Status == "Active")
            .OrderBy(x => x.PolicyCode)
            .ToList()
            .Select(x => PayrollPolicyRules.ToDto(x, assigned.GetValueOrDefault(x.Id)))
            .ToList();
        return Task.FromResult(ApiResponse<IReadOnlyList<PayrollPolicyTemplateDto>>.Ok(templates));
    }

    public Task<ApiResponse<CompanyPayrollPolicyAssignmentDto?>> Handle(
        GetAdminCompanyPayrollPolicyQuery query,
        CancellationToken cancellationToken)
    {
        var assignment = GetActiveAssignment(query.CompanyId);
        return Task.FromResult(ApiResponse<CompanyPayrollPolicyAssignmentDto?>.Ok(
            assignment is null ? null : ToAssignmentDto(assignment)));
    }

    public async Task<ApiResponse<CompanyPayrollPolicySummaryDto?>> Handle(
        GetCompanyPayrollPolicySummaryQuery query,
        CancellationToken cancellationToken)
    {
        var resolved = await new PolicyResolver(db).TryResolveAsync(query.CompanyId, DateOnly.FromDateTime(BusinessTime.Now), cancellationToken);
        if (resolved is null)
        {
            return ApiResponse<CompanyPayrollPolicySummaryDto?>.Ok(null);
        }

        // The same rate card the bill sheets and salary processing use.
        var card = PayrollPolicyRules.RateCard(resolved.Template);
        var billRates = new CompanyBillRatesDto(
            card.DefaultNightBillRate,
            card.DefaultHolidayBillRate,
            card.NightBillPayMode,
            card.HolidayBillPayMode,
            card.ByDesignation.Values
                .Where(x => x.NightBillRate is not null || x.HolidayBillRate is not null)
                .OrderBy(x => x.Designation, StringComparer.OrdinalIgnoreCase)
                .Select(x => new DesignationBillRateDto(x.Designation, x.NightBillRate, x.HolidayBillRate))
                .ToList());

        return ApiResponse<CompanyPayrollPolicySummaryDto?>.Ok(new CompanyPayrollPolicySummaryDto(
            query.CompanyId,
            resolved.Template.PolicyCode,
            resolved.Template.PolicyName,
            resolved.Template.Version,
            resolved.Assignment.FixedOvertimeRate,
            resolved.Assignment.EffectiveFrom,
            billRates));
    }

    public async Task<ApiResponse<CompanyPayrollPolicyAssignmentDto>> Handle(
        AssignCompanyPayrollPolicyCommand command,
        CancellationToken cancellationToken)
    {
        var request = command.Request;
        var template = db.PayrollPolicyTemplates
            .FirstOrDefault(x => x.PolicyCode == request.PolicyCode && x.Status == "Active");
        if (template is null)
        {
            return ApiResponse<CompanyPayrollPolicyAssignmentDto>.Fail("Policy template not found.");
        }

        if (string.Equals(template.OtBase, "Fixed", StringComparison.OrdinalIgnoreCase) &&
            (!request.FixedOvertimeRate.HasValue || request.FixedOvertimeRate <= 0))
        {
            return ApiResponse<CompanyPayrollPolicyAssignmentDto>.Fail("Fixed overtime rate is required for this policy.");
        }

        foreach (var existing in db.CompanyPayrollPolicyAssignments
                     .Where(x => x.CompanyId == request.CompanyId && x.IsActive)
                     .ToList())
        {
            existing.IsActive = false;
        }

        var assignment = new CompanyPayrollPolicyAssignment
        {
            CompanyId = request.CompanyId,
            PolicyTemplateId = template.Id,
            FixedOvertimeRate = request.FixedOvertimeRate,
            EffectiveFrom = request.EffectiveFrom,
            IsActive = true,
            AssignedBy = request.AssignedBy,
            AssignedAt = BusinessTime.Now,
        };
        db.Add(assignment);
        await db.SaveChangesAsync(cancellationToken);

        assignment.PolicyTemplate = template;
        return ApiResponse<CompanyPayrollPolicyAssignmentDto>.Ok(ToAssignmentDto(assignment), "Company payroll policy assigned.");
    }

    public Task<ApiResponse<PolicyTestCalculateResultDto>> Handle(
        TestPayrollPolicyCalculationQuery query,
        CancellationToken cancellationToken)
    {
        var template = db.PayrollPolicyTemplates
            .FirstOrDefault(x => x.PolicyCode == query.PolicyCode && x.Status == "Active");
        if (template is null)
        {
            return Task.FromResult(ApiResponse<PolicyTestCalculateResultDto>.Fail("Policy template not found."));
        }

        var assignment = new CompanyPayrollPolicyAssignment
        {
            CompanyId = Guid.Empty,
            PolicyTemplateId = template.Id,
            FixedOvertimeRate = query.Request.FixedOvertimeRate,
            EffectiveFrom = DateOnly.FromDateTime(BusinessTime.Now),
            IsActive = true,
        };
        var settings = PolicyResolver.ToSettings(template, assignment);
        var month = new DateOnly(Math.Clamp(query.Request.YearNo, 2000, 2100), Math.Clamp(query.Request.MonthNo, 1, 12), 1);
        var structure = salaryStructureCalculator.Calculate(
            query.Request.GrossSalary, AllowanceScaleRules.ResolveAmounts(db, Guid.Empty, month, template));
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
        var attendance = new AttendanceSummary(
            Guid.Empty,
            Guid.Empty,
            query.Request.YearNo,
            query.Request.MonthNo,
            true,
            DateTime.DaysInMonth(query.Request.YearNo, query.Request.MonthNo),
            26,
            26,
            query.Request.AbsentDays,
            0,
            0,
            0,
            0,
            0,
            0,
            (int)query.Request.OvertimeHours,
            0,
            0,
            0);

        var calc = payrollCalculationService.Calculate(settings, salary, attendance, PayrollPolicyRules.Inputs(template), "Monthly");
        var result = new PolicyTestCalculateResultDto(
            structure.BasicSalary,
            structure.HouseRent,
            structure.MedicalAllowance,
            structure.FoodAllowance,
            structure.ConveyanceAllowance,
            calc.OvertimeRate,
            calc.OvertimeAmount,
            calc.AbsentDeduction,
            calc.NetSalary);

        return Task.FromResult(ApiResponse<PolicyTestCalculateResultDto>.Ok(result));
    }

    private CompanyPayrollPolicyAssignment? GetActiveAssignment(Guid companyId)
    {
        var assignment = db.CompanyPayrollPolicyAssignments
            .Where(x => x.CompanyId == companyId && x.IsActive)
            .OrderByDescending(x => x.EffectiveFrom)
            .ThenByDescending(x => x.AssignedAt)
            .FirstOrDefault();
        if (assignment is null)
        {
            return null;
        }

        assignment.PolicyTemplate = db.PayrollPolicyTemplates.FirstOrDefault(x => x.Id == assignment.PolicyTemplateId);
        return assignment.PolicyTemplate is null ? null : assignment;
    }

    private static CompanyPayrollPolicyAssignmentDto ToAssignmentDto(CompanyPayrollPolicyAssignment assignment)
    {
        var template = assignment.PolicyTemplate
            ?? throw new InvalidOperationException("Policy template is required.");
        return new CompanyPayrollPolicyAssignmentDto(
            assignment.Id,
            assignment.CompanyId,
            assignment.PolicyTemplateId,
            template.PolicyCode,
            template.PolicyName,
            template.Version,
            assignment.FixedOvertimeRate,
            assignment.EffectiveFrom,
            assignment.IsActive,
            assignment.AssignedAt);
    }
}
