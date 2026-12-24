using Microsoft.AspNetCore.Identity;

namespace ECommerce.Infrastructure.Identity;

/// <summary>One signed-in device. Only a fingerprint of its token is kept, so the table is worthless to whoever copies it.</summary>
public class UserSession
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string UserId { get; set; } = string.Empty;
    public string TokenHash { get; set; } = string.Empty;
    /// <summary>The account's stamp when this session began. A different one today means the session was ended.</summary>
    public string SecurityStamp { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime ExpiresAt { get; set; }
}

public class ApplicationUser : IdentityUser
{
    public string FirstName { get; set; } = string.Empty;
    public string LastName { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    /// <summary>What an employee may do, separated by commas. Null means the standard set. Administrators may do everything.</summary>
    public string? Permissions { get; set; }
    /// <summary>False after the customer opted out of bag reminders.</summary>
    public bool BagReminders { get; set; } = true;
    /// <summary>Secret of the opt-out link in bag reminders.</summary>
    public string? BagReminderToken { get; set; }
}