namespace HRService.Domain.Entities;

/// <summary>
/// A recorded separation (resignation, termination, retirement, dismissal or death) for an employee.
/// The employee's own status is only changed once the separation is approved, so a pending
/// request never mutates the employee record.
/// </summary>
public sealed class EmployeeSeparation
{
    public Guid Id { get; set; }

    public Guid CompanyId { get; set; }

    public Guid EmployeeId { get; set; }

    public Employee Employee { get; set; } = null!;

    /// <summary>Resign, Terminated, Retirement, Dismissal or Death.</summary>
    public string Type { get; set; } = SeparationTypes.Resign;

    public DateTime LastWorkingDate { get; set; }

    public string Reason { get; set; } = string.Empty;

    /// <summary>Pending, Approved, Rejected, Cancelled or Completed.</summary>
    public string Status { get; set; } = SeparationStatuses.Pending;

    public string? AdminRemark { get; set; }

    public bool IsSettled { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    public Guid? CreatedBy { get; set; }

    public DateTimeOffset? UpdatedAt { get; set; }

    public Guid? UpdatedBy { get; set; }

    public bool IsDeleted { get; set; }

    public DateTimeOffset? DeletedAt { get; set; }

    public Guid? DeletedBy { get; set; }
}

public static class SeparationTypes
{
    public const string Resign = "Resign";
    public const string Terminated = "Terminated";
    public const string Retirement = "Retirement";
    public const string Dismissal = "Dismissal";
    public const string Death = "Death";

    public static readonly string[] All = [Resign, Terminated, Retirement, Dismissal, Death];

    public static string Normalize(string? value)
    {
        var match = All.FirstOrDefault(t => string.Equals(t, value?.Trim(), StringComparison.OrdinalIgnoreCase));
        return match ?? throw new ArgumentException($"Unknown separation type '{value}'. Allowed: {string.Join(", ", All)}.");
    }

    /// <summary>Employee status written when a separation of this type is approved.</summary>
    public static string ToEmployeeStatus(string type) => type switch
    {
        Resign => "Resigned",
        Retirement => "Retired",
        _ => "Terminated",
    };
}

public static class SeparationStatuses
{
    public const string Pending = "Pending";
    public const string Approved = "Approved";
    public const string Rejected = "Rejected";
    public const string Cancelled = "Cancelled";
    public const string Completed = "Completed";

    public static readonly string[] All = [Pending, Approved, Rejected, Cancelled, Completed];

    public static string Normalize(string? value)
    {
        var match = All.FirstOrDefault(s => string.Equals(s, value?.Trim(), StringComparison.OrdinalIgnoreCase));
        return match ?? throw new ArgumentException($"Unknown separation status '{value}'. Allowed: {string.Join(", ", All)}.");
    }

    public static bool IsOpen(string status) => status is Pending or Approved;

    /// <summary>Allowed lifecycle: Pending → Approved/Rejected/Cancelled, Approved → Completed.</summary>
    public static bool CanTransition(string from, string to)
    {
        if (from == to) return true;
        return from switch
        {
            Pending => to is Approved or Rejected or Cancelled,
            Approved => to == Completed,
            _ => false,
        };
    }
}
