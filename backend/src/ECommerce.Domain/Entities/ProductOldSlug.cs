namespace ECommerce.Domain.Entities;

/// <summary>A URL name a product used before it was renamed. Old links and search results are sent on to the new address.</summary>
public class ProductOldSlug
{
    public string Slug { get; set; } = string.Empty;
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
