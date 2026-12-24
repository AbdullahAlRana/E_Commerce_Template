using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

public class OrderItem : BaseEntity
{
    public Guid OrderId { get; set; }
    public Order Order { get; set; } = null!;
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public Guid? VariantId { get; set; }
    /// <summary>The chosen options as they were called then, such as "M / Blue". ProductName already contains them.</summary>
    public string? VariantName { get; set; }
    /// <summary>What one unit cost the store at the time. Empty when no cost was known.</summary>
    public decimal? UnitCost { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public string? ProductImage { get; set; }
    public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
    /// <summary>Discount on the whole line, already taken off <see cref="Total"/>.</summary>
    public decimal DiscountAmount { get; set; }
    public decimal Total { get; set; }
}