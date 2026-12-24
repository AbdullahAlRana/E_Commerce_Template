using System.ComponentModel.DataAnnotations;
using ECommerce.Domain.Enums;
using ECommerce.Application.DTOs.Addresses;
using ECommerce.Application.DTOs.Returns;

namespace ECommerce.Application.DTOs.Orders;

public class OrderItemDto
{
    public Guid Id { get; set; }
    public Guid ProductId { get; set; }
    public Guid? VariantId { get; set; }
    public string? VariantName { get; set; }
    public string ProductName { get; set; } = string.Empty;
    /// <summary>Current URL name of the product, for links from past orders.</summary>
    public string? ProductSlug { get; set; }
    public string? ProductImage { get; set; }
    public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
    public decimal Total { get; set; }
}

public class OrderDto
{
    public Guid Id { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public string UserId { get; set; } = string.Empty;
    public string? CustomerName { get; set; }
    public string? CustomerEmail { get; set; }
    public OrderStatus Status { get; set; }
    public PaymentStatus PaymentStatus { get; set; }
    public PaymentMethod PaymentMethod { get; set; }
    public decimal SubTotal { get; set; }
    public decimal ShippingCost { get; set; }
    public decimal Tax { get; set; }
    public decimal Discount { get; set; }
    public decimal Total { get; set; }
    public Guid? ShippingAddressId { get; set; }
    public AddressDto? ShippingAddress { get; set; }
    public string? Notes { get; set; }
    public string? CouponCode { get; set; }
    public List<OrderItemDto> Items { get; set; } = new();
    public DateTime CreatedAt { get; set; }

    // Doorstep delivery assignment (partner, delivery person, tracking).
    public Guid? DeliveryPartnerId { get; set; }
    public string? DeliveryPartnerName { get; set; }
    public string? DeliveryManName { get; set; }
    public string? DeliveryManPhone { get; set; }
    public string? TrackingNumber { get; set; }
    /// <summary>Partner tracking page for this parcel, when the partner provides one.</summary>
    public string? TrackingUrl { get; set; }
    public DateTime? ExpectedDeliveryAt { get; set; }
    public DateTime? ShippedAt { get; set; }
    public DateTime? OutForDeliveryAt { get; set; }
    public DateTime? DeliveredAt { get; set; }
    public string? DeliveredTo { get; set; }
    /// <summary>Total refunded through completed returns on this order.</summary>
    public decimal RefundedAmount { get; set; }
    public List<ReturnRequestDto> Returns { get; set; } = new();
    /// <summary>Set while an online order waits for payment: it is cancelled if nothing arrives by then.</summary>
    public DateTime? PayBy { get; set; }
    /// <summary>Ordered without an account.</summary>
    public bool IsGuest { get; set; }
    /// <summary>Opens a guest's order. Sent only to the guest, right after they order.</summary>
    public string? GuestKey { get; set; }
    public string? DeliveryZoneName { get; set; }
    public string? CourierReference { get; set; }
    public int LoyaltyPointsEarned { get; set; }
    public int LoyaltyPointsRedeemed { get; set; }
}

public class CreateOrderRequest
{
    public Guid? ShippingAddressId { get; set; }
    public AddressDto? ShippingAddress { get; set; }
    public PaymentMethod PaymentMethod { get; set; } = PaymentMethod.CashOnDelivery;
    public string? Notes { get; set; }
    public string? CouponCode { get; set; }
    /// <summary>Loyalty points to spend on this order.</summary>
    [Range(0, 10_000_000)] public int RedeemPoints { get; set; }
    /// <summary>The total the customer saw. If prices or delivery changed since, they are asked to look again.</summary>
    public decimal? ExpectedTotal { get; set; }
}

/// <summary>An order without an account. The bag lives in the browser, so its items come along.</summary>
public class GuestOrderRequest : CreateOrderRequest
{
    [Required, EmailAddress, StringLength(256)] public string Email { get; set; } = string.Empty;
    [Required, MinLength(1), MaxLength(50)] public List<GuestOrderLine> Items { get; set; } = new();
}
public class GuestOrderLine
{
    public Guid ProductId { get; set; }
    public Guid? VariantId { get; set; }
    [Range(1, 99)] public int Quantity { get; set; }
}

public class UpdateOrderStatusRequest
{
    public OrderStatus Status { get; set; }
    public PaymentStatus? PaymentStatus { get; set; }
}

/// <summary>Staff assignment of the courier and delivery person carrying an order to the door.</summary>
public class UpdateDeliveryRequest
{
    public Guid? DeliveryPartnerId { get; set; }
    [StringLength(120)] public string? DeliveryManName { get; set; }
    [StringLength(40)] public string? DeliveryManPhone { get; set; }
    [StringLength(80)] public string? TrackingNumber { get; set; }
    public DateTime? ExpectedDeliveryAt { get; set; }
    /// <summary>Who received the parcel, recorded once the order is delivered.</summary>
    [StringLength(120)] public string? DeliveredTo { get; set; }
}

/// <summary>What the tracking page shows. No address, prices or phone numbers: anyone with the email could be looking.</summary>
public class OrderTrackingDto
{
    public string OrderNumber { get; set; } = string.Empty;
    public OrderStatus Status { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? ShippedAt { get; set; }
    public DateTime? OutForDeliveryAt { get; set; }
    public DateTime? DeliveredAt { get; set; }
    public DateTime? ExpectedDeliveryAt { get; set; }
    public string? DeliveryPartnerName { get; set; }
    public string? TrackingNumber { get; set; }
    public string? TrackingUrl { get; set; }
    public List<OrderTrackingItemDto> Items { get; set; } = new();
}
public class OrderTrackingItemDto { public string ProductName { get; set; } = string.Empty; public string? ProductImage { get; set; } public int Quantity { get; set; } }
public class TrackOrderRequest
{
    [System.ComponentModel.DataAnnotations.Required, System.ComponentModel.DataAnnotations.MaxLength(60)] public string OrderNumber { get; set; } = string.Empty;
    [System.ComponentModel.DataAnnotations.Required, System.ComponentModel.DataAnnotations.EmailAddress, System.ComponentModel.DataAnnotations.MaxLength(256)] public string Email { get; set; } = string.Empty;
}
