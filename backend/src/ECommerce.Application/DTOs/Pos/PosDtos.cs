using System.ComponentModel.DataAnnotations;
using ECommerce.Domain.Enums;

namespace ECommerce.Application.DTOs.Pos;

/// <summary>A POS rule was broken. <see cref="StatusCode"/> tells the register whether to retry (5xx) or ask for review (4xx).</summary>
public sealed class PosException(int statusCode, string message, object? details = null) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
    public object? Details { get; } = details;
}

public sealed record PosActor(string UserId, bool IsAdmin);

public sealed class PosSaleLineRequest
{
    [Required] public Guid ProductId { get; set; }
    public Guid? VariantId { get; set; }
    [Range(1, 999)] public int Quantity { get; set; }
    [Range(typeof(decimal), "0", "999999999.99")] public decimal ExpectedUnitPrice { get; set; }
    /// <summary>Discount for the whole line, not per unit.</summary>
    [Range(typeof(decimal), "0", "999999999.99")] public decimal DiscountAmount { get; set; }
}

public sealed class PosPaymentRequest
{
    public PaymentMethod Method { get; set; }
    [Range(typeof(decimal), "0", "999999999.99")] public decimal Amount { get; set; }
    [Range(typeof(decimal), "0", "999999999.99")] public decimal? Tendered { get; set; }
    [MaxLength(40)] public string? Reference { get; set; }
}

public sealed class PosSaleRequest
{
    [Required] public Guid TransactionId { get; set; }
    [Required, MinLength(1), MaxLength(200)] public List<PosSaleLineRequest> Items { get; set; } = new();
    /// <summary>Single-tender method. Ignored when <see cref="Payments"/> is sent.</summary>
    public PaymentMethod PaymentMethod { get; set; } = PaymentMethod.Cash;
    [MaxLength(10)] public List<PosPaymentRequest>? Payments { get; set; }
    [Range(typeof(decimal), "0", "999999999.99")] public decimal DiscountAmount { get; set; }
    /// <summary>Tax actually charged at the register. Honoured so an offline sale keeps the total the customer paid.</summary>
    [Range(typeof(decimal), "0", "999999999.99")] public decimal? CapturedTax { get; set; }
    [Range(0, 10_000_000)] public int RedeemPoints { get; set; }
    [Range(typeof(decimal), "0", "999999999.99")] public decimal RedeemAmount { get; set; }
    public Guid? ShiftId { get; set; }
    /// <summary>Who rang up the sale; it may sync later while someone else is signed in.</summary>
    [MaxLength(450)] public string? CashierId { get; set; }
    [MaxLength(160)] public string? CustomerName { get; set; }
    [EmailAddress, MaxLength(256)] public string? CustomerEmail { get; set; }
    [MaxLength(40)] public string? CustomerPhone { get; set; }
    [MaxLength(500)] public string? Note { get; set; }
    public DateTimeOffset? RecordedAt { get; set; }
}

public sealed class PosPaymentDto
{
    public PaymentMethod Method { get; set; }
    public decimal Amount { get; set; }
    public decimal? Tendered { get; set; }
    public string? Reference { get; set; }
}

public sealed class PosSaleItemDto
{
    public Guid Id { get; set; }
    public Guid ProductId { get; set; }
    public Guid? VariantId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Image { get; set; }
    public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
    public decimal DiscountAmount { get; set; }
    public decimal Total { get; set; }
    public int RefundedQuantity { get; set; }
}

