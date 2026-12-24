using Microsoft.AspNetCore.Identity;

namespace ECommerce.Infrastructure.Identity;

public class ApplicationUser : IdentityUser
{
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string? RefreshToken { get; set; }
    public DateTime? RefreshTokenExpiry { get; set; }
    /// <summary>What an employee may do, separated by commas. Null means the standard set. Administrators may do everything.</summary>
    public string? Permissions { get; set; }
    /// <summary>False after the customer opted out of bag reminders.</summary>
    public bool BagReminders { get; set; } = true;
    /// <summary>Secret of the opt-out link in bag reminders.</summary>
    public string? BagReminderToken { get; set; }
}