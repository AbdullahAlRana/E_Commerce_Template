using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

/// <summary>A POS loyalty profile for a store customer, whether or not they have a login.</summary>
public sealed class LoyaltyMember : BaseEntity
{
    public string? Name { get; set; }
    public string? Email { get; set; }
    public string? NormalizedEmail { get; set; }
    public string? Phone { get; set; }
    public string? NormalizedPhone { get; set; }
    public decimal EligibleSpend { get; set; }
    public int Points { get; set; }
}
