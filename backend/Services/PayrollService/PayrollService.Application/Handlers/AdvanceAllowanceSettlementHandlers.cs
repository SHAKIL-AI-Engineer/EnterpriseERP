using MediatR;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

using Erp.BuildingBlocks.SharedKernel;

namespace PayrollService.Application.Handlers;

public sealed class FinalSettlementHandlers(IPayrollDbContext db, IFinalSettlementService finalSettlementService, IIntegrationEventPublisher publisher) :
    IRequestHandler<GenerateFinalSettlementCommand, ApiResponse<FinalSettlementDto>>,
    IRequestHandler<ApproveFinalSettlementCommand, ApiResponse<FinalSettlementDto>>,
    IRequestHandler<GetFinalSettlementQuery, ApiResponse<IReadOnlyList<FinalSettlementDto>>>
{
    public async Task<ApiResponse<FinalSettlementDto>> Handle(GenerateFinalSettlementCommand command, CancellationToken cancellationToken)
    {
        var r = command.Request;
        var settlement = new FinalSettlement
        {
            CompanyId = r.CompanyId,
            EmployeeId = r.EmployeeId,
            SettlementDate = r.SettlementDate,
            LastWorkingDate = r.LastWorkingDate,
            SalaryPayable = r.SalaryPayable,
            EarnLeaveAmount = r.EarnLeaveAmount,
            ServiceBenefitAmount = r.ServiceBenefitAmount,
            GratuityAmount = r.GratuityAmount,
            AdvanceDeduction = r.AdvanceDeduction,
            OtherDeduction = r.OtherDeduction,
        };
        settlement.NetPayable = finalSettlementService.CalculateNetPayable(settlement);
        db.Add(settlement);
        await db.SaveChangesAsync(cancellationToken);
        return ApiResponse<FinalSettlementDto>.Ok(settlement.ToDto(), "Final settlement generated.");
    }

    public async Task<ApiResponse<FinalSettlementDto>> Handle(ApproveFinalSettlementCommand command, CancellationToken cancellationToken)
    {
        var settlement = db.FinalSettlements.FirstOrDefault(x => x.Id == command.Id);
        if (settlement is null) return ApiResponse<FinalSettlementDto>.Fail("Final settlement not found.");
        if (settlement.Status != "Pending") return ApiResponse<FinalSettlementDto>.Fail("Only pending settlements can be reviewed.");
        settlement.Status = "Approved";
        settlement.ApprovedBy = command.ApprovedBy;
        settlement.ApprovedAt = BusinessTime.Now;
        await db.SaveChangesAsync(cancellationToken);
        await publisher.PublishAsync(new FinalSettlementApprovedEvent(settlement.CompanyId, settlement.EmployeeId, settlement.Id, settlement.NetPayable), cancellationToken);
        return ApiResponse<FinalSettlementDto>.Ok(settlement.ToDto(), "Final settlement approved.");
    }

    public Task<ApiResponse<IReadOnlyList<FinalSettlementDto>>> Handle(GetFinalSettlementQuery query, CancellationToken cancellationToken)
    {
        var result = db.FinalSettlements
            .Where(x => x.CompanyId == query.CompanyId && (!query.EmployeeId.HasValue || x.EmployeeId == query.EmployeeId))
            .OrderByDescending(x => x.SettlementDate)
            .Select(x => x.ToDto())
            .ToList();
        return Task.FromResult(ApiResponse<IReadOnlyList<FinalSettlementDto>>.Ok(result));
    }
}
