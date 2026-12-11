using AttendanceService.Application.Features.Workforce;
using AttendanceService.Infrastructure.Persistence.HrRead;
using Microsoft.EntityFrameworkCore;

namespace AttendanceService.Infrastructure.Services;

/// <summary>OT rate from HR's current salary: basic ÷ 208 × 2 (Bangladesh Labour Act §108).</summary>
public sealed class HrSalaryOtRateProvider(HrReadDbContext hr) : IEmployeeOtRateProvider
{
    public async Task<IReadOnlyDictionary<Guid, decimal>> GetOtRatesAsync(Guid companyId, CancellationToken cancellationToken = default)
    {
        var rows = await hr.EmployeeSalaryInfos.AsNoTracking()
            .Where(s => s.CompanyId == companyId && s.IsCurrent && s.BasicSalary > 0)
            .Select(s => new { s.EmployeeId, s.BasicSalary })
            .ToListAsync(cancellationToken);
        return rows
            .GroupBy(r => r.EmployeeId)
            .ToDictionary(g => g.Key, g => Math.Round(g.First().BasicSalary / 208m * 2m, 2));
    }
}
