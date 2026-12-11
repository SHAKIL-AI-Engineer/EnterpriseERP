using System;
using Microsoft.AspNetCore.Identity;

namespace AuthService.Infrastructure.Identity;

public sealed class AppRole : IdentityRole<Guid>
{
	/// <summary>
	/// Full = read/write the ERP data, ReadOnly = view real data but every write is blocked,
	/// NoData = the account may sign in but cannot read transactional data.
	/// </summary>
	public string AccessMode { get; set; } = "Full";

	public DateTimeOffset CreatedAt { get; set; }

	public Guid? CreatedBy { get; set; }

	public DateTimeOffset? UpdatedAt { get; set; }

	public Guid? UpdatedBy { get; set; }

	public bool IsDeleted { get; set; }

	public DateTimeOffset? DeletedAt { get; set; }

	public Guid? DeletedBy { get; set; }
}
