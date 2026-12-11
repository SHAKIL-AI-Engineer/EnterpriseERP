using AuthService.Contracts.Roles;
using FluentValidation;

namespace AuthService.Application.Validators;

public sealed class RoleCreateRequestValidator : AbstractValidator<RoleCreateRequest>
{
	public RoleCreateRequestValidator()
	{
		RuleFor((RoleCreateRequest x) => x.Name).NotEmpty().MaximumLength(256);
		RuleFor((RoleCreateRequest x) => x.AccessMode)
			.Must(mode => string.IsNullOrWhiteSpace(mode)
				|| mode.Equals("Full", StringComparison.OrdinalIgnoreCase)
				|| mode.Equals("ReadOnly", StringComparison.OrdinalIgnoreCase)
				|| mode.Equals("NoData", StringComparison.OrdinalIgnoreCase))
			.WithMessage("Access mode must be Full, ReadOnly or NoData.");
	}
}
