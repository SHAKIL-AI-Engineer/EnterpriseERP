using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ComplianceService.Domain;
using ComplianceService.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace ComplianceService.Infrastructure.Services;

/// <summary>Who is acting, taken from the HTTP request by the API layer.</summary>
public sealed record AuditActor(string? UserId, string? Name, IReadOnlyList<string> Roles, string? IpAddress, string? UserAgent, string? TraceId)
{
    public static AuditActor System { get; } = new("system", "system", [], null, null, null);
    public string Display => Name ?? UserId ?? "unknown";
}

public sealed record AuditEntry(
    string Action,
    string? ResourceType = null,
    string? ResourceId = null,
    Guid? CompanyId = null,
    string? WorkLocation = null,
    DateOnly? PeriodFrom = null,
    DateOnly? PeriodTo = null,
    string Outcome = "Success",
    object? Details = null);

public sealed record AuditLogQuery(Guid? CompanyId, string? Action, string? Actor, DateOnly? From, DateOnly? To, int Page = 1, int PageSize = 50);
public sealed record AuditLogPage(IReadOnlyList<AuditEvent> Items, int Page, int PageSize, int TotalCount);

public sealed record AuditChainCheck(bool IsValid, long EventsChecked, long? FirstBrokenId, string? Problem);

/// <summary>
/// Append-only, hash-chained audit writer. Each row's hash covers the previous row's hash and every stored
/// field, so a row edited or removed directly in the database breaks the chain (see VerifyAsync). Writes are
/// serialised by a SQL Server application lock (and an in-process gate for other providers).
/// </summary>
public sealed class ComplianceAuditLog(ComplianceDbContext db)
{
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<AuditEvent> WriteAsync(AuditActor actor, AuditEntry entry, CancellationToken ct = default)
    {
        await Gate.WaitAsync(ct);
        try
        {
            var strategy = db.Database.CreateExecutionStrategy();
            return await strategy.ExecuteAsync(async () =>
            {
                await using var tx = db.Database.IsRelational() ? await db.Database.BeginTransactionAsync(ct) : null;
                if (db.Database.IsSqlServer())
                    await db.Database.ExecuteSqlRawAsync(
                        "EXEC sp_getapplock @Resource = 'compliance-audit-chain', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000", ct);

                var previous = await db.AuditEvents.AsNoTracking().OrderByDescending(e => e.Id).Select(e => e.Hash).FirstOrDefaultAsync(ct) ?? "";
                var details = entry.Details is null ? null : JsonSerializer.Serialize(entry.Details, Json);
                var ev = new AuditEvent
                {
                    OccurredAt = TruncateToMicroseconds(DateTime.UtcNow),
                    ActorUserId = Clip(actor.UserId, 64),
                    ActorName = Clip(actor.Name, 256),
                    ActorRoles = Clip(string.Join(",", actor.Roles), 500),
                    Action = entry.Action,
                    ResourceType = Clip(entry.ResourceType, 60),
                    ResourceId = Clip(entry.ResourceId, 200),
                    CompanyId = entry.CompanyId,
                    WorkLocation = Clip(entry.WorkLocation, 1000),
                    PeriodFrom = entry.PeriodFrom,
                    PeriodTo = entry.PeriodTo,
                    Outcome = entry.Outcome,
                    IpAddress = Clip(actor.IpAddress, 64),
                    UserAgent = Clip(actor.UserAgent, 500),
                    TraceId = Clip(actor.TraceId, 128),
                    DetailsJson = Clip(details, 8000),
                    PreviousHash = previous,
                };
                ev.Hash = ComputeHash(ev);
                db.AuditEvents.Add(ev);
                await db.SaveChangesAsync(ct);
                if (tx is not null) await tx.CommitAsync(ct);
                db.Entry(ev).State = EntityState.Detached;
                return ev;
            });
        }
        finally
        {
            Gate.Release();
        }
    }

    public async Task<AuditLogPage> QueryAsync(AuditLogQuery q, CancellationToken ct = default)
    {
        var query = db.AuditEvents.AsNoTracking().AsQueryable();
        if (q.CompanyId is { } c) query = query.Where(e => e.CompanyId == c);
        if (!string.IsNullOrWhiteSpace(q.Action)) query = query.Where(e => e.Action == q.Action);
        if (!string.IsNullOrWhiteSpace(q.Actor)) query = query.Where(e => e.ActorName!.Contains(q.Actor) || e.ActorUserId == q.Actor);
        if (q.From is { } from) query = query.Where(e => e.OccurredAt >= from.ToDateTime(TimeOnly.MinValue));
        if (q.To is { } to) query = query.Where(e => e.OccurredAt < to.AddDays(1).ToDateTime(TimeOnly.MinValue));
        var size = Math.Clamp(q.PageSize, 1, 200);
        var page = Math.Max(1, q.Page);
        var total = await query.CountAsync(ct);
        var items = await query.OrderByDescending(e => e.Id).Skip((page - 1) * size).Take(size).ToListAsync(ct);
        return new AuditLogPage(items, page, size, total);
    }

    public async Task<AuditChainCheck> VerifyAsync(CancellationToken ct = default)
    {
        var previous = "";
        long count = 0;
        long lastId = 0;
        while (true)
        {
            var batch = await db.AuditEvents.AsNoTracking().Where(e => e.Id > lastId).OrderBy(e => e.Id).Take(2000).ToListAsync(ct);
            if (batch.Count == 0) break;
            foreach (var e in batch)
            {
                count++;
                if (e.PreviousHash != previous)
                    return new AuditChainCheck(false, count, e.Id, "The previous-hash link does not match: a row before this one was changed or removed.");
                if (ComputeHash(e) != e.Hash)
                    return new AuditChainCheck(false, count, e.Id, "The row's content does not match its hash: it was changed after it was written.");
                previous = e.Hash;
                lastId = e.Id;
            }
        }
        return new AuditChainCheck(true, count, null, null);
    }

    public static string ComputeHash(AuditEvent e)
    {
        var canonical = string.Join('\u001f',
            e.PreviousHash,
            e.OccurredAt.ToString("yyyy-MM-ddTHH:mm:ss.ffffff", CultureInfo.InvariantCulture),
            e.ActorUserId, e.ActorName, e.ActorRoles, e.Action, e.ResourceType, e.ResourceId,
            e.CompanyId?.ToString("D"), e.WorkLocation,
            e.PeriodFrom?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), e.PeriodTo?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            e.Outcome, e.IpAddress, e.UserAgent, e.TraceId, e.DetailsJson);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical))).ToLowerInvariant();
    }

    private static DateTime TruncateToMicroseconds(DateTime t) => new(t.Ticks - t.Ticks % 10, DateTimeKind.Utc);
    private static string? Clip(string? s, int max) => s is null ? null : s.Length <= max ? s : s[..max];
}
