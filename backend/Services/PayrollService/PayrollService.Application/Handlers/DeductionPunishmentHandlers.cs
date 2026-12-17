using Erp.BuildingBlocks.SharedKernel;
using MediatR;
using PayrollService.Contracts;
using PayrollService.Domain.Entities;

namespace PayrollService.Application.Handlers;

// =============================================================================
// Allowance bills, payroll deductions (incl. OT hours and Absent days) and punishments.
// Every write checks the salary month: once the month's payroll is approved, locked or paid it cannot change.
// =============================================================================

public sealed record UpdateAllowanceBillCommand(Guid Id, AllowanceBillRequest Request, Guid? UserId) : IRequest<ApiResponse<AllowanceBillDto>>;
public sealed record DeleteAllowanceBillCommand(Guid Id) : IRequest<ApiResponse<bool>>;
public sealed record ListAllowanceBillsQuery(AllowanceBillListQuery Query) : IRequest<ApiResponse<AllowanceBillListDto>>;
public sealed record BulkReviewAllowanceBillsCommand(BulkReviewRequest Request, Guid? UserId) : IRequest<ApiResponse<BulkReviewResult>>;

public sealed record UpdateDeductionCommand(Guid Id, CreateDeductionRequest Request, Guid? UserId) : IRequest<ApiResponse<DeductionDto>>;
public sealed record DeleteDeductionCommand(Guid Id) : IRequest<ApiResponse<bool>>;
public sealed record ListDeductionsQuery(DeductionListQuery Query) : IRequest<ApiResponse<DeductionListDto>>;

public sealed record CreatePunishmentCommand(PunishmentRequest Request, Guid? UserId) : IRequest<ApiResponse<PunishmentDto>>;
public sealed record UpdatePunishmentCommand(Guid Id, PunishmentRequest Request, Guid? UserId) : IRequest<ApiResponse<PunishmentDto>>;
public sealed record DeletePunishmentCommand(Guid Id) : IRequest<ApiResponse<bool>>;
public sealed record ReviewPunishmentsCommand(BulkReviewRequest Request, Guid? UserId) : IRequest<ApiResponse<BulkReviewResult>>;
public sealed record ListPunishmentsQuery(PunishmentListQuery Query) : IRequest<ApiResponse<PunishmentListDto>>;

public static class PayrollEntryRules
{
    /// <summary>Allowance bill types that salary processing pays.</summary>
    public static readonly string[] AllowanceTypes = ["TiffinBill", "NightBill"];

    /// <summary>Deduction types that can be entered. OT and Absent take a quantity (hours, days).</summary>
    public static readonly string[] DeductionTypes = ["Loan", "Tax", "ProvidentFund", "OT", "Absent", "Other"];

    public static readonly string[] PunishmentTypes = ["Warning", "ShowCause", "Fine", "Suspension", "Demotion", "Termination", "Other"];

    public const decimal MaxOtHours = 300;
    public const decimal MaxAbsentDays = 31;
    public const decimal MaxAmount = 10_000_000;

    public static bool IsQuantityType(string type) => type is "OT" or "Absent";

    public static string? Canonical(string? value, string[] allowed) =>
        allowed.FirstOrDefault(x => string.Equals(x, value?.Trim(), StringComparison.OrdinalIgnoreCase));

    public static bool IsLocked(IPayrollDbContext db, Guid companyId, int year, int month) => HrOps.HrOps.IsLocked(db, companyId, year, month);

    public static string MonthName(int year, int month) => new DateTime(year, month, 1).ToString("MMMM yyyy");

    public static bool Matches(Guid employeeId, EmployeeSnapshot? s, PayrollEmployeeFilter? f, HashSet<Guid>? ids)
    {
        if (f is null) return true;
        if (ids is not null && !ids.Contains(employeeId)) return false;
        if (string.IsNullOrWhiteSpace(f.Search)) return true;
        if (s is null) return false;
        if (!string.IsNullOrWhiteSpace(f.Search))
        {
            var term = f.Search.Trim();
            var hit = (s.EmployeeCode ?? "").Contains(term, StringComparison.OrdinalIgnoreCase)
                      || (s.EmployeeName ?? "").Contains(term, StringComparison.OrdinalIgnoreCase);
            if (!hit) return false;
        }

        return true;
    }

    /// <summary>Employed on any day of [from, to]: joined by the end and not separated before the start.</summary>
    public static bool EmployedBetween(EmployeeSnapshot s, DateOnly from, DateOnly to) =>
        s.JoinDate <= to && (s.SeparationDate is null || s.SeparationDate >= from);
}

