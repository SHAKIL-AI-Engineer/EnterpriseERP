namespace HRService.Application.Employees;

/// <summary>
/// Tells the company's HR team about employee changes. Implementations must never throw: a notification
/// failure can't undo or block the HR change itself.
/// </summary>
public interface IHrNotificationClient
{
    /// <summary>One employee was added through the HR screens.</summary>
    Task EmployeeAddedAsync(Guid employeeId, CancellationToken cancellationToken = default);

    /// <summary>One employee moved to another department (their latest transfer record).</summary>
    Task EmployeeTransferredAsync(Guid employeeId, CancellationToken cancellationToken = default);

    /// <summary>One summary when several employees are moved together.</summary>
    Task EmployeesTransferredAsync(Guid companyId, int count, DateTime effectiveDate, string? reason, CancellationToken cancellationToken = default);

    /// <summary>One summary for a bulk import, instead of one notification per row.</summary>
    Task EmployeesImportedAsync(Guid companyId, int created, int updated, int failed, CancellationToken cancellationToken = default);
}
