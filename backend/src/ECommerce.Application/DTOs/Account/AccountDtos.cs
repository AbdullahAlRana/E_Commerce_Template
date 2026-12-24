using System.ComponentModel.DataAnnotations;
using ECommerce.Application.DTOs.Addresses;
using ECommerce.Application.DTOs.Orders;

namespace ECommerce.Application.DTOs.Account;

public class AccountStatsDto
{
    public int Orders { get; set; }
    public int OpenOrders { get; set; }
    public decimal TotalSpent { get; set; }
    public int WishlistItems { get; set; }
    public int Addresses { get; set; }
    public int Reviews { get; set; }
    public DateTime? LastOrderAt { get; set; }
}

public class AccountProfileDto
{
    public string Id { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public bool EmailConfirmed { get; set; }
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public bool PhoneNumberConfirmed { get; set; }
    public IList<string> Roles { get; set; } = new List<string>();
    public bool IsActive { get; set; }
    public DateTime CreatedAt { get; set; }
    public bool HasPassword { get; set; }
    public IList<string> ExternalLogins { get; set; } = new List<string>();
    public bool LockedOut { get; set; }
    public bool TwoFactorEnabled { get; set; }
    public bool BagReminders { get; set; }
    public IList<string> Permissions { get; set; } = new List<string>();
    public AccountStatsDto Stats { get; set; } = new();
}

public class UpdateProfileRequest
{
    [Required, StringLength(60, MinimumLength = 1)] public string FirstName { get; set; } = string.Empty;
    [StringLength(60)] public string LastName { get; set; } = string.Empty;
    /// <summary>E.164 number, or empty to remove. Changing it clears phone verification.</summary>
    [StringLength(16)] public string? Phone { get; set; }
}

public class ChangePasswordRequest
{
    /// <summary>Required when the account already has a password (not for social-only accounts).</summary>
    public string? CurrentPassword { get; set; }
    [Required, MinLength(10), MaxLength(128)] public string NewPassword { get; set; } = string.Empty;
}

public class ChangeEmailRequest
{
    [Required, EmailAddress, MaxLength(256)] public string NewEmail { get; set; } = string.Empty;
    public string? CurrentPassword { get; set; }
}

public class ConfirmEmailChangeRequest
{
    [Required] public string UserId { get; set; } = string.Empty;
    [Required, EmailAddress] public string NewEmail { get; set; } = string.Empty;
    [Required] public string Token { get; set; } = string.Empty;
}

public class DeleteAccountRequest
{
    public string? CurrentPassword { get; set; }
    /// <summary>Must be the word DELETE, typed by the user.</summary>
    [Required] public string Confirmation { get; set; } = string.Empty;
}

/// <summary>Admin view of one customer.</summary>
public class CustomerDetailsDto
{
    public AccountProfileDto Profile { get; set; } = new();
    public IList<OrderDto> RecentOrders { get; set; } = new List<OrderDto>();
    public IList<AddressDto> Addresses { get; set; } = new List<AddressDto>();
}

public class AdminUpdateUserRequest
{
    [Required, StringLength(60, MinimumLength = 1)] public string FirstName { get; set; } = string.Empty;
    [StringLength(60)] public string LastName { get; set; } = string.Empty;
    [StringLength(16)] public string? Phone { get; set; }
}