public sealed class DeductionPunishmentHandlers(IPayrollDbContext db, IEmployeeServiceClient employees) :
    IRequestHandler<CreateAllowanceBillCommand, ApiResponse<AllowanceBillDto>>,
    IRequestHandler<UpdateAllowanceBillCommand, ApiResponse<AllowanceBillDto>>,
    IRequestHandler<DeleteAllowanceBillCommand, ApiResponse<bool>>,
    IRequestHandler<ApproveAllowanceBillCommand, ApiResponse<AllowanceBillDto>>,
    IRequestHandler<RejectAllowanceBillCommand, ApiResponse<AllowanceBillDto>>,
    IRequestHandler<BulkReviewAllowanceBillsCommand, ApiResponse<BulkReviewResult>>,
    IRequestHandler<GetAllowanceBillsQuery, ApiResponse<IReadOnlyList<AllowanceBillDto>>>,
    IRequestHandler<ListAllowanceBillsQuery, ApiResponse<AllowanceBillListDto>>,
    IRequestHandler<CreateDeductionCommand, ApiResponse<DeductionDto>>,
    IRequestHandler<UpdateDeductionCommand, ApiResponse<DeductionDto>>,
    IRequestHandler<DeleteDeductionCommand, ApiResponse<bool>>,
    IRequestHandler<GetDeductionHistoryQuery, ApiResponse<IReadOnlyList<DeductionDto>>>,
    IRequestHandler<ListDeductionsQuery, ApiResponse<DeductionListDto>>,
    IRequestHandler<CreatePunishmentCommand, ApiResponse<PunishmentDto>>,
    IRequestHandler<UpdatePunishmentCommand, ApiResponse<PunishmentDto>>,
    IRequestHandler<DeletePunishmentCommand, ApiResponse<bool>>,
    IRequestHandler<ReviewPunishmentsCommand, ApiResponse<BulkReviewResult>>,
    IRequestHandler<ListPunishmentsQuery, ApiResponse<PunishmentListDto>>
{
    private const int MaxRows = 5000;

    // ------------------------------------------------------------------ allowance bills

    public async Task<ApiResponse<AllowanceBillDto>> Handle(CreateAllowanceBillCommand command, CancellationToken ct)
    {
        var (error, type, amount) = await ValidateBillAsync(command.Request, null, ct);
        if (error is not null) return ApiResponse<AllowanceBillDto>.Fail(error);
        var r = command.Request;
        var bill = new AllowanceBill
        {
            CompanyId = r.CompanyId, EmployeeId = r.EmployeeId, AllowanceType = type!, BillDate = r.BillDate,
            Quantity = r.Quantity, Rate = r.Rate, Amount = amount, Remarks = Trim(r.Remarks, 300),
            CreatedBy = command.UserId, CreatedAt = BusinessTime.Now,
        };
        db.Add(bill);
        await db.SaveChangesAsync(ct);
        return ApiResponse<AllowanceBillDto>.Ok(bill.ToDto(), "Allowance bill created. It is paid in salary once approved.");
    }

    public async Task<ApiResponse<AllowanceBillDto>> Handle(UpdateAllowanceBillCommand command, CancellationToken ct)
    {
        var bill = db.AllowanceBills.FirstOrDefault(x => x.Id == command.Id);
        if (bill is null) return ApiResponse<AllowanceBillDto>.Fail("Allowance bill not found.");
        if (bill.Status != "Pending") return ApiResponse<AllowanceBillDto>.Fail("Only pending allowance bills can be edited.");
        if (command.Request.CompanyId != bill.CompanyId) return ApiResponse<AllowanceBillDto>.Fail("The bill belongs to another company.");
        if (BillLocked(bill)) return ApiResponse<AllowanceBillDto>.Fail(LockedMessage(bill.BillDate.Year, bill.BillDate.Month));
        var (error, type, amount) = await ValidateBillAsync(command.Request, bill.Id, ct);
        if (error is not null) return ApiResponse<AllowanceBillDto>.Fail(error);
        var r = command.Request;
        bill.EmployeeId = r.EmployeeId;
        bill.AllowanceType = type!;
        bill.BillDate = r.BillDate;
        bill.Quantity = r.Quantity;
        bill.Rate = r.Rate;
        bill.Amount = amount;
        bill.Remarks = Trim(r.Remarks, 300);
        await db.SaveChangesAsync(ct);
        return ApiResponse<AllowanceBillDto>.Ok(bill.ToDto(), "Allowance bill updated.");
    }

    public async Task<ApiResponse<bool>> Handle(DeleteAllowanceBillCommand command, CancellationToken ct)
    {
        var bill = db.AllowanceBills.FirstOrDefault(x => x.Id == command.Id);
        if (bill is null) return ApiResponse<bool>.Fail("Allowance bill not found.");
        if (bill.Status == "Approved") return ApiResponse<bool>.Fail("An approved bill can't be deleted. Reject it only before approval.");
        if (BillLocked(bill)) return ApiResponse<bool>.Fail(LockedMessage(bill.BillDate.Year, bill.BillDate.Month));
        db.Remove(bill);
        await db.SaveChangesAsync(ct);
        return ApiResponse<bool>.Ok(true, "Allowance bill deleted.");
    }

    public async Task<ApiResponse<AllowanceBillDto>> Handle(ApproveAllowanceBillCommand command, CancellationToken ct)
    {
        var bill = db.AllowanceBills.FirstOrDefault(x => x.Id == command.Id);
        var error = Review(bill, true, null, command.ApprovedBy);
        if (error is not null) return ApiResponse<AllowanceBillDto>.Fail(error);
        await db.SaveChangesAsync(ct);
        return ApiResponse<AllowanceBillDto>.Ok(bill!.ToDto(), "Allowance bill approved.");
    }

    public async Task<ApiResponse<AllowanceBillDto>> Handle(RejectAllowanceBillCommand command, CancellationToken ct)
    {
        var bill = db.AllowanceBills.FirstOrDefault(x => x.Id == command.Id);
        var error = Review(bill, false, command.Remarks, command.RejectedBy);
        if (error is not null) return ApiResponse<AllowanceBillDto>.Fail(error);
        await db.SaveChangesAsync(ct);
        return ApiResponse<AllowanceBillDto>.Ok(bill!.ToDto(), "Allowance bill rejected.");
    }

    public async Task<ApiResponse<BulkReviewResult>> Handle(BulkReviewAllowanceBillsCommand command, CancellationToken ct)
    {
        var ids = (command.Request.Ids ?? []).Distinct().ToList();
        if (ids.Count == 0) return ApiResponse<BulkReviewResult>.Fail("Select at least one bill.");
        if (ids.Count > 1000) return ApiResponse<BulkReviewResult>.Fail("Review at most 1000 bills at a time.");
        var bills = db.AllowanceBills.Where(x => ids.Contains(x.Id)).ToList();
        var messages = new List<string>();
        var done = 0;
        foreach (var bill in bills)
        {
            var error = Review(bill, command.Request.Approve, command.Request.Remarks, command.UserId);
            if (error is null) done++;
            else if (messages.Count < 10) messages.Add(error);
        }

        if (done > 0) await db.SaveChangesAsync(ct);
        return ApiResponse<BulkReviewResult>.Ok(new BulkReviewResult(done, ids.Count - done, messages),
            $"{done} bill(s) {(command.Request.Approve ? "approved" : "rejected")}.");
    }

    public Task<ApiResponse<IReadOnlyList<AllowanceBillDto>>> Handle(GetAllowanceBillsQuery query, CancellationToken ct)
    {
        var result = db.AllowanceBills
            .Where(x => x.CompanyId == query.CompanyId && (!query.EmployeeId.HasValue || x.EmployeeId == query.EmployeeId) && (!query.FromDate.HasValue || x.BillDate >= query.FromDate) && (!query.ToDate.HasValue || x.BillDate <= query.ToDate))
            .OrderByDescending(x => x.BillDate)
            .Take(MaxRows)
            .ToList()
            .Select(x => x.ToDto())
            .ToList();
        return Task.FromResult(ApiResponse<IReadOnlyList<AllowanceBillDto>>.Ok(result));
    }

    public async Task<ApiResponse<AllowanceBillListDto>> Handle(ListAllowanceBillsQuery request, CancellationToken ct)
    {
        var q = request.Query;
        var from = q.FromDate ?? DateOnly.FromDateTime(BusinessTime.Now).AddDays(1 - BusinessTime.Now.Day);
        var to = q.ToDate ?? from.AddMonths(1).AddDays(-1);
        if (to < from) return ApiResponse<AllowanceBillListDto>.Fail("The end date is before the start date.");
        if (to.DayNumber - from.DayNumber > 366) return ApiResponse<AllowanceBillListDto>.Fail("Choose at most one year.");

        var type = string.IsNullOrWhiteSpace(q.AllowanceType) ? null : q.AllowanceType.Trim();
        var status = string.IsNullOrWhiteSpace(q.Status) ? null : q.Status.Trim();
        var rows = db.AllowanceBills
            .Where(x => x.CompanyId == q.CompanyId && x.BillDate >= from && x.BillDate <= to)
            .Where(x => q.EmployeeId == null || x.EmployeeId == q.EmployeeId)
            .Where(x => type == null || x.AllowanceType == type)
            .Where(x => status == null || x.Status == status)
            .OrderByDescending(x => x.BillDate)
            .ToList();

        var directory = await DirectoryAsync(q.CompanyId, from, to, ct);
        var ids = q.Employee?.EmployeeIds is { } only ? only.ToHashSet() : null;
        var lockedMonths = LockedMonths(q.CompanyId, rows.Select(x => (x.BillDate.Year, x.BillDate.Month)));
        var items = rows
            .Where(x => PayrollEntryRules.Matches(x.EmployeeId, directory.GetValueOrDefault(x.EmployeeId), q.Employee, ids))
            .ToList();
        var dtos = items
            .Take(MaxRows)
            .Select(x => Enrich(x, directory.GetValueOrDefault(x.EmployeeId), lockedMonths.Contains((x.BillDate.Year, x.BillDate.Month))))
            .ToList();

        return ApiResponse<AllowanceBillListDto>.Ok(new AllowanceBillListDto(
            dtos,
            items.Count(x => x.Status == "Pending"),
            items.Count(x => x.Status == "Approved"),
            items.Count(x => x.Status == "Rejected"),
            items.Where(x => x.Status == "Approved").Sum(x => x.Amount),
            items.Where(x => x.Status == "Pending").Sum(x => x.Amount)));
    }

    private async Task<(string? Error, string? Type, decimal Amount)> ValidateBillAsync(AllowanceBillRequest r, Guid? id, CancellationToken ct)
    {
        var type = PayrollEntryRules.Canonical(r.AllowanceType, PayrollEntryRules.AllowanceTypes);
        if (type is null) return ($"Choose a bill type: {string.Join(", ", PayrollEntryRules.AllowanceTypes)}.", null, 0);
        if (r.Quantity <= 0 || r.Quantity > 31) return ("Quantity (days) must be between 0 and 31.", null, 0);
        if (r.Rate <= 0 || r.Rate > 100_000) return ("Enter a rate above 0.", null, 0);
        if (r.BillDate.Year < 2000 || r.BillDate > DateOnly.FromDateTime(BusinessTime.Now).AddMonths(2))
            return ("Enter a valid bill date.", null, 0);
        if (PayrollEntryRules.IsLocked(db, r.CompanyId, r.BillDate.Year, r.BillDate.Month))
            return (LockedMessage(r.BillDate.Year, r.BillDate.Month), null, 0);

        var employee = await employees.GetEmployeeByIdAsync(r.CompanyId, r.EmployeeId, ct);
        if (employee is null) return ("Employee not found in this company.", null, 0);
        if (!PayrollEntryRules.EmployedBetween(employee, r.BillDate, r.BillDate))
            return ($"{employee.EmployeeCode} was not employed on {r.BillDate:dd MMM yyyy}.", null, 0);

        var duplicate = db.AllowanceBills.Any(x => x.Id != id && x.CompanyId == r.CompanyId && x.EmployeeId == r.EmployeeId
                                                   && x.AllowanceType == type && x.BillDate == r.BillDate && x.Status != "Rejected");
        if (duplicate) return ($"{employee.EmployeeCode} already has a {type} bill on {r.BillDate:dd MMM yyyy}.", null, 0);

        return (null, type, decimal.Round(r.Quantity * r.Rate, 2, MidpointRounding.AwayFromZero));
    }

    private string? Review(AllowanceBill? bill, bool approve, string? remarks, Guid? userId)
    {
        if (bill is null) return "Allowance bill not found.";
        if (bill.Status != "Pending") return $"Bill of {bill.BillDate:dd MMM} is already {bill.Status.ToLowerInvariant()}.";
        if (BillLocked(bill)) return LockedMessage(bill.BillDate.Year, bill.BillDate.Month);
        if (!approve && string.IsNullOrWhiteSpace(remarks)) return "Give a reason to reject.";
        bill.Status = approve ? "Approved" : "Rejected";
        bill.ApprovedBy = userId;
        bill.ApprovedAt = BusinessTime.Now;
        bill.ReviewRemarks = Trim(remarks, 300);
        return null;
    }

    private bool BillLocked(AllowanceBill bill) => PayrollEntryRules.IsLocked(db, bill.CompanyId, bill.BillDate.Year, bill.BillDate.Month);

    // ------------------------------------------------------------------ deductions

    public async Task<ApiResponse<DeductionDto>> Handle(CreateDeductionCommand command, CancellationToken ct)
    {
        var (error, type) = await ValidateDeductionAsync(command.Request, ct);
        if (error is not null) return ApiResponse<DeductionDto>.Fail(error);
        var r = command.Request;
        var quantityType = PayrollEntryRules.IsQuantityType(type!);
        var entry = new PayrollDeductionEntry
        {
            CompanyId = r.CompanyId, EmployeeId = r.EmployeeId, DeductionType = type!,
            Amount = quantityType ? 0 : decimal.Round(r.Amount, 2), Quantity = quantityType ? r.Quantity : null,
            YearNo = r.YearNo, MonthNo = r.MonthNo, Remarks = Trim(r.Remarks, 300), CreatedBy = command.UserId,
        };
        db.Add(entry);
        await db.SaveChangesAsync(ct);
        return ApiResponse<DeductionDto>.Ok(entry.ToDto(), quantityType
            ? "Deduction saved. The amount is calculated when the month's salary is processed."
            : "Deduction saved. It is deducted when the month's salary is processed.");
    }

    public async Task<ApiResponse<DeductionDto>> Handle(UpdateDeductionCommand command, CancellationToken ct)
    {
        var entry = db.PayrollDeductionEntries.FirstOrDefault(x => x.Id == command.Id);
        if (entry is null) return ApiResponse<DeductionDto>.Fail("Deduction not found.");
        if (command.Request.CompanyId != entry.CompanyId) return ApiResponse<DeductionDto>.Fail("The deduction belongs to another company.");
        if (!PayrollEntryRules.DeductionTypes.Contains(entry.DeductionType))
            return ApiResponse<DeductionDto>.Fail($"{entry.DeductionType} entries are managed on their own page.");
        if (PayrollEntryRules.IsLocked(db, entry.CompanyId, entry.YearNo, entry.MonthNo))
            return ApiResponse<DeductionDto>.Fail(LockedMessage(entry.YearNo, entry.MonthNo));
        var (error, type) = await ValidateDeductionAsync(command.Request, ct);
        if (error is not null) return ApiResponse<DeductionDto>.Fail(error);
        var r = command.Request;
        var quantityType = PayrollEntryRules.IsQuantityType(type!);
        entry.EmployeeId = r.EmployeeId;
        entry.DeductionType = type!;
        entry.Amount = quantityType ? 0 : decimal.Round(r.Amount, 2);
        entry.Quantity = quantityType ? r.Quantity : null;
        entry.Rate = null;
        entry.YearNo = r.YearNo;
        entry.MonthNo = r.MonthNo;
        entry.Remarks = Trim(r.Remarks, 300);
        await db.SaveChangesAsync(ct);
        return ApiResponse<DeductionDto>.Ok(entry.ToDto(), "Deduction updated. Reprocess the month's salary to apply it.");
    }

    public async Task<ApiResponse<bool>> Handle(DeleteDeductionCommand command, CancellationToken ct)
    {
        var entry = db.PayrollDeductionEntries.FirstOrDefault(x => x.Id == command.Id);
        if (entry is null) return ApiResponse<bool>.Fail("Deduction not found.");
        if (!PayrollEntryRules.DeductionTypes.Contains(entry.DeductionType))
            return ApiResponse<bool>.Fail($"{entry.DeductionType} entries are managed on their own page.");
        if (PayrollEntryRules.IsLocked(db, entry.CompanyId, entry.YearNo, entry.MonthNo))
            return ApiResponse<bool>.Fail(LockedMessage(entry.YearNo, entry.MonthNo));
        db.Remove(entry);
        await db.SaveChangesAsync(ct);
        return ApiResponse<bool>.Ok(true, "Deduction deleted. Reprocess the month's salary to apply it.");
    }

    public Task<ApiResponse<IReadOnlyList<DeductionDto>>> Handle(GetDeductionHistoryQuery query, CancellationToken ct)
    {
        var result = db.PayrollDeductionEntries
            .Where(x => x.CompanyId == query.CompanyId && (!query.EmployeeId.HasValue || x.EmployeeId == query.EmployeeId))
            .OrderByDescending(x => x.YearNo).ThenByDescending(x => x.MonthNo)
            .Take(MaxRows)
            .ToList()
            .Select(x => x.ToDto())
            .ToList();
        return Task.FromResult(ApiResponse<IReadOnlyList<DeductionDto>>.Ok(result));
    }

    public async Task<ApiResponse<DeductionListDto>> Handle(ListDeductionsQuery request, CancellationToken ct)
    {
        var q = request.Query;
        var now = BusinessTime.Now;
        var year = q.YearNo ?? now.Year;
        if (q.MonthNo is < 1 or > 12) return ApiResponse<DeductionListDto>.Fail("Choose a month from 1 to 12.");
        var type = string.IsNullOrWhiteSpace(q.DeductionType) ? null : q.DeductionType.Trim();
        var status = string.IsNullOrWhiteSpace(q.Status) ? null : q.Status.Trim();

        var rows = db.PayrollDeductionEntries
            .Where(x => x.CompanyId == q.CompanyId && x.YearNo == year)
            .Where(x => q.MonthNo == null || x.MonthNo == q.MonthNo)
            .Where(x => q.EmployeeId == null || x.EmployeeId == q.EmployeeId)
            .Where(x => type == null || x.DeductionType == type)
            .Where(x => status == null || x.Status == status)
            .OrderByDescending(x => x.MonthNo).ThenByDescending(x => x.CreatedAt)
            .ToList();

        var from = new DateOnly(year, q.MonthNo ?? 1, 1);
        var to = q.MonthNo is { } m ? from.AddMonths(1).AddDays(-1) : new DateOnly(year, 12, 31);
        var directory = await DirectoryAsync(q.CompanyId, from, to, ct);
        var ids = q.Employee?.EmployeeIds is { } only ? only.ToHashSet() : null;
        var lockedMonths = LockedMonths(q.CompanyId, rows.Select(x => (x.YearNo, x.MonthNo)));
        var items = rows.Where(x => PayrollEntryRules.Matches(x.EmployeeId, directory.GetValueOrDefault(x.EmployeeId), q.Employee, ids)).ToList();

        var summary = items
            .GroupBy(x => x.DeductionType)
            .Select(g => new DeductionSummaryDto(g.Key, g.Count(), g.Sum(x => x.Amount), g.Sum(x => x.Quantity ?? 0)))
            .OrderBy(x => x.DeductionType)
            .ToList();
        var dtos = items
            .Take(MaxRows)
            .Select(x => Enrich(x, directory.GetValueOrDefault(x.EmployeeId), lockedMonths.Contains((x.YearNo, x.MonthNo))))
            .ToList();
        return ApiResponse<DeductionListDto>.Ok(new DeductionListDto(dtos, summary));
    }

    private async Task<(string? Error, string? Type)> ValidateDeductionAsync(CreateDeductionRequest r, CancellationToken ct)
    {
        var type = PayrollEntryRules.Canonical(r.DeductionType, PayrollEntryRules.DeductionTypes);
        if (type is null) return ($"Choose a deduction type: {string.Join(", ", PayrollEntryRules.DeductionTypes)}.", null);
        if (r.YearNo is < 2000 or > 2100 || r.MonthNo is < 1 or > 12) return ("Choose a valid salary month.", null);
        if (type == "OT" && (r.Quantity is not { } h || h <= 0 || h > PayrollEntryRules.MaxOtHours))
            return ($"Enter the OT hours to deduct (above 0, at most {PayrollEntryRules.MaxOtHours}).", null);
        if (type == "Absent" && (r.Quantity is not { } d || d <= 0 || d > PayrollEntryRules.MaxAbsentDays))
            return ($"Enter the absent days to deduct (above 0, at most {PayrollEntryRules.MaxAbsentDays}).", null);
        if (type == "Absent" && r.Quantity is { } days && days * 2 != decimal.Truncate(days * 2))
            return ("Absent days must be whole or half days.", null);
        if (!PayrollEntryRules.IsQuantityType(type) && (r.Amount <= 0 || r.Amount > PayrollEntryRules.MaxAmount))
            return ("Enter an amount above 0.", null);
        if (PayrollEntryRules.IsLocked(db, r.CompanyId, r.YearNo, r.MonthNo)) return (LockedMessage(r.YearNo, r.MonthNo), null);

        var employee = await employees.GetEmployeeByIdAsync(r.CompanyId, r.EmployeeId, ct);
        if (employee is null) return ("Employee not found in this company.", null);
        var monthStart = new DateOnly(r.YearNo, r.MonthNo, 1);
        if (!PayrollEntryRules.EmployedBetween(employee, monthStart, monthStart.AddMonths(1).AddDays(-1)))
            return ($"{employee.EmployeeCode} was not employed in {PayrollEntryRules.MonthName(r.YearNo, r.MonthNo)}.", null);
        if (type == "OT" && !employee.IsOtEnabled) return ($"{employee.EmployeeCode} doesn't get OT, so there is no OT to deduct.", null);
        return (null, type);
    }

    // ------------------------------------------------------------------ punishments

    public async Task<ApiResponse<PunishmentDto>> Handle(CreatePunishmentCommand command, CancellationToken ct)
    {
        var (error, type) = await ValidatePunishmentAsync(command.Request, ct);
        if (error is not null) return ApiResponse<PunishmentDto>.Fail(error);
        var r = command.Request;
        var punishment = new Punishment
        {
            CompanyId = r.CompanyId, EmployeeId = r.EmployeeId, PunishmentNo = NextPunishmentNo(r.CompanyId, r.IncidentDate),
            CreatedBy = command.UserId,
        };
        Apply(punishment, r, type!);
        db.Add(punishment);
        await db.SaveChangesAsync(ct);
        return ApiResponse<PunishmentDto>.Ok(punishment.ToDto(), $"Punishment {punishment.PunishmentNo} created. It takes effect once approved.");
    }

    public async Task<ApiResponse<PunishmentDto>> Handle(UpdatePunishmentCommand command, CancellationToken ct)
    {
        var p = db.Punishments.FirstOrDefault(x => x.Id == command.Id);
        if (p is null) return ApiResponse<PunishmentDto>.Fail("Punishment not found.");
        if (p.Status != "Pending") return ApiResponse<PunishmentDto>.Fail("Only pending punishments can be edited.");
        if (command.Request.CompanyId != p.CompanyId) return ApiResponse<PunishmentDto>.Fail("The punishment belongs to another company.");
        var (error, type) = await ValidatePunishmentAsync(command.Request, ct);
        if (error is not null) return ApiResponse<PunishmentDto>.Fail(error);
        p.EmployeeId = command.Request.EmployeeId;
        Apply(p, command.Request, type!);
        await db.SaveChangesAsync(ct);
        return ApiResponse<PunishmentDto>.Ok(p.ToDto(), "Punishment updated.");
    }

    public async Task<ApiResponse<bool>> Handle(DeletePunishmentCommand command, CancellationToken ct)
    {
        var p = db.Punishments.FirstOrDefault(x => x.Id == command.Id);
        if (p is null) return ApiResponse<bool>.Fail("Punishment not found.");
        if (p.Status == "Approved") return ApiResponse<bool>.Fail("An approved punishment can't be deleted; it is part of the employee's record.");
        db.Remove(p);
        await db.SaveChangesAsync(ct);
        return ApiResponse<bool>.Ok(true, "Punishment deleted.");
    }

    public async Task<ApiResponse<BulkReviewResult>> Handle(ReviewPunishmentsCommand command, CancellationToken ct)
    {
        var r = command.Request;
        var ids = (r.Ids ?? []).Distinct().ToList();
        if (ids.Count == 0) return ApiResponse<BulkReviewResult>.Fail("Select at least one punishment.");
        if (ids.Count > 1000) return ApiResponse<BulkReviewResult>.Fail("Review at most 1000 at a time.");
        if (!r.Approve && string.IsNullOrWhiteSpace(r.Remarks)) return ApiResponse<BulkReviewResult>.Fail("Give a reason to reject.");

        var list = db.Punishments.Where(x => ids.Contains(x.Id)).ToList();
        var messages = new List<string>();
        var done = 0;
        foreach (var p in list)
        {
            string? error = null;
            if (p.Status != "Pending") error = $"{p.PunishmentNo} is already {p.Status.ToLowerInvariant()}.";
            else if (r.Approve && p.FineAmount > 0 && p.DeductYear is { } y && p.DeductMonth is { } m && PayrollEntryRules.IsLocked(db, p.CompanyId, y, m))
                error = $"{p.PunishmentNo}: {LockedMessage(y, m)}";

            if (error is not null)
            {
                if (messages.Count < 10) messages.Add(error);
                continue;
            }

            p.Status = r.Approve ? "Approved" : "Rejected";
            p.ReviewedBy = command.UserId;
            p.ReviewedAt = BusinessTime.Now;
            p.ReviewRemarks = Trim(r.Remarks, 300);
            done++;
        }

        if (done > 0) await db.SaveChangesAsync(ct);
        return ApiResponse<BulkReviewResult>.Ok(new BulkReviewResult(done, ids.Count - done, messages),
            $"{done} punishment(s) {(r.Approve ? "approved" : "rejected")}.");
    }

    public async Task<ApiResponse<PunishmentListDto>> Handle(ListPunishmentsQuery request, CancellationToken ct)
    {
        var q = request.Query;
        var to = q.ToDate ?? DateOnly.FromDateTime(BusinessTime.Now);
        var from = q.FromDate ?? to.AddMonths(-3);
        if (to < from) return ApiResponse<PunishmentListDto>.Fail("The end date is before the start date.");
        if (to.DayNumber - from.DayNumber > 3 * 366) return ApiResponse<PunishmentListDto>.Fail("Choose at most three years.");
        var type = string.IsNullOrWhiteSpace(q.PunishmentType) ? null : q.PunishmentType.Trim();
        var status = string.IsNullOrWhiteSpace(q.Status) ? null : q.Status.Trim();

        var rows = db.Punishments
            .Where(x => x.CompanyId == q.CompanyId && x.IncidentDate >= from && x.IncidentDate <= to)
            .Where(x => q.EmployeeId == null || x.EmployeeId == q.EmployeeId)
            .Where(x => type == null || x.PunishmentType == type)
            .Where(x => status == null || x.Status == status)
            .OrderByDescending(x => x.IncidentDate).ThenByDescending(x => x.CreatedAt)
            .ToList();

        var directory = await DirectoryAsync(q.CompanyId, from, to, ct);
        var ids = q.Employee?.EmployeeIds is { } only ? only.ToHashSet() : null;
        var lockedMonths = LockedMonths(q.CompanyId, rows.Where(x => x.DeductYear.HasValue && x.DeductMonth.HasValue).Select(x => (x.DeductYear!.Value, x.DeductMonth!.Value)));
        var items = rows.Where(x => PayrollEntryRules.Matches(x.EmployeeId, directory.GetValueOrDefault(x.EmployeeId), q.Employee, ids)).ToList();
        var dtos = items
            .Take(MaxRows)
            .Select(x => Enrich(x, directory.GetValueOrDefault(x.EmployeeId),
                x.DeductYear is { } y && x.DeductMonth is { } m && lockedMonths.Contains((y, m))))
            .ToList();
        return ApiResponse<PunishmentListDto>.Ok(new PunishmentListDto(
            dtos,
            items.Count(x => x.Status == "Pending"),
            items.Count(x => x.Status == "Approved"),
            items.Count(x => x.Status == "Rejected"),
            items.Where(x => x.Status == "Approved").Sum(x => x.FineAmount)));
    }

    private async Task<(string? Error, string? Type)> ValidatePunishmentAsync(PunishmentRequest r, CancellationToken ct)
    {
        var type = PayrollEntryRules.Canonical(r.PunishmentType, PayrollEntryRules.PunishmentTypes);
        if (type is null) return ($"Choose a punishment type: {string.Join(", ", PayrollEntryRules.PunishmentTypes)}.", null);
        if (string.IsNullOrWhiteSpace(r.Reason)) return ("Enter the reason for the punishment.", null);
        if (r.Reason.Trim().Length > 300) return ("The reason can be at most 300 characters.", null);
        var today = DateOnly.FromDateTime(BusinessTime.Now);
        if (r.IncidentDate > today || r.IncidentDate.Year < 2000) return ("The incident date can't be in the future.", null);
        if (r.FineAmount < 0 || r.FineAmount > PayrollEntryRules.MaxAmount) return ("Enter a valid fine amount.", null);
        if (type == "Fine" && r.FineAmount <= 0) return ("Enter the fine amount.", null);
        if (r.FineAmount > 0)
        {
            if (r.DeductYear is not { } y || r.DeductMonth is not { } m || y is < 2000 or > 2100 || m is < 1 or > 12)
                return ("Choose the salary month the fine is deducted in.", null);
            if (new DateOnly(y, m, 1) < new DateOnly(r.IncidentDate.Year, r.IncidentDate.Month, 1))
                return ("The fine can't be deducted before the month of the incident.", null);
            if (PayrollEntryRules.IsLocked(db, r.CompanyId, y, m)) return (LockedMessage(y, m), null);
        }

        if (type == "Suspension")
        {
            if (r.SuspensionFrom is not { } sf || r.SuspensionTo is not { } st) return ("Enter the suspension dates.", null);
            if (st < sf) return ("The suspension ends before it starts.", null);
            if (st.DayNumber - sf.DayNumber > 90) return ("A suspension can be at most 90 days.", null);
        }

        var employee = await employees.GetEmployeeByIdAsync(r.CompanyId, r.EmployeeId, ct);
        if (employee is null) return ("Employee not found in this company.", null);
        if (!PayrollEntryRules.EmployedBetween(employee, r.IncidentDate, r.IncidentDate))
            return ($"{employee.EmployeeCode} was not employed on {r.IncidentDate:dd MMM yyyy}.", null);
        return (null, type);
    }

    private static void Apply(Punishment p, PunishmentRequest r, string type)
    {
        var hasFine = r.FineAmount > 0;
        p.IncidentDate = r.IncidentDate;
        p.PunishmentType = type;
        p.Reason = r.Reason.Trim();
        p.Details = Trim(r.Details, 2000);
        p.FineAmount = hasFine ? decimal.Round(r.FineAmount, 2) : 0;
        p.DeductYear = hasFine ? r.DeductYear : null;
        p.DeductMonth = hasFine ? r.DeductMonth : null;
        p.SuspensionFrom = type == "Suspension" ? r.SuspensionFrom : null;
        p.SuspensionTo = type == "Suspension" ? r.SuspensionTo : null;
    }

    private string NextPunishmentNo(Guid companyId, DateOnly date)
    {
        var prefix = $"PUN-{date:yyyyMM}-";
        var last = db.Punishments
            .Where(x => x.CompanyId == companyId && x.PunishmentNo.StartsWith(prefix))
            .Select(x => x.PunishmentNo)
            .ToList()
            .Select(x => int.TryParse(x[prefix.Length..], out var n) ? n : 0)
            .DefaultIfEmpty(0)
            .Max();
        return $"{prefix}{last + 1:0000}";
    }

    // ------------------------------------------------------------------ shared

    private async Task<Dictionary<Guid, EmployeeSnapshot>> DirectoryAsync(Guid companyId, DateOnly from, DateOnly to, CancellationToken ct)
    {
        var list = await employees.GetEmployeesEmployedBetweenAsync(companyId, from, to, ct);
        return list.GroupBy(x => x.EmployeeId).ToDictionary(g => g.Key, g => g.First());
    }

    private HashSet<(int Year, int Month)> LockedMonths(Guid companyId, IEnumerable<(int Year, int Month)> months) =>
        months.Distinct().Where(m => PayrollEntryRules.IsLocked(db, companyId, m.Year, m.Month)).ToHashSet();

    private static string LockedMessage(int year, int month) =>
        $"Salary for {PayrollEntryRules.MonthName(year, month)} is already approved or paid, so it can't change.";

    private static string? Trim(string? value, int max)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var t = value.Trim();
        return t.Length > max ? t[..max] : t;
    }

    private static AllowanceBillDto Enrich(AllowanceBill x, EmployeeSnapshot? s, bool locked) => x.ToDto() with
    {
        EmployeeCode = s?.EmployeeCode, EmployeeName = s?.EmployeeName, DepartmentName = s?.DepartmentName,
        SectionName = s?.SectionName, DesignationName = s?.DesignationName, IsLocked = locked,
    };

    private static DeductionDto Enrich(PayrollDeductionEntry x, EmployeeSnapshot? s, bool locked) => x.ToDto() with
    {
        EmployeeCode = s?.EmployeeCode, EmployeeName = s?.EmployeeName, DepartmentName = s?.DepartmentName,
        SectionName = s?.SectionName, DesignationName = s?.DesignationName, IsLocked = locked,
    };

    private static PunishmentDto Enrich(Punishment x, EmployeeSnapshot? s, bool locked) => x.ToDto() with
    {
        EmployeeCode = s?.EmployeeCode, EmployeeName = s?.EmployeeName, DepartmentName = s?.DepartmentName,
        SectionName = s?.SectionName, DesignationName = s?.DesignationName, IsLocked = locked,
    };
}

