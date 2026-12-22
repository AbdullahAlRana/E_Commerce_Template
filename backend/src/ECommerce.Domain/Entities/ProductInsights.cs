namespace ECommerce.Domain.Entities;

/// <summary>
/// One visit to a product page. A visit goes on while the visitor keeps coming back within half an hour.
/// The visitor is a random browser id that changes daily; it is never linked to an account.
/// </summary>
public class ProductView
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public Guid VisitorId { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime LastSeenAt { get; set; }
    /// <summary>The page counts as open until this time. Each check-in moves it forward; leaving ends it.</summary>
    public DateTime LiveUntil { get; set; }
}

/// <summary>A shopper added the product to their bag, signed in or as a guest.</summary>
public class ProductCartAdd
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public int Quantity { get; set; }
    public DateTime CreatedAt { get; set; }
}