public sealed class PosRefundDto
{
    public Guid Id { get; set; }
    public PaymentMethod Method { get; set; }
    public decimal Amount { get; set; }
    public string Reason { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public string? RefundedBy { get; set; }
}

public sealed class PosSaleResponse
{
    public Guid Id { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public string PosTransactionId { get; set; } = string.Empty;
    public OrderStatus Status { get; set; }
    public PaymentStatus PaymentStatus { get; set; }
    public PaymentMethod PaymentMethod { get; set; }
    public decimal SubTotal { get; set; }
    public decimal Discount { get; set; }
    public decimal Tax { get; set; }
    public decimal Total { get; set; }
    public decimal RefundedAmount { get; set; }
    public DateTime CreatedAt { get; set; }
    public int LoyaltyPointsEarned { get; set; }
    public int LoyaltyPointsRedeemed { get; set; }
    public int MemberPoints { get; set; }
    public string? CustomerName { get; set; }
    public string? CustomerEmail { get; set; }
    public string? CustomerPhone { get; set; }
    public string? Cashier { get; set; }
    public string? RegisterName { get; set; }
    public string? Note { get; set; }
    /// <summary>Differences a manager should look at, such as an old price used offline or a stock shortfall.</summary>
    public string? ReviewNote { get; set; }
    public List<PosSaleItemDto> Items { get; set; } = new();
    public List<PosPaymentDto> Payments { get; set; } = new();
    public List<PosRefundDto> Refunds { get; set; } = new();
}

public sealed class PosSaleSummaryDto
{
    public Guid Id { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public string PosTransactionId { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
    public OrderStatus Status { get; set; }
    public PaymentMethod PaymentMethod { get; set; }
    public decimal Total { get; set; }
    public decimal RefundedAmount { get; set; }
    public int ItemCount { get; set; }
    public string? CustomerName { get; set; }
    public string? Cashier { get; set; }
    public bool NeedsReview { get; set; }
}

public sealed class PosRefundLineRequest
{
    [Required] public Guid OrderItemId { get; set; }
    [Range(1, 999_999)] public int Quantity { get; set; }
    public bool Restock { get; set; } = true;
}

public sealed class PosRefundRequest
{
    [Required] public Guid TransactionId { get; set; }
    [Required] public Guid ShiftId { get; set; }
    [Required, MinLength(1), MaxLength(200)] public List<PosRefundLineRequest> Items { get; set; } = new();
    public PaymentMethod Method { get; set; } = PaymentMethod.Cash;
    [Required, StringLength(300, MinimumLength = 2)] public string Reason { get; set; } = string.Empty;
}

public sealed class PosRefundPreviewRequest
{
    [Required, MinLength(1), MaxLength(200)] public List<PosRefundLineRequest> Items { get; set; } = new();
}

public sealed class PosMembershipResponse
{
    public bool Found { get; set; }
    public Guid? MemberId { get; set; }
    public string? Name { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public int Points { get; set; }
    public decimal EligibleSpend { get; set; }
    public decimal SpendToNextPoint { get; set; }
}

public sealed class OpenShiftRequest
{
    /// <summary>Created on the register, so a shift opened offline keeps its identity when it syncs.</summary>
    [Required] public Guid Id { get; set; }
    [Required, StringLength(60, MinimumLength = 1)] public string RegisterName { get; set; } = string.Empty;
    [Range(typeof(decimal), "0", "999999999.99")] public decimal OpeningFloat { get; set; }
    public DateTimeOffset? OpenedAt { get; set; }
}

public sealed class CashMovementRequest
{
    [Required] public Guid Id { get; set; }
    [EnumDataType(typeof(CashMovementType))] public CashMovementType Type { get; set; }
    [Range(typeof(decimal), "0.01", "999999999.99")] public decimal Amount { get; set; }
    [Required, StringLength(200, MinimumLength = 2)] public string Reason { get; set; } = string.Empty;
}

public sealed class CloseShiftRequest
{
    [Range(typeof(decimal), "0", "999999999.99")] public decimal CountedCash { get; set; }
    [MaxLength(500)] public string? Note { get; set; }
}

public sealed class CashMovementDto
{
    public Guid Id { get; set; }
    public CashMovementType Type { get; set; }
    public decimal Amount { get; set; }
    public string Reason { get; set; } = string.Empty;
    public DateTime CreatedAt { get; set; }
}

/// <summary>X report while the shift is open, Z report once it is closed.</summary>
public sealed class ShiftReportDto
{
    public Guid Id { get; set; }
    public string RegisterName { get; set; } = string.Empty;
    public string OpenedByUserId { get; set; } = string.Empty;
    public string? OpenedBy { get; set; }
    public string? ClosedBy { get; set; }
    public DateTime OpenedAt { get; set; }
    public DateTime? ClosedAt { get; set; }
    public decimal OpeningFloat { get; set; }
    public int SalesCount { get; set; }
    public int ItemsSold { get; set; }
    public decimal GrossSales { get; set; }
    public decimal Discounts { get; set; }
    public decimal Tax { get; set; }
    public decimal SalesTotal { get; set; }
    public decimal CashSales { get; set; }
    public decimal CardSales { get; set; }
    public int RefundCount { get; set; }
    public decimal Refunds { get; set; }
    public decimal CashRefunds { get; set; }
    public decimal CardRefunds { get; set; }
    public decimal PaidIn { get; set; }
    public decimal PaidOut { get; set; }
    public decimal NetSales { get; set; }
    public decimal ExpectedCash { get; set; }
    public decimal? CountedCash { get; set; }
    public decimal? Variance { get; set; }
    public string? ClosingNote { get; set; }
    public List<CashMovementDto> Movements { get; set; } = new();
}

public sealed class ShiftSummaryDto
{
    public Guid Id { get; set; }
    public string RegisterName { get; set; } = string.Empty;
    public string? OpenedBy { get; set; }
    public DateTime OpenedAt { get; set; }
    public DateTime? ClosedAt { get; set; }
    public decimal? ExpectedCash { get; set; }
    public decimal? CountedCash { get; set; }
    public decimal? Variance { get; set; }
}

public sealed class EmailReceiptRequest
{
    [Required, EmailAddress, MaxLength(256)] public string Email { get; set; } = string.Empty;
}
