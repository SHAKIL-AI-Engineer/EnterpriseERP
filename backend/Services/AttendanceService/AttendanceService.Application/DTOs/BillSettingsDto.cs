namespace AttendanceService.Application.DTOs;

/// <summary>A company's bill sheet rules. Times are "HH:mm"; UpdatedAt is null while the company uses the defaults.</summary>
public sealed record BillSettingsDto(Guid CompanyId, string NightBillCutoff, string? UpdatedBy = null, DateTime? UpdatedAt = null);

public sealed record UpdateBillSettingsRequest(Guid CompanyId, string NightBillCutoff);
