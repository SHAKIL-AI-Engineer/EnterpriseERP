using AttendanceService.Application.Common.Interfaces;
using PayrollService.Application;

namespace EnterpriseERP.Platform.Host.Integration;

/// <summary>
/// Night and holiday bill rates for the attendance bill sheets, read in-process from the company's payroll policy
/// (per designation), so the daily sheet and salary use the same amounts.
/// </summary>
public sealed class PayrollPolicyBillRateProvider(IPolicyResolver policyResolver) : IBillRateProvider
{
    public async Task<BillRateCard> GetAsync(Guid companyId, DateOnly date, CancellationToken cancellationToken = default)
    {
        var resolved = await policyResolver.TryResolveAsync(companyId, date, cancellationToken);
        if (resolved is null)
        {
            return BillRateCard.Defaults;
        }

        var card = PayrollPolicyRules.RateCard(resolved.Template);
        return new BillRateCard(
            card.DefaultNightBillRate,
            card.DefaultHolidayBillRate,
            card.NightBillPayMode,
            card.HolidayBillPayMode,
            card.ByDesignation.ToDictionary(
                x => BillRateCard.Key(x.Value.Designation),
                x => new DesignationBillRate(x.Value.NightBillRate, x.Value.HolidayBillRate)));
    }
}
