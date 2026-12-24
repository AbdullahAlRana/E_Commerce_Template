using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

/// <summary>One buyable combination of a product's options, such as "M / Blue", with its own stock. A deleted one is only hidden, so past orders keep it.</summary>
public class ProductVariant : BaseEntity
{
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public string Option1 { get; set; } = string.Empty;
    /// <summary>Empty when the product has a single option.</summary>
    public string Option2 { get; set; } = string.Empty;
    public string SKU { get; set; } = string.Empty;
    public string? Barcode { get; set; }
    /// <summary>Added to the product's price, so the product price is always the "from" price and a sale applies to every option.</summary>
    public decimal PriceExtra { get; set; }
    /// <summary>What the store pays for it. Empty means the product's cost.</summary>
    public decimal? CostPrice { get; set; }
    public int StockQuantity { get; set; }
    public string? ImageUrl { get; set; }
    public int SortOrder { get; set; }
    public DateTime? LowStockNotifiedAt { get; set; }

    public string Name => Option2.Length == 0 ? Option1 : $"{Option1} / {Option2}";
}
