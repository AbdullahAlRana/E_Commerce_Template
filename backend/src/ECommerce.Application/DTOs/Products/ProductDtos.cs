using System.ComponentModel.DataAnnotations;

namespace ECommerce.Application.DTOs.Products;

public class ProductImageDto
{
    public Guid Id { get; set; }
    public string Url { get; set; } = string.Empty;
    public bool IsPrimary { get; set; }
    public int SortOrder { get; set; }
}

public class ProductDto
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string SKU { get; set; } = string.Empty;
    public string? Barcode { get; set; }
    public decimal Price { get; set; }
    public decimal? DiscountPrice { get; set; }
    public decimal EffectivePrice => DiscountPrice ?? Price;
    public int StockQuantity { get; set; }
    /// <summary>Such as "Size" and "Colour". Empty when the product has no options.</summary>
    public string? Option1Name { get; set; }
    public string? Option2Name { get; set; }
    public List<ProductVariantDto> Variants { get; set; } = new();
    /// <summary>Some options cost more, so the price is a "from" price.</summary>
    public bool PriceVaries => Variants.Any(v => v.PriceExtra > 0);
    /// <summary>Staff only.</summary>
    public decimal? CostPrice { get; set; }
    /// <summary>Staff only.</summary>
    public int? LowStockThreshold { get; set; }
    public Guid CategoryId { get; set; }
    public string? CategoryName { get; set; }
    /// <summary>Category ancestry for breadcrumbs (filled on the product detail endpoint).</summary>
    public List<ECommerce.Application.DTOs.Categories.CategoryCrumb> CategoryPath { get; set; } = new();
    public Guid? BrandId { get; set; }
    public string? BrandName { get; set; }
    public bool IsActive { get; set; }
    public bool IsFeatured { get; set; }
    public double AverageRating { get; set; }
    public int ReviewCount { get; set; }
    public List<ProductImageDto> Images { get; set; } = new();
    public string? PrimaryImageUrl { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class ProductVariantDto
{
    public Guid Id { get; set; }
    public string Option1 { get; set; } = string.Empty;
    public string Option2 { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string SKU { get; set; } = string.Empty;
    public string? Barcode { get; set; }
    public decimal PriceExtra { get; set; }
    public decimal? CostPrice { get; set; }
    public int StockQuantity { get; set; }
    public string? ImageUrl { get; set; }
}

public class ProductVariantRequest
{
    /// <summary>Empty for a new option.</summary>
    public Guid? Id { get; set; }
    [Required, StringLength(60)] public string Option1 { get; set; } = string.Empty;
    [StringLength(60)] public string? Option2 { get; set; }
    [StringLength(64)] public string? SKU { get; set; }
    [StringLength(64)] public string? Barcode { get; set; }
    [Range(typeof(decimal), "0", "999999999")] public decimal PriceExtra { get; set; }
    [Range(typeof(decimal), "0", "999999999")] public decimal? CostPrice { get; set; }
    [Range(0, 1_000_000)] public int StockQuantity { get; set; }
    /// <summary>The stock the form was opened with. Only the difference is applied, so sales made meanwhile still count.</summary>
    public int? StockWas { get; set; }
    [StringLength(500)] public string? ImageUrl { get; set; }
}

public class CreateProductRequest
{
    public string Name { get; set; } = string.Empty;
    public string? Description { get; set; }
    public string SKU { get; set; } = string.Empty;
    public string? Barcode { get; set; }
    public decimal Price { get; set; }
    public decimal? DiscountPrice { get; set; }
    /// <summary>Ignored for a product with options.</summary>
    [Range(0, 1_000_000)] public int StockQuantity { get; set; }
    /// <summary>The stock the form was opened with. Only the difference is applied, so sales made meanwhile still count.</summary>
    public int? StockWas { get; set; }
    [Range(typeof(decimal), "0", "999999999")] public decimal? CostPrice { get; set; }
    [Range(0, 1_000_000)] public int? LowStockThreshold { get; set; }
    [StringLength(40)] public string? Option1Name { get; set; }
    [StringLength(40)] public string? Option2Name { get; set; }
    /// <summary>Null leaves the options as they are; an empty list removes them.</summary>
    [MaxLength(200)] public List<ProductVariantRequest>? Variants { get; set; }
    public Guid CategoryId { get; set; }
    public Guid? BrandId { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsFeatured { get; set; } = false;
    public List<string> ImageUrls { get; set; } = new();
}

public class UpdateProductRequest : CreateProductRequest { }

/// <summary>Suggestions for a bag. BoughtTogether is true only when they come from real orders.</summary>
public class SuggestionsDto { public bool BoughtTogether { get; set; } public IReadOnlyList<ProductDto> Products { get; set; } = []; }
