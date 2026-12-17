using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application.Handlers;

// =============================================================================
// Salary advances: request (single or batch) → approve (makes the monthly installment schedule) → salary
// processing deducts each month's installment → the advance runs until fully repaid, then closes.
// =============================================================================

public sealed record UpdateSalaryAdvanceCommand(Guid Id, UpdateSalaryAdvanceRequest Request) : IRequest<ApiResponse<SalaryAdvanceDto>>;
public sealed record ReviewSalaryAdvancesCommand(BulkReviewRequest Request, Guid? UserId) : IRequest<ApiResponse<BulkReviewResult>>;
public sealed record SearchSalaryAdvancesQuery(SalaryAdvanceListQuery Query) : IRequest<ApiResponse<SalaryAdvanceListDto>>;
public sealed record GetSalaryAdvanceInstallmentsQuery(Guid Id) : IRequest<ApiResponse<IReadOnlyList<SalaryAdvanceInstallmentDto>>>;

public static class SalaryAdvanceRules
{
    public const int MaxInstallments = 60;
    public const decimal MaxAmount = 10_000_000;
    public static readonly string[] ActiveStatuses = ["Approved", "Running"];

    public static int InstallmentCount(decimal amount, decimal installment) =>
        installment <= 0 ? 0 : (int)decimal.Ceiling(amount / installment);

    /// <summary>The (year, month) of every installment, starting at the deduction start month.</summary>
    public static IEnumerable<(int Year, int Month)> Schedule(int startYear, int startMonth, int count)
    {
        var d = new DateOnly(startYear, startMonth, 1);
        for (var i = 0; i < count; i++) yield return (d.AddMonths(i).Year, d.AddMonths(i).Month);
    }

    public static string? Validate(IPayrollDbContext db, Guid companyId, decimal amount, decimal installment, DateOnly advanceDate, int startYear, int startMonth)
    {
        if (amount <= 0 || amount > MaxAmount) return "Enter an advance amount above 0.";
        if (installment <= 0) return "Enter a monthly installment above 0.";
        if (installment > amount) return "The monthly installment can't be more than the advance.";
        var count = InstallmentCount(amount, installment);
        if (count > MaxInstallments) return $"That is {count} installments; at most {MaxInstallments} are allowed. Raise the monthly installment.";
        if (startMonth is < 1 or > 12 || startYear is < 2000 or > 2100) return "Choose a valid first deduction month.";
        var today = DateOnly.FromDateTime(BusinessTime.Now);
        if (advanceDate.Year < 2000 || advanceDate > today.AddDays(31)) return "Enter a valid advance date.";
        if (new DateOnly(startYear, startMonth, 1) < new DateOnly(advanceDate.Year, advanceDate.Month, 1))
            return "Deductions can't start before the month the advance is given.";
        var locked = Schedule(startYear, startMonth, count).FirstOrDefault(m => HrOps.HrOps.IsLocked(db, companyId, m.Year, m.Month));
        if (locked != default)
            return $"Salary for {new DateOnly(locked.Year, locked.Month, 1):MMMM yyyy} is already approved, so no installment can be taken then. Start deductions later.";
        return null;
    }

    /// <summary>
    /// Recomputes paid amount, balance and status of the given advances from their installments (call before saving
    /// after installments change). Pending and rejected advances are left alone.
    /// </summary>
    public static void RefreshBalances(IPayrollDbContext db, IEnumerable<Guid> advanceIds)
    {
        var ids = advanceIds.Distinct().ToList();
        if (ids.Count == 0) return;
        var advances = db.SalaryAdvances.Where(x => ids.Contains(x.Id)).ToList();
        // Tracked installments come back with their in-memory (unsaved) status.
        var paid = db.SalaryAdvanceInstallments
            .Where(x => ids.Contains(x.SalaryAdvanceId))
            .ToList()
            .Where(x => x.Status == "Deducted")
            .GroupBy(x => x.SalaryAdvanceId)
            .ToDictionary(g => g.Key, g => g.Sum(x => x.PaidAmount));
        foreach (var a in advances)
        {
            if (a.Status is not ("Approved" or "Running" or "Closed")) continue;
            a.PaidAmount = paid.GetValueOrDefault(a.Id);
            a.BalanceAmount = Math.Max(0, a.AdvanceAmount - a.PaidAmount);
            a.Status = a.PaidAmount <= 0 ? "Approved" : a.BalanceAmount <= 0 ? "Closed" : "Running";
        }
    }

