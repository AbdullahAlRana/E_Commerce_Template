using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

public class Cart : BaseEntity
{
    public string UserId { get; set; } = string.Empty;
    /// <summary>When an item was last added or changed.</summary>
    public DateTime? ChangedAt { get; set; }
    /// <summary>When the customer was reminded of this bag.</summary>
    public DateTime? RemindedAt { get; set; }
    public ICollection<CartItem> Items { get; set; } = new List<CartItem>();
}