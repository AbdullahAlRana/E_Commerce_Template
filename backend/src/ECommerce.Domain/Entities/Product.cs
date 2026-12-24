using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

public class Product : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    /// <summary>URL name, e.g. "linen-throw-blanket". Unique across all products.</summary>
    public string Slug { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string SKU { get; set; } = string.Empty;
    /// <summary>EAN/UPC or in-house barcode scanned at the register. Unique when set.</summary>
    public string? Barcode { get; set; }
    public decimal Price { get; set; }
    public decimal? DiscountPrice { get; set; }
    /// <summary>With options, the sum of their stock. Change it only through Stock, which also writes the history.</summary>
    public int StockQuantity { get; set; }
    /// <summary>Such as "Size". Empty when the product has no options.</summary>
    public string? Option1Name { get; set; }
    public string? Option2Name { get; set; }
    /// <summary>What the store pays for it. Staff only.</summary>
    public decimal? CostPrice { get; set; }
    /// <summary>Warn at this stock. Empty means the store's own threshold.</summary>
    public int? LowStockThreshold { get; set; }
    public DateTime? LowStockNotifiedAt { get; set; }
    public ICollection<ProductVariant> Variants { get; set; } = new List<ProductVariant>();
    public Guid CategoryId { get; set; }
    public Category Category { get; set; } = null!;
    public Guid? BrandId { get; set; }
    public Brand? Brand { get; set; }
    public ICollection<ProductImage> Images { get; set; } = new List<ProductImage>();
    public bool IsActive { get; set; } = true;
    public bool IsFeatured { get; set; } = false;
    public double AverageRating { get; set; } = 0;
    public int ReviewCount { get; set; } = 0;
    public ICollection<Review> Reviews { get; set; } = new List<Review>();
    public ICollection<CartItem> CartItems { get; set; } = new List<CartItem>();
    public ICollection<OrderItem> OrderItems { get; set; } = new List<OrderItem>();
    public ICollection<WishlistItem> WishlistItems { get; set; } = new List<WishlistItem>();
}