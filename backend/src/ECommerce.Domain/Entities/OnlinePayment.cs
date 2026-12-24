using ECommerce.Domain.Common;
using ECommerce.Domain.Enums;

namespace ECommerce.Domain.Entities;

/// <summary>One attempt to pay an order on the payment gateway's page. An order can have several, e.g. after a declined card.</summary>
public class OnlinePayment : BaseEntity
{
    public Guid OrderId { get; set; }
    public Order Order { get; set; } = null!;
    public string Provider { get; set; } = string.Empty;
    /// <summary>Our reference at the gateway. Unique for each attempt.</summary>
    public string TransactionId { get; set; } = string.Empty;
    public OnlinePaymentStatus Status { get; set; } = OnlinePaymentStatus.Started;
    public decimal Amount { get; set; }
    public string Currency { get; set; } = string.Empty;
    /// <summary>What the customer paid with, as named by the gateway, e.g. "BKASH-BKash".</summary>
    public string? Method { get; set; }
    /// <summary>The bank's reference. The gateway needs it for refunds.</summary>
    public string? BankTransactionId { get; set; }
    public DateTime? PaidAt { get; set; }
    /// <summary>Why staff should look at this payment, e.g. money that arrived after the order was cancelled.</summary>
    public string? Attention { get; set; }
    public ICollection<OnlineRefund> Refunds { get; set; } = new List<OnlineRefund>();
}

public class OnlineRefund : BaseEntity
{
    public Guid PaymentId { get; set; }
    public OnlinePayment Payment { get; set; } = null!;
    public decimal Amount { get; set; }
    public string Reason { get; set; } = string.Empty;
    public OnlineRefundStatus Status { get; set; } = OnlineRefundStatus.Requested;
    /// <summary>The gateway's reference, used to follow the refund.</summary>
    public string? GatewayReference { get; set; }
    public string? Error { get; set; }
    public string RequestedByUserId { get; set; } = string.Empty;
    public DateTime? CompletedAt { get; set; }
}
