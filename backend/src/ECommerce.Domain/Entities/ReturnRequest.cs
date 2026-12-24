using ECommerce.Domain.Common;
using ECommerce.Domain.Enums;

namespace ECommerce.Domain.Entities;

/// <summary>A customer's request to return delivered items: review → pickup → refund/restock.</summary>
public class ReturnRequest : BaseEntity
{
    public Guid OrderId { get; set; }
    public Order Order { get; set; } = null!;
    public string UserId { get; set; } = string.Empty;
    public ReturnStatus Status { get; set; } = ReturnStatus.Requested;
    public string Reason { get; set; } = string.Empty;
    public string? AdminNote { get; set; }

    // Pickup arrangement, filled in by staff when the return is approved/picked up.
    public Guid? PickupPartnerId { get; set; }
    public DeliveryPartner? PickupPartner { get; set; }
    public string? PickupManName { get; set; }
    public string? PickupManPhone { get; set; }

    /// <summary>Set when the return completes (items received back and refunded).</summary>
    public decimal? RefundAmount { get; set; }
    public DateTime? CompletedAt { get; set; }

    public ICollection<ReturnItem> Items { get; set; } = new List<ReturnItem>();
}

/// <summary>One returned line, snapshotted from the order item at request time.</summary>
public class ReturnItem : BaseEntity
{
    public Guid ReturnRequestId { get; set; }
    public ReturnRequest ReturnRequest { get; set; } = null!;
    public Guid OrderItemId { get; set; }
    public OrderItem OrderItem { get; set; } = null!;
    public Guid ProductId { get; set; }
    public Guid? VariantId { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public decimal UnitPrice { get; set; }
}