    public static string NextAdvanceNo(IPayrollDbContext db, Guid companyId, string? prefix, DateTime now)
    {
        var p = $"{(string.IsNullOrWhiteSpace(prefix) ? "ADV" : prefix.Trim().ToUpperInvariant())}-{now:yyyyMM}-";
        var last = db.SalaryAdvances
            .Where(x => x.CompanyId == companyId && x.AdvanceNo.StartsWith(p))
            .Select(x => x.AdvanceNo)
            .ToList()
            .Select(x => int.TryParse(x[p.Length..], out var n) ? n : 0)
            .DefaultIfEmpty(0)
            .Max();
        return $"{p}{last + 1:0000}";
    }
}

public sealed class SalaryAdvanceHandlers(IPayrollDbContext db, IIntegrationEventPublisher publisher, IEmployeeServiceClient? employees = null) :
    IRequestHandler<CreateSalaryAdvanceCommand, ApiResponse<SalaryAdvanceDto>>,
    IRequestHandler<BatchCreateSalaryAdvanceCommand, ApiResponse<IReadOnlyList<SalaryAdvanceDto>>>,
    IRequestHandler<UpdateSalaryAdvanceCommand, ApiResponse<SalaryAdvanceDto>>,
    IRequestHandler<BatchDeleteSalaryAdvanceCommand, ApiResponse<int>>,
    IRequestHandler<ApproveSalaryAdvanceCommand, ApiResponse<SalaryAdvanceDto>>,
    IRequestHandler<RejectSalaryAdvanceCommand, ApiResponse<SalaryAdvanceDto>>,
    IRequestHandler<ReviewSalaryAdvancesCommand, ApiResponse<BulkReviewResult>>,
    IRequestHandler<GetSalaryAdvanceBalanceQuery, ApiResponse<SalaryAdvanceBalanceDto>>,
    IRequestHandler<ListSalaryAdvancesQuery, ApiResponse<IReadOnlyList<SalaryAdvanceDto>>>,
    IRequestHandler<GetSalaryAdvanceSummaryQuery, ApiResponse<SalaryAdvanceSummaryDto>>,
    IRequestHandler<SearchSalaryAdvancesQuery, ApiResponse<SalaryAdvanceListDto>>,
    IRequestHandler<GetSalaryAdvanceInstallmentsQuery, ApiResponse<IReadOnlyList<SalaryAdvanceInstallmentDto>>>
{
    // ------------------------------------------------------------------ create / edit / delete

    public async Task<ApiResponse<SalaryAdvanceDto>> Handle(CreateSalaryAdvanceCommand command, CancellationToken ct)
    {
        var r = command.Request;
        var error = SalaryAdvanceRules.Validate(db, r.CompanyId, r.AdvanceAmount, r.InstallmentAmount, r.AdvanceDate, r.DeductionStartYear, r.DeductionStartMonth)
                    ?? await EmployeeErrorAsync(r.CompanyId, r.EmployeeId, r.AdvanceDate, ct);
        if (error is not null) return ApiResponse<SalaryAdvanceDto>.Fail(error);
        var advanceNo = string.IsNullOrWhiteSpace(r.AdvanceNo)
            ? SalaryAdvanceRules.NextAdvanceNo(db, r.CompanyId, null, BusinessTime.Now)
            : r.AdvanceNo.Trim();
        if (db.SalaryAdvances.Any(x => x.CompanyId == r.CompanyId && x.AdvanceNo == advanceNo))
            return ApiResponse<SalaryAdvanceDto>.Fail($"Advance number {advanceNo} is already used.");

        var advance = New(r.CompanyId, r.EmployeeId, advanceNo, r.AdvanceAmount, r.AdvanceDate, r.DeductionStartYear, r.DeductionStartMonth, r.InstallmentAmount, r.RequestedBy, r.Remarks);
        db.Add(advance);
        await db.SaveChangesAsync(ct);
        return ApiResponse<SalaryAdvanceDto>.Ok(advance.ToDto(), "Salary advance requested. It is deducted from salary once approved.");
    }

    public async Task<ApiResponse<IReadOnlyList<SalaryAdvanceDto>>> Handle(BatchCreateSalaryAdvanceCommand command, CancellationToken ct)
    {
        var r = command.Request;
        var ids = (r.EmployeeIds ?? []).Distinct().ToList();
        if (ids.Count == 0) return ApiResponse<IReadOnlyList<SalaryAdvanceDto>>.Fail("Select at least one employee.");
        if (ids.Count > 2000) return ApiResponse<IReadOnlyList<SalaryAdvanceDto>>.Fail("Create at most 2000 advances at a time.");
        var error = SalaryAdvanceRules.Validate(db, r.CompanyId, r.AdvanceAmount, r.InstallmentAmount, r.AdvanceDate, r.DeductionStartYear, r.DeductionStartMonth);
        if (error is not null) return ApiResponse<IReadOnlyList<SalaryAdvanceDto>>.Fail(error);

        // An employee may have one open advance at a time: finish (or reject) the old one first.
        var open = db.SalaryAdvances
            .Where(x => x.CompanyId == r.CompanyId && ids.Contains(x.EmployeeId) && (x.Status == "Pending" || x.Status == "Approved" || x.Status == "Running"))
            .Select(x => x.EmployeeId)
            .ToHashSet();
        Dictionary<Guid, EmployeeSnapshot> directory = [];
        if (employees is not null)
        {
            var list = await employees.GetEmployeesEmployedBetweenAsync(r.CompanyId, r.AdvanceDate, r.AdvanceDate, ct);
            directory = list.GroupBy(x => x.EmployeeId).ToDictionary(g => g.Key, g => g.First());
        }

        var problems = new List<string>();
        foreach (var id in ids)
        {
            var code = directory.GetValueOrDefault(id)?.EmployeeCode ?? id.ToString()[..8];
            if (employees is not null && !directory.ContainsKey(id)) problems.Add($"{code}: not employed on {r.AdvanceDate:dd MMM yyyy}");
            else if (open.Contains(id)) problems.Add($"{code}: already has an open advance");
        }

        if (problems.Count > 0)
        {
            var shown = string.Join("; ", problems.Take(8));
            return ApiResponse<IReadOnlyList<SalaryAdvanceDto>>.Fail(
                $"{problems.Count} employee(s) can't get an advance: {shown}{(problems.Count > 8 ? "; …" : "")}. Remove them and try again.");
        }

        var p = string.IsNullOrWhiteSpace(r.AdvanceNoPrefix) ? "ADV" : r.AdvanceNoPrefix.Trim().ToUpperInvariant();
        var first = SalaryAdvanceRules.NextAdvanceNo(db, r.CompanyId, p, BusinessTime.Now);
        var prefix = first[..^4];
        var next = int.Parse(first[^4..]);
        var created = new List<SalaryAdvanceDto>();
        foreach (var id in ids)
        {
            var advance = New(r.CompanyId, id, $"{prefix}{next++:0000}", r.AdvanceAmount, r.AdvanceDate, r.DeductionStartYear, r.DeductionStartMonth, r.InstallmentAmount, r.RequestedBy, r.Remarks);
            db.Add(advance);
            created.Add(advance.ToDto());
        }

        await db.SaveChangesAsync(ct);
        return ApiResponse<IReadOnlyList<SalaryAdvanceDto>>.Ok(created, $"{created.Count} salary advance(s) requested. Approve them to start the deductions.");
    }

    public async Task<ApiResponse<SalaryAdvanceDto>> Handle(UpdateSalaryAdvanceCommand command, CancellationToken ct)
    {
        var r = command.Request;
        var advance = db.SalaryAdvances.FirstOrDefault(x => x.Id == command.Id);
        if (advance is null) return ApiResponse<SalaryAdvanceDto>.Fail("Salary advance not found.");
        if (advance.CompanyId != r.CompanyId) return ApiResponse<SalaryAdvanceDto>.Fail("The advance belongs to another company.");
        if (advance.Status != "Pending") return ApiResponse<SalaryAdvanceDto>.Fail("Only pending advances can be edited.");
        var error = SalaryAdvanceRules.Validate(db, r.CompanyId, r.AdvanceAmount, r.InstallmentAmount, r.AdvanceDate, r.DeductionStartYear, r.DeductionStartMonth);
        if (error is not null) return ApiResponse<SalaryAdvanceDto>.Fail(error);
        advance.AdvanceAmount = r.AdvanceAmount;
        advance.BalanceAmount = r.AdvanceAmount;
        advance.AdvanceDate = r.AdvanceDate;
        advance.DeductionStartYear = r.DeductionStartYear;
        advance.DeductionStartMonth = r.DeductionStartMonth;
        advance.InstallmentAmount = r.InstallmentAmount;
        advance.Remarks = Trim(r.Remarks);
        await db.SaveChangesAsync(ct);
        return ApiResponse<SalaryAdvanceDto>.Ok(advance.ToDto(), "Salary advance updated.");
    }

    public async Task<ApiResponse<int>> Handle(BatchDeleteSalaryAdvanceCommand command, CancellationToken ct)
    {
        var ids = command.Request.Ids ?? [];
        var advances = db.SalaryAdvances.Where(x => ids.Contains(x.Id) && (x.Status == "Pending" || x.Status == "Rejected")).ToList();
        foreach (var advance in advances) db.Remove(advance);
        await db.SaveChangesAsync(ct);
        var skipped = ids.Distinct().Count() - advances.Count;
        return ApiResponse<int>.Ok(advances.Count, skipped > 0
            ? $"{advances.Count} advance(s) deleted. {skipped} approved advance(s) were kept; they are part of salary."
            : $"{advances.Count} advance(s) deleted.");
    }

    // ------------------------------------------------------------------ review

    public async Task<ApiResponse<SalaryAdvanceDto>> Handle(ApproveSalaryAdvanceCommand command, CancellationToken ct)
    {
        var advance = db.SalaryAdvances.FirstOrDefault(x => x.Id == command.Id);
        var (error, note) = Approve(advance, command.ApprovedBy);
        if (error is not null) return ApiResponse<SalaryAdvanceDto>.Fail(error);
        await db.SaveChangesAsync(ct);
        await publisher.PublishAsync(new SalaryAdvanceApprovedEvent(advance!.CompanyId, advance.EmployeeId, advance.Id, advance.AdvanceAmount), ct);
        return ApiResponse<SalaryAdvanceDto>.Ok(advance.ToDto(), "Salary advance approved." + (note is null ? "" : " " + note));
    }

    public async Task<ApiResponse<SalaryAdvanceDto>> Handle(RejectSalaryAdvanceCommand command, CancellationToken ct)
    {
        var advance = db.SalaryAdvances.FirstOrDefault(x => x.Id == command.Id);
        var error = Reject(advance, command.RejectedBy, command.Remarks);
        if (error is not null) return ApiResponse<SalaryAdvanceDto>.Fail(error);
        await db.SaveChangesAsync(ct);
        return ApiResponse<SalaryAdvanceDto>.Ok(advance!.ToDto(), "Salary advance rejected.");
    }

    public async Task<ApiResponse<BulkReviewResult>> Handle(ReviewSalaryAdvancesCommand command, CancellationToken ct)
    {
        var r = command.Request;
        var ids = (r.Ids ?? []).Distinct().ToList();
        if (ids.Count == 0) return ApiResponse<BulkReviewResult>.Fail("Select at least one advance.");
        if (ids.Count > 2000) return ApiResponse<BulkReviewResult>.Fail("Review at most 2000 at a time.");
        if (!r.Approve && string.IsNullOrWhiteSpace(r.Remarks)) return ApiResponse<BulkReviewResult>.Fail("Give a reason to reject.");

        var advances = db.SalaryAdvances.Where(x => ids.Contains(x.Id)).ToList();
        var messages = new List<string>();
        var approved = new List<SalaryAdvance>();
        var notes = new HashSet<string>();
        var rejected = 0;
        foreach (var a in advances)
        {
            string? error;
            if (r.Approve)
            {
                (error, var note) = Approve(a, command.UserId);
                if (note is not null) notes.Add(note);
                if (error is null) approved.Add(a);
            }
            else
            {
                error = Reject(a, command.UserId, r.Remarks);
                if (error is null) rejected++;
            }

            if (error is not null && messages.Count < 10) messages.Add($"{a.AdvanceNo}: {error}");
        }

        var done = r.Approve ? approved.Count : rejected;
        if (done > 0) await db.SaveChangesAsync(ct);
        foreach (var a in approved)
        {
            await publisher.PublishAsync(new SalaryAdvanceApprovedEvent(a.CompanyId, a.EmployeeId, a.Id, a.AdvanceAmount), ct);
        }

        messages.AddRange(notes);
        return ApiResponse<BulkReviewResult>.Ok(new BulkReviewResult(done, ids.Count - done, messages),
            $"{done} advance(s) {(r.Approve ? "approved" : "rejected")}.");
    }

    private (string? Error, string? Note) Approve(SalaryAdvance? advance, Guid? userId)
    {
        if (advance is null) return ("Salary advance not found.", null);
        if (advance.Status != "Pending") return ($"It is already {advance.Status.ToLowerInvariant()}.", null);
        var count = SalaryAdvanceRules.InstallmentCount(advance.AdvanceAmount, advance.InstallmentAmount);
        if (advance.AdvanceAmount <= 0 || advance.InstallmentAmount <= 0 || count > 600)
            return ("Invalid installment schedule. Edit the advance first.", null);
        var locked = SalaryAdvanceRules.Schedule(advance.DeductionStartYear, advance.DeductionStartMonth, count)
            .FirstOrDefault(m => HrOps.HrOps.IsLocked(db, advance.CompanyId, m.Year, m.Month));
        if (locked != default)
            return ($"salary for {new DateOnly(locked.Year, locked.Month, 1):MMMM yyyy} is already approved. Edit the first deduction month.", null);

        advance.Status = "Approved";
        advance.ApprovedBy = userId;
        advance.ApprovedAt = BusinessTime.Now;
        advance.ReviewRemarks = null;
        CreateInstallments(advance);

        var processed = db.EmployeePayrolls.Any(x => x.CompanyId == advance.CompanyId && x.YearNo == advance.DeductionStartYear && x.MonthNo == advance.DeductionStartMonth);
        return (null, processed
            ? $"Salary for {new DateOnly(advance.DeductionStartYear, advance.DeductionStartMonth, 1):MMMM yyyy} is already processed; reprocess it to take the first installment."
            : null);
    }

    private static string? Reject(SalaryAdvance? advance, Guid? userId, string? remarks)
    {
        if (advance is null) return "Salary advance not found.";
        if (advance.Status != "Pending") return $"It is already {advance.Status.ToLowerInvariant()}.";
        if (string.IsNullOrWhiteSpace(remarks)) return "Give a reason to reject.";
        advance.Status = "Rejected";
        advance.ApprovedBy = userId;
        advance.ApprovedAt = BusinessTime.Now;
        advance.ReviewRemarks = Trim(remarks);
        return null;
    }

    private void CreateInstallments(SalaryAdvance advance)
    {
        if (db.SalaryAdvanceInstallments.Any(x => x.SalaryAdvanceId == advance.Id)) return;
        var balance = advance.AdvanceAmount;
        foreach (var (year, month) in SalaryAdvanceRules.Schedule(advance.DeductionStartYear, advance.DeductionStartMonth, SalaryAdvanceRules.InstallmentCount(advance.AdvanceAmount, advance.InstallmentAmount)))
        {
            var amount = Math.Min(balance, advance.InstallmentAmount);
            if (amount <= 0) break;
            db.Add(new SalaryAdvanceInstallment
            {
                CompanyId = advance.CompanyId, SalaryAdvanceId = advance.Id, EmployeeId = advance.EmployeeId,
                YearNo = year, MonthNo = month, InstallmentAmount = amount,
            });
            balance -= amount;
        }
    }

    // ------------------------------------------------------------------ queries

    public Task<ApiResponse<SalaryAdvanceBalanceDto>> Handle(GetSalaryAdvanceBalanceQuery query, CancellationToken ct)
    {
        var advances = db.SalaryAdvances.Where(x => x.CompanyId == query.CompanyId && x.EmployeeId == query.EmployeeId).ToList();
        var approved = advances.Where(x => x.Status == "Approved").Sum(x => x.BalanceAmount);
        var running = advances.Where(x => x.Status == "Running").Sum(x => x.BalanceAmount);
        return Task.FromResult(ApiResponse<SalaryAdvanceBalanceDto>.Ok(new SalaryAdvanceBalanceDto(query.EmployeeId, approved, running, approved + running)));
    }

    public Task<ApiResponse<IReadOnlyList<SalaryAdvanceDto>>> Handle(ListSalaryAdvancesQuery query, CancellationToken ct)
    {
        IEnumerable<SalaryAdvance> advances = Filter(db.SalaryAdvances.Where(x => x.CompanyId == query.CompanyId).ToList(), query.Year, query.Month);
        if (!string.IsNullOrWhiteSpace(query.Status))
            advances = advances.Where(x => string.Equals(x.Status, query.Status, StringComparison.OrdinalIgnoreCase));
        var result = advances.OrderByDescending(x => x.AdvanceDate).Select(x => x.ToDto()).ToList();
        return Task.FromResult(ApiResponse<IReadOnlyList<SalaryAdvanceDto>>.Ok(result));
    }

    public Task<ApiResponse<SalaryAdvanceSummaryDto>> Handle(GetSalaryAdvanceSummaryQuery query, CancellationToken ct)
    {
        var list = Filter(db.SalaryAdvances.Where(x => x.CompanyId == query.CompanyId).ToList(), query.Year, query.Month).ToList();
        return Task.FromResult(ApiResponse<SalaryAdvanceSummaryDto>.Ok(new SalaryAdvanceSummaryDto(
            list.Count,
            list.Sum(x => x.AdvanceAmount),
            list.Where(x => x.Status != "Rejected").Sum(x => x.BalanceAmount),
            list.Count(x => SalaryAdvanceRules.ActiveStatuses.Contains(x.Status)),
            list.Count(x => x.Status == "Pending"))));
    }

    public async Task<ApiResponse<SalaryAdvanceListDto>> Handle(SearchSalaryAdvancesQuery request, CancellationToken ct)
    {
        var q = request.Query;
        if (q.Month is < 1 or > 12) return ApiResponse<SalaryAdvanceListDto>.Fail("Choose a month from 1 to 12.");
        var status = string.IsNullOrWhiteSpace(q.Status) ? null : q.Status.Trim();

        var rows = db.SalaryAdvances.Where(x => x.CompanyId == q.CompanyId).ToList()
            .Where(x => q.Year is null || x.AdvanceDate.Year == q.Year)
            .Where(x => q.Month is null || x.AdvanceDate.Month == q.Month)
            .Where(x => status is null
                        || (status == "Active" ? SalaryAdvanceRules.ActiveStatuses.Contains(x.Status) : x.Status == status))
            .Where(x => !q.OpenOnly || (x.Status != "Rejected" && x.Status != "Closed"))
            .OrderByDescending(x => x.AdvanceDate).ThenByDescending(x => x.AdvanceNo)
            .ToList();

        var today = DateOnly.FromDateTime(BusinessTime.Now);
        var from = rows.Count == 0 ? today : rows.Min(x => x.AdvanceDate);
        var directory = employees is null
            ? []
            : (await employees.GetEmployeesEmployedBetweenAsync(q.CompanyId, from, today, ct)).GroupBy(x => x.EmployeeId).ToDictionary(g => g.Key, g => g.First());
        var ids = q.Employee?.EmployeeIds is { } only ? only.ToHashSet() : null;
        rows = rows.Where(x => PayrollEntryRules.Matches(x.EmployeeId, directory.GetValueOrDefault(x.EmployeeId), q.Employee, ids)).ToList();

        var advanceIds = rows.Select(x => x.Id).ToList();
        var installments = db.SalaryAdvanceInstallments.Where(x => advanceIds.Contains(x.SalaryAdvanceId)).ToList().ToLookup(x => x.SalaryAdvanceId);

        var items = rows.Take(5000).Select(a =>
        {
            var list = installments[a.Id].OrderBy(x => x.YearNo).ThenBy(x => x.MonthNo).ToList();
            var nextDue = list.FirstOrDefault(x => x.Status == "Pending");
            var last = list.LastOrDefault();
            var s = directory.GetValueOrDefault(a.EmployeeId);
            var count = list.Count > 0 ? list.Count : SalaryAdvanceRules.InstallmentCount(a.AdvanceAmount, a.InstallmentAmount);
            var (lastYear, lastMonth) = last is not null
                ? (last.YearNo, last.MonthNo)
                : count > 0 && a.DeductionStartYear > 0 ? SalaryAdvanceRules.Schedule(a.DeductionStartYear, a.DeductionStartMonth, count).Last() : (0, 0);
            return a.ToDto() with
            {
                EmployeeCode = s?.EmployeeCode, EmployeeName = s?.EmployeeName, DepartmentName = s?.DepartmentName,
                SectionName = s?.SectionName, DesignationName = s?.DesignationName,
                InstallmentCount = count,
                InstallmentsPaid = list.Count(x => x.Status == "Deducted"),
                NextDueYear = nextDue?.YearNo, NextDueMonth = nextDue?.MonthNo,
                LastDueYear = lastYear == 0 ? null : lastYear, LastDueMonth = lastMonth == 0 ? null : lastMonth,
            };
        }).ToList();

        var dueThisMonth = rows
            .Where(a => SalaryAdvanceRules.ActiveStatuses.Contains(a.Status))
            .SelectMany(a => installments[a.Id])
            .Where(x => x.Status == "Pending" && x.YearNo == today.Year && x.MonthNo == today.Month)
            .Sum(x => x.InstallmentAmount);

        var given = rows.Where(x => x.Status is not ("Pending" or "Rejected")).ToList();
        return ApiResponse<SalaryAdvanceListDto>.Ok(new SalaryAdvanceListDto(
            items,
            rows.Count(x => x.Status == "Pending"),
            rows.Count(x => SalaryAdvanceRules.ActiveStatuses.Contains(x.Status)),
            rows.Count(x => x.Status == "Closed"),
            rows.Count(x => x.Status == "Rejected"),
            given.Sum(x => x.AdvanceAmount),
            given.Sum(x => x.PaidAmount),
            given.Sum(x => x.BalanceAmount),
            dueThisMonth));
    }

    public Task<ApiResponse<IReadOnlyList<SalaryAdvanceInstallmentDto>>> Handle(GetSalaryAdvanceInstallmentsQuery query, CancellationToken ct)
    {
        var advance = db.SalaryAdvances.FirstOrDefault(x => x.Id == query.Id);
        if (advance is null) return Task.FromResult(ApiResponse<IReadOnlyList<SalaryAdvanceInstallmentDto>>.Fail("Salary advance not found."));
        var list = db.SalaryAdvanceInstallments.Where(x => x.SalaryAdvanceId == query.Id).ToList()
            .OrderBy(x => x.YearNo).ThenBy(x => x.MonthNo)
            .Select(x => new SalaryAdvanceInstallmentDto(x.Id, x.YearNo, x.MonthNo, x.InstallmentAmount, x.PaidAmount, x.Status,
                HrOps.HrOps.IsLocked(db, advance.CompanyId, x.YearNo, x.MonthNo)))
            .ToList();
        if (list.Count == 0 && advance.Status == "Pending")
        {
            // Not approved yet: show the planned schedule.
            var balance = advance.AdvanceAmount;
            foreach (var (y, m) in SalaryAdvanceRules.Schedule(advance.DeductionStartYear, advance.DeductionStartMonth, SalaryAdvanceRules.InstallmentCount(advance.AdvanceAmount, advance.InstallmentAmount)))
            {
                var amount = Math.Min(balance, advance.InstallmentAmount);
                list.Add(new SalaryAdvanceInstallmentDto(Guid.Empty, y, m, amount, 0, "Planned", HrOps.HrOps.IsLocked(db, advance.CompanyId, y, m)));
                balance -= amount;
            }
        }

        return Task.FromResult(ApiResponse<IReadOnlyList<SalaryAdvanceInstallmentDto>>.Ok(list));
    }

    // ------------------------------------------------------------------ helpers

    private static IEnumerable<SalaryAdvance> Filter(IEnumerable<SalaryAdvance> advances, int? year, int? month)
    {
        if (year.HasValue) advances = advances.Where(x => x.DeductionStartYear == year || x.AdvanceDate.Year == year);
        if (month.HasValue) advances = advances.Where(x => x.DeductionStartMonth == month || x.AdvanceDate.Month == month);
        return advances;
    }

    private async Task<string?> EmployeeErrorAsync(Guid companyId, Guid employeeId, DateOnly date, CancellationToken ct)
    {
        if (db.SalaryAdvances.Any(x => x.CompanyId == companyId && x.EmployeeId == employeeId && (x.Status == "Pending" || x.Status == "Approved" || x.Status == "Running")))
            return "This employee already has an open advance. Finish or reject it first.";
        if (employees is null) return null;
        var e = await employees.GetEmployeeByIdAsync(companyId, employeeId, ct);
        if (e is null) return "Employee not found in this company.";
        return PayrollEntryRules.EmployedBetween(e, date, date) ? null : $"{e.EmployeeCode} was not employed on {date:dd MMM yyyy}.";
    }

    private static SalaryAdvance New(Guid companyId, Guid employeeId, string no, decimal amount, DateOnly date, int startYear, int startMonth, decimal installment, Guid? by, string? remarks) => new()
    {
        CompanyId = companyId, EmployeeId = employeeId, AdvanceNo = no, AdvanceAmount = amount, BalanceAmount = amount,
        AdvanceDate = date, DeductionStartYear = startYear, DeductionStartMonth = startMonth, InstallmentAmount = installment,
        RequestedBy = by, Remarks = Trim(remarks),
    };

    private static string? Trim(string? v)
    {
        if (string.IsNullOrWhiteSpace(v)) return null;
        var t = v.Trim();
        return t.Length > 300 ? t[..300] : t;
    }
}