/// <summary>Prices manual OT-hour and absent-day deductions for one employee's salary.</summary>
public static class ManualDeductions
{
    /// <summary>
    /// OT: hours x the employee's OT rate, never more than the OT earned that month.
    /// Absent: days x the employee's per-day salary.
    /// Each entry's Rate and Amount are updated so the deduction list shows what was taken.
    /// </summary>
    public static (decimal Ot, decimal Absent) Price(
        IReadOnlyList<PayrollDeductionEntry> otEntries,
        IReadOnlyList<PayrollDeductionEntry> absentEntries,
        PayrollCalculationResult calc)
    {
        var otLeft = Math.Max(0, calc.OvertimeAmount);
        decimal ot = 0;
        foreach (var e in otEntries)
        {
            var amount = Math.Min(otLeft, Round((e.Quantity ?? 0) * calc.OvertimeRate));
            e.Rate = calc.OvertimeRate;
            e.Amount = amount;
            otLeft -= amount;
            ot += amount;
        }

        decimal absent = 0;
        foreach (var e in absentEntries)
        {
            var amount = Round((e.Quantity ?? 0) * calc.PerDaySalary);
            e.Rate = calc.PerDaySalary;
            e.Amount = amount;
            absent += amount;
        }

        return (ot, absent);
    }

    private static decimal Round(decimal value) => decimal.Round(value, 2, MidpointRounding.AwayFromZero);
}
