using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

/// <summary>A shopper wants one email when a sold-out product is back.</summary>
public class StockAlert : BaseEntity
{
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public Guid? VariantId { get; set; }
    public ProductVariant? Variant { get; set; }
    public string Email { get; set; } = string.Empty;
    public string NormalizedEmail { get; set; } = string.Empty;
    public string? UserId { get; set; }
    /// <summary>Set when the email is sent, or given up on after too many failed attempts.</summary>
    public DateTime? NotifiedAt { get; set; }
    public int Attempts { get; set; }
}

/// <summary>A question about a product. The store shows it once staff have answered it.</summary>
public class ProductQuestion : BaseEntity
{
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public string UserId { get; set; } = string.Empty;
    public string UserName { get; set; } = string.Empty;
    public string Text { get; set; } = string.Empty;
    public string? Answer { get; set; }
    public DateTime? AnsweredAt { get; set; }
    public string? AnsweredByUserId { get; set; }
}
