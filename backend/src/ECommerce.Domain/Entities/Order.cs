using ECommerce.Domain.Common;
using ECommerce.Domain.Enums;

namespace ECommerce.Domain.Entities;

public class Order : BaseEntity
{
    public string UserId { get; set; } = string.Empty;
    public string OrderNumber { get; set; } = string.Empty;
    /// <summary>Stable client-generated identifier used to safely replay an offline POS sale.</summary>
    public string? PosTransactionId { get; set; }
    public string? PosCustomerName { get; set; }
    public string? PosCustomerEmail { get; set; }
    public string? PosCustomerPhone { get; set; }
    public Guid? LoyaltyMemberId { get; set; }
    public int LoyaltyPointsEarned { get; set; }
    public OrderStatus Status { get; set; } = OrderStatus.Pending;
    public PaymentStatus PaymentStatus { get; set; } = PaymentStatus.Pending;
    public PaymentMethod PaymentMethod { get; set; } = PaymentMethod.CashOnDelivery;
    public decimal SubTotal { get; set; }
    public decimal ShippingCost { get; set; }
    public decimal Tax { get; set; }
    public decimal Discount { get; set; }
    public decimal Total { get; set; }
    public Guid? ShippingAddressId { get; set; }
    public Address? ShippingAddress { get; set; }
    public string? Notes { get; set; }
    public string? CouponCode { get; set; }

    // Doorstep delivery: who is carrying the parcel and how to reach them.
    public Guid? DeliveryPartnerId { get; set; }
    public DeliveryPartner? DeliveryPartner { get; set; }
    public string? DeliveryManName { get; set; }
    public string? DeliveryManPhone { get; set; }
    public string? TrackingNumber { get; set; }
    public DateTime? ExpectedDeliveryAt { get; set; }
    public DateTime? ShippedAt { get; set; }
    public DateTime? OutForDeliveryAt { get; set; }
    public DateTime? DeliveredAt { get; set; }
    /// <summary>Name of the person who received the parcel at the door.</summary>
    public string? DeliveredTo { get; set; }

    public ICollection<OrderItem> Items { get; set; } = new List<OrderItem>();
    public ICollection<ReturnRequest> Returns { get; set; } = new List<ReturnRequest>();
}
