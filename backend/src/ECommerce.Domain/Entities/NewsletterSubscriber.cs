using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

/// <summary>Someone who signed up for store emails from the footer.</summary>
public class NewsletterSubscriber : BaseEntity
{
    public string Email { get; set; } = string.Empty;
    /// <summary>Lower-cased email, unique, for duplicate checks.</summary>
    public string NormalizedEmail { get; set; } = string.Empty;
    /// <summary>Secret used in the one-click unsubscribe link.</summary>
    public string UnsubscribeToken { get; set; } = string.Empty;
    public string Source { get; set; } = "footer";
    public DateTime? UnsubscribedAt { get; set; }
}
