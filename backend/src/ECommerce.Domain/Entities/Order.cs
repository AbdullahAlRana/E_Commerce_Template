using ECommerce.Domain.Common;
using ECommerce.Domain.Enums;

namespace ECommerce.Domain.Entities;

public class Order : BaseEntity
{
    public string UserId { get; set; } = string.Empty;
    /// <summary>Set when somebody ordered without an account. UserId is then a one-off "guest:…" value.</summary>
    public string? GuestEmail { get; set; }
    /// <summary>Secret in the guest's order link.</summary>
    public string? GuestKey { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    /// <summary>Stable client-generated identifier used to safely replay an offline POS sale.</summary>
    public string? PosTransactionId { get; set; }
    public string? PosCustomerName { get; set; }
    public string? PosCustomerEmail { get; set; }
    public string? PosCustomerPhone { get; set; }
    public Guid? LoyaltyMemberId { get; set; }
    public int LoyaltyPointsEarned { get; set; }
    public int LoyaltyPointsRedeemed { get; set; }
    /// <summary>Register shift the sale was rung up in (POS only).</summary>
    public Guid? ShiftId { get; set; }
    /// <summary>Total returned to the customer by in-store refunds (POS only).</summary>
    public decimal RefundedAmount { get; set; }
    /// <summary>Differences a manager should check on a POS sale, e.g. an old offline price or a stock shortfall.</summary>
    public string? PosReviewNote { get; set; }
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
    public string? DeliveryZoneName { get; set; }
    /// <summary>Number the courier's own system gave this parcel.</summary>
    public string? CourierReference { get; set; }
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
    public ICollection<OnlinePayment> OnlinePayments { get; set; } = new List<OnlinePayment>();
    public ICollection<PosPayment> PosPayments { get; set; } = new List<PosPayment>();
    public ICollection<PosRefund> PosRefunds { get; set; } = new List<PosRefund>();
    public ICollection<ReturnRequest> Returns { get; set; } = new List<ReturnRequest>();
}
