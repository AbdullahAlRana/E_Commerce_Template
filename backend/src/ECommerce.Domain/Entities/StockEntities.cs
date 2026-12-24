using ECommerce.Domain.Common;
using ECommerce.Domain.Enums;

namespace ECommerce.Domain.Entities;

/// <summary>One change of stock: how much, why and by whom. Rows are only ever added.</summary>
public class StockMovement : BaseEntity
{
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public Guid? VariantId { get; set; }
    public ProductVariant? Variant { get; set; }
    public int Change { get; set; }
    /// <summary>Stock of the product, or of the option, right after the change.</summary>
    public int Balance { get; set; }
    public StockReason Reason { get; set; }
    /// <summary>Order or purchase order number.</summary>
    public string? Reference { get; set; }
    public string? Note { get; set; }
    /// <summary>Empty when the store did it by itself.</summary>
    public string? UserId { get; set; }
}

public class Supplier : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public string? ContactName { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? Notes { get; set; }
}

public class PurchaseOrder : BaseEntity
{
    public string Number { get; set; } = string.Empty;
    public Guid SupplierId { get; set; }
    public Supplier Supplier { get; set; } = null!;
    public PurchaseOrderStatus Status { get; set; } = PurchaseOrderStatus.Draft;
    public DateTime? ExpectedAt { get; set; }
    public string? Note { get; set; }
    public string CreatedByUserId { get; set; } = string.Empty;
    public ICollection<PurchaseOrderItem> Items { get; set; } = new List<PurchaseOrderItem>();
}

public class PurchaseOrderItem : BaseEntity
{
    public Guid PurchaseOrderId { get; set; }
    public PurchaseOrder PurchaseOrder { get; set; } = null!;
    public Guid ProductId { get; set; }
    public Product Product { get; set; } = null!;
    public Guid? VariantId { get; set; }
    public ProductVariant? Variant { get; set; }
    public string Name { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public int Received { get; set; }
    public decimal UnitCost { get; set; }
}
