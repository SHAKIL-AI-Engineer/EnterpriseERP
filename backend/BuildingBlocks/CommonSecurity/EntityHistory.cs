using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace Erp.BuildingBlocks.CommonSecurity;

/// <summary>
/// Captures before/after snapshots of tracked properties so a DbContext can keep a correction history of
/// records it overwrites. Used by attendance and payroll so the original values of every corrected record
/// are preserved.
/// </summary>
public static class EntityHistory
{
    public sealed record Change(string ChangeType, string? BeforeJson, string? AfterJson, string ChangedFields);

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>
    /// Returns the change for a Modified or Deleted entry, or null when none of the tracked properties changed.
    /// Added entries are not captured: the row itself is the original.
    /// </summary>
    public static Change? Capture(EntityEntry entry, IReadOnlyList<string> properties)
    {
        if (entry.State is not (EntityState.Modified or EntityState.Deleted)) return null;
        var before = new Dictionary<string, object?>();
        var after = new Dictionary<string, object?>();
        var changed = new List<string>();
        foreach (var name in properties)
        {
            var p = entry.Property(name);
            before[name] = p.OriginalValue;
            after[name] = p.CurrentValue;
            if (entry.State == EntityState.Modified && p.IsModified && !Equals(p.OriginalValue, p.CurrentValue)) changed.Add(name);
        }
        if (entry.State == EntityState.Modified && changed.Count == 0) return null;
        return entry.State == EntityState.Deleted
            ? new Change("Deleted", JsonSerializer.Serialize(before, Json), null, "*")
            : new Change("Updated",
                JsonSerializer.Serialize(changed.ToDictionary(c => c, c => before[c]), Json),
                JsonSerializer.Serialize(changed.ToDictionary(c => c, c => after[c]), Json),
                string.Join(",", changed));
    }
}
