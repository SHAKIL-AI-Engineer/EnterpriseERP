using Erp.BuildingBlocks.Contracts.Pagination;
using Erp.BuildingBlocks.SharedKernel;
using HRService.Application.Separation;
using HRService.Domain.Entities;
using HRService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace HRService.Infrastructure.Services;

public sealed class SeparationService(HrDbContext db) : ISeparationService
{
    public async Task<SeparationDto?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await db.EmployeeSeparations.AsNoTracking()
            .Where(s => s.Id == id && !s.IsDeleted)
            .Select(Projection)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<PagedResult<SeparationDto>> ListAsync(SeparationQuery query, CancellationToken cancellationToken = default)
    {
        query.Normalize();
        var q = db.EmployeeSeparations.AsNoTracking().Where(s => !s.IsDeleted);

        if (query.CompanyId.HasValue)
            q = q.Where(s => s.CompanyId == query.CompanyId.Value);

        if (query.EmployeeId.HasValue)
            q = q.Where(s => s.EmployeeId == query.EmployeeId.Value);

        if (!string.IsNullOrWhiteSpace(query.Status))
        {
            var status = SeparationStatuses.Normalize(query.Status);
            q = q.Where(s => s.Status == status);
        }

        if (!string.IsNullOrWhiteSpace(query.Type))
        {
            var type = SeparationTypes.Normalize(query.Type);
            q = q.Where(s => s.Type == type);
        }

        if (query.FromDate.HasValue)
            q = q.Where(s => s.LastWorkingDate >= query.FromDate.Value.Date);

        if (query.ToDate.HasValue)
            q = q.Where(s => s.LastWorkingDate <= query.ToDate.Value.Date);

        if (!string.IsNullOrWhiteSpace(query.Search))
        {
            var term = query.Search.Trim();
            q = q.Where(s =>
                s.Employee.FullName.Contains(term) ||
                s.Employee.EmployeeID.Contains(term) ||
                s.Employee.PunchNumber.ToString().Contains(term));
        }

        var total = await q.CountAsync(cancellationToken);
        var items = await q
            .OrderByDescending(s => s.CreatedAt)
            .Skip((query.Page - 1) * query.PageSize)
            .Take(query.PageSize)
            .Select(Projection)
            .ToListAsync(cancellationToken);

        return new PagedResult<SeparationDto>
        {
            Items = items,
            Page = query.Page,
            PageSize = query.PageSize,
            TotalCount = total,
        };
    }

    public async Task<Guid> CreateAsync(CreateSeparationDto dto, CancellationToken cancellationToken = default)
    {
        if (dto.EmployeeId == Guid.Empty)
            throw new ArgumentException("An employee is required.");
        if (dto.LastWorkingDate == default)
            throw new ArgumentException("The last working date is required.");

        var employee = await db.Employees
            .FirstOrDefaultAsync(e => e.Id == dto.EmployeeId && !e.IsDeleted, cancellationToken)
            ?? throw new KeyNotFoundException("Employee not found in the active company.");

        var companyId = dto.CompanyId ?? employee.CompanyId;
        if (companyId == Guid.Empty || employee.CompanyId != companyId)
            throw new UnauthorizedAccessException("The employee does not belong to the selected company.");

        if (await db.EmployeeSeparations.AnyAsync(
                s => s.EmployeeId == employee.Id && !s.IsDeleted &&
                     (s.Status == SeparationStatuses.Pending || s.Status == SeparationStatuses.Approved),
                cancellationToken))
        {
            throw new InvalidOperationException("This employee already has an open separation.");
        }

        var separation = new EmployeeSeparation
        {
            Id = Guid.NewGuid(),
            CompanyId = companyId,
            EmployeeId = employee.Id,
            Type = SeparationTypes.Normalize(dto.Type),
            LastWorkingDate = dto.LastWorkingDate.Date,
            Reason = dto.Reason?.Trim() ?? string.Empty,
            Status = SeparationStatuses.Pending,
            IsSettled = false,
            CreatedAt = BusinessTime.NowOffset,
        };

        db.EmployeeSeparations.Add(separation);
        await db.SaveChangesAsync(cancellationToken);
        return separation.Id;
    }

    public async Task UpdateStatusAsync(Guid id, UpdateSeparationStatusDto dto, CancellationToken cancellationToken = default)
    {
        var separation = await db.EmployeeSeparations
            .FirstOrDefaultAsync(s => s.Id == id && !s.IsDeleted, cancellationToken)
            ?? throw new KeyNotFoundException("Separation not found.");

        var next = SeparationStatuses.Normalize(dto.Status);
        if (!SeparationStatuses.CanTransition(separation.Status, next))
        {
            throw new InvalidOperationException(
                $"A separation cannot change from {separation.Status} to {next}.");
        }

        if (next == SeparationStatuses.Approved && separation.Status != SeparationStatuses.Approved)
        {
            var employee = await db.Employees
                .FirstOrDefaultAsync(e => e.Id == separation.EmployeeId && !e.IsDeleted, cancellationToken)
                ?? throw new KeyNotFoundException("Employee not found.");

            var employeeStatus = SeparationTypes.ToEmployeeStatus(separation.Type);
            employee.Status = employeeStatus;
            employee.UpdatedAt = BusinessTime.Now;

            db.EmployeeStatusHistories.Add(new EmployeeStatusHistory
            {
                Id = Guid.NewGuid(),
                EmployeeId = employee.Id,
                Status = employeeStatus,
                EffectiveFrom = separation.LastWorkingDate,
                Remarks = string.IsNullOrWhiteSpace(dto.AdminRemark)
                    ? $"Separation {separation.Type}: {separation.Reason}"
                    : dto.AdminRemark,
                CreatedAt = BusinessTime.NowOffset,
            });
        }

        separation.Status = next;
        if (dto.AdminRemark is not null)
            separation.AdminRemark = dto.AdminRemark.Trim();
        if (dto.IsSettled.HasValue)
            separation.IsSettled = dto.IsSettled.Value;
        separation.UpdatedAt = BusinessTime.NowOffset;

        await db.SaveChangesAsync(cancellationToken);
    }

    public async Task DeleteAsync(Guid id, CancellationToken cancellationToken = default)
    {
        var separation = await db.EmployeeSeparations
            .FirstOrDefaultAsync(s => s.Id == id && !s.IsDeleted, cancellationToken);
        if (separation is null)
            return;

        if (separation.Status is SeparationStatuses.Approved or SeparationStatuses.Completed)
            throw new InvalidOperationException("An approved or completed separation cannot be deleted.");

        separation.IsDeleted = true;
        separation.DeletedAt = BusinessTime.NowOffset;
        await db.SaveChangesAsync(cancellationToken);
    }

    private static System.Linq.Expressions.Expression<Func<EmployeeSeparation, SeparationDto>> Projection =>
        s => new SeparationDto(
            s.Id,
            s.CompanyId,
            s.EmployeeId,
            s.Employee.FullName,
            s.Employee.EmployeeID,
            s.Employee.PunchNumber,
            s.Employee.JobInfos.Where(j => j.IsCurrent)
                .Select(j => j.Department != null ? j.Department.Name : null).FirstOrDefault(),
            s.Employee.JobInfos.Where(j => j.IsCurrent)
                .Select(j => j.Designation != null ? j.Designation.Name : null).FirstOrDefault(),
            s.LastWorkingDate,
            s.Type,
            s.Reason,
            s.Status,
            s.AdminRemark,
            s.IsSettled,
            s.CreatedAt,
            s.UpdatedAt);
}
