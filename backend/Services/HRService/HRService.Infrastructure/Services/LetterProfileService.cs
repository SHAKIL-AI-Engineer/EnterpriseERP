using HRService.Application.Letters;
using HRService.Domain.Entities;
using HRService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace HRService.Infrastructure.Services;

public sealed class LetterProfileService(HrDbContext db) : ILetterProfileService
{
    public const int MaxBatch = 500;

    public async Task<IReadOnlyList<LetterProfileDto>> GetAsync(
        Guid companyId, IReadOnlyCollection<Guid> employeeIds, CancellationToken cancellationToken = default)
    {
        var ids = employeeIds.Distinct().Take(MaxBatch).ToList();
        if (ids.Count == 0) return [];

        var employees = await db.Employees.AsNoTracking()
            .Where(e => !e.IsDeleted && e.CompanyId == companyId && ids.Contains(e.Id))
            .Include(e => e.JobInfos.Where(j => j.IsCurrent)).ThenInclude(j => j.Department)
            .Include(e => e.JobInfos.Where(j => j.IsCurrent)).ThenInclude(j => j.Designation)
            .Include(e => e.JobInfos.Where(j => j.IsCurrent)).ThenInclude(j => j.Grade)
            .Include(e => e.SalaryInfos.Where(s => s.IsCurrent))
            .Include(e => e.Addresses)
            .AsSplitQuery()
            .ToListAsync(cancellationToken);

        var sections = await SectionNameResolver.ResolveAsync(
            db, employees.Select(e => e.JobInfos.FirstOrDefault()?.SectionId), cancellationToken);

        // Keep the caller's order so printed letters come out in the order selected.
        var order = ids.Select((id, i) => (id, i)).ToDictionary(x => x.id, x => x.i);
        return employees
            .OrderBy(e => order[e.Id])
            .Select(e => Map(e, sections))
            .ToList();
    }

    private static LetterProfileDto Map(Employee e, IReadOnlyDictionary<Guid, string> sections)
    {
        var job = e.JobInfos.FirstOrDefault();
        var salary = e.SalaryInfos.OrderByDescending(s => s.EffectiveFrom).FirstOrDefault();
        return new LetterProfileDto(
            e.Id, e.CompanyId, e.EmployeeID, e.PunchNumber, e.FullName, e.BanglaName,
            e.FatherNameEn, e.FatherNameBn, e.MotherNameEn, e.MotherNameBn,
            e.Gender, e.Religion, e.DateOfBirth, e.NationalId, e.Phone,
            e.JoinDate, e.EmploymentType, e.Status,
            job?.Department?.Name,
            job?.SectionId is { } sid ? sections.GetValueOrDefault(sid) : null,
            job?.Designation?.Name,
            job?.Grade?.Name,
            Address(e, "Present"),
            Address(e, "Permanent"),
            salary is null ? null : new LetterSalaryDto(
                salary.GrossSalary, salary.BasicSalary, salary.HouseRent, salary.MedicalAllowance,
                salary.ConveyanceAllowance, salary.FoodAllowance,
                Math.Round(salary.BasicSalary / 208m * 2m, 2),
                salary.EffectiveFrom));
    }

    private static string? Address(Employee e, string type)
    {
        var a = e.Addresses.FirstOrDefault(x => x.AddressType.Equals(type, StringComparison.OrdinalIgnoreCase));
        if (a is null) return null;
        var parts = new[] { a.AddressLine, a.PostOffice, a.Upazila, a.District }
            .Where(p => !string.IsNullOrWhiteSpace(p));
        var text = string.Join(", ", parts);
        return text.Length == 0 ? null : text;
    }
}
