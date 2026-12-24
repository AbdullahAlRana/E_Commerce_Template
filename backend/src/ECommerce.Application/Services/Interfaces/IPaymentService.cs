using System.ComponentModel.DataAnnotations;
using ECommerce.Domain.Enums;

namespace ECommerce.Application.Services.Interfaces;

public record GatewayCharge(string TransactionId, decimal Amount, string Currency, string OrderNumber, int Units, string Name, string Email, string Phone, string Street, string City, string State, string PostalCode, string Country);
public enum GatewayState { Unknown, NotPaid, Paid }
/// <param name="State">Unknown when the gateway couldn't be reached: nothing may be concluded from it.</param>
public record GatewayCheck(GatewayState State, string? TransactionId = null, decimal Amount = 0, string Currency = "", string? BankTransactionId = null, string? Method = null, bool Risky = false);
public record GatewayRefund(OnlineRefundStatus Status, string? Reference = null, string? Error = null);

/// <summary>A payment company whose own page takes the money. Card numbers never reach this store.</summary>
public interface IPaymentGateway
{
    string Name { get; }
    bool Enabled { get; }
    /// <summary>True when no real money moves.</summary>
    bool Test { get; }
    /// <summary>Address of the page where the customer pays.</summary>
    Task<string> StartAsync(GatewayCharge charge, CancellationToken ct = default);
    /// <summary>Asks the gateway itself. What a browser brings back is never proof of payment.</summary>
    Task<GatewayCheck> CheckAsync(string transactionId, string? validationId, CancellationToken ct = default);
    Task<GatewayRefund> RefundAsync(string bankTransactionId, decimal amount, string reason, string refundId, CancellationToken ct = default);
    Task<GatewayRefund> CheckRefundAsync(string reference, CancellationToken ct = default);
}

public record PaymentOptionsDto(bool Online, bool Test, int MinutesToPay);
public record StartPaymentDto(string? Url, bool Paid);
public record OnlineRefundDto(Guid Id, decimal Amount, string Reason, OnlineRefundStatus Status, string? GatewayReference, string? Error, DateTime CreatedAt, DateTime? CompletedAt);
public record OnlinePaymentDto(Guid Id, string Provider, string TransactionId, OnlinePaymentStatus Status, decimal Amount, string Currency, string? Method, string? BankTransactionId, DateTime CreatedAt, DateTime? PaidAt, string? Attention, decimal Refundable, IReadOnlyList<OnlineRefundDto> Refunds);
public class RefundPaymentRequest
{
    [Range(0.01, 100000000)] public decimal Amount { get; set; }
    [Required, StringLength(200, MinimumLength = 2)] public string Reason { get; set; } = string.Empty;
    /// <summary>The money was already returned in the gateway's own panel; only record it here.</summary>
    public bool AlreadyReturned { get; set; }
}
public class ResolveRefundRequest { public bool Returned { get; set; } }

public interface IPaymentService
{
    PaymentOptionsDto Options { get; }
    /// <summary>Null when it isn't this customer's order.</summary>
    Task<StartPaymentDto?> StartAsync(Guid orderId, string userId, CancellationToken ct = default);
    /// <summary>The order this reference belongs to, after checking it with the gateway. Null for an unknown reference.</summary>
    Task<(Guid OrderId, GatewayState State)?> SettleAsync(string transactionId, string? validationId, CancellationToken ct = default);
    /// <summary>Checks every open attempt of an order. False when the gateway couldn't be reached for one of them.</summary>
    Task<bool> CheckOrderAsync(Guid orderId, string? userId, CancellationToken ct = default);
    /// <summary>Settles payments whose notice never came, cancels unpaid orders and follows refunds.</summary>
    Task SweepAsync(CancellationToken ct = default);
    Task<IReadOnlyList<OnlinePaymentDto>> GetForOrderAsync(Guid orderId, CancellationToken ct = default);
    Task<IReadOnlyList<OnlinePaymentDto>> RefundAsync(Guid paymentId, RefundPaymentRequest request, string staffId, CancellationToken ct = default);
    /// <summary>Staff looked up an unanswered refund in the gateway's panel.</summary>
    Task<IReadOnlyList<OnlinePaymentDto>> ResolveRefundAsync(Guid refundId, bool returned, CancellationToken ct = default);
    /// <summary>Staff accept a payment that was held for review.</summary>
    Task<IReadOnlyList<OnlinePaymentDto>> AcceptAsync(Guid paymentId, CancellationToken ct = default);
}
