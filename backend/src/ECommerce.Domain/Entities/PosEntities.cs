using ECommerce.Domain.Common;
using ECommerce.Domain.Enums;

namespace ECommerce.Domain.Entities;

/// <summary>One cash-drawer session on a register, from the opening float to the counted close (Z report).</summary>
public sealed class RegisterShift : BaseEntity
{
    public string RegisterName { get; set; } = string.Empty;
    public string OpenedByUserId { get; set; } = string.Empty;
    public DateTime OpenedAt { get; set; } = DateTime.UtcNow;
    public decimal OpeningFloat { get; set; }
    public string? ClosedByUserId { get; set; }
    public DateTime? ClosedAt { get; set; }
    /// <summary>Cash the drawer should have held at close, frozen when the shift closes.</summary>
    public decimal? ExpectedCash { get; set; }
    public decimal? CountedCash { get; set; }
    public string? ClosingNote { get; set; }
    public ICollection<CashMovement> Movements { get; set; } = new List<CashMovement>();
}

/// <summary>Cash added to or taken from the drawer for something other than a sale or refund.</summary>
public sealed class CashMovement : BaseEntity
{
    public Guid ShiftId { get; set; }
    public RegisterShift Shift { get; set; } = null!;
    public CashMovementType Type { get; set; }
    public decimal Amount { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string UserId { get; set; } = string.Empty;
}

/// <summary>One tender on a POS sale. A split payment has several.</summary>
public sealed class PosPayment : BaseEntity
{
    public Guid OrderId { get; set; }
    public Order Order { get; set; } = null!;
    public PaymentMethod Method { get; set; }
    /// <summary>Amount applied to the sale (never includes change).</summary>
    public decimal Amount { get; set; }
    /// <summary>Cash handed over by the customer, when the payment is cash.</summary>
    public decimal? Tendered { get; set; }
    /// <summary>Approval code from the card terminal. Never a card number.</summary>
    public string? Reference { get; set; }
}

/// <summary>A full or partial in-store refund of a POS sale.</summary>
public sealed class PosRefund : BaseEntity
{
    /// <summary>Client-generated key that makes a retried refund safe.</summary>
    public string TransactionId { get; set; } = string.Empty;
    public Guid OrderId { get; set; }
    public Order Order { get; set; } = null!;
    public Guid ShiftId { get; set; }
    public RegisterShift Shift { get; set; } = null!;
    public string UserId { get; set; } = string.Empty;
    public PaymentMethod Method { get; set; }
    public decimal Amount { get; set; }
    public decimal TaxAmount { get; set; }
    public string Reason { get; set; } = string.Empty;
    public ICollection<PosRefundItem> Items { get; set; } = new List<PosRefundItem>();
}

public sealed class PosRefundItem : BaseEntity
{
    public Guid RefundId { get; set; }
    public PosRefund Refund { get; set; } = null!;
    public Guid OrderItemId { get; set; }
    public OrderItem OrderItem { get; set; } = null!;
    public int Quantity { get; set; }
    /// <summary>False when the goods came back damaged and must not be sold again.</summary>
    public bool Restocked { get; set; }
}
