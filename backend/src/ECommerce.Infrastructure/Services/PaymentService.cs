using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public sealed class PaymentService(AppDbContext db, IPaymentGateway gateway, IOrderService orders, INotificationService notifications, IStoreSettingsService settings, ILogger<PaymentService> log) : IPaymentService
{
    /// <summary>Extra time for someone who is still on the gateway's page when the window closes.</summary>
    public static readonly TimeSpan Grace = TimeSpan.FromMinutes(15);

    public PaymentOptionsDto Options => new(gateway.Enabled, gateway.Test, (int)OrderService.PaymentWindow.TotalMinutes);

    public async Task<StartPaymentDto?> StartAsync(Guid orderId, string userId, CancellationToken ct = default)
    {
        if (!await db.Orders.AnyAsync(o => o.Id == orderId && o.UserId == userId && !o.IsDeleted, ct)) return null;
        // Someone who paid and came back by another route must not pay twice.
        if (!await CheckOrderAsync(orderId, userId, ct)) throw new InvalidOperationException("We’re still checking your last payment. Please try again in a minute.");
        db.ChangeTracker.Clear();
        var o = await db.Orders.AsNoTracking().Include(x => x.Items).Include(x => x.ShippingAddress).FirstAsync(x => x.Id == orderId, ct);
        if (o.PaymentMethod != PaymentMethod.Online) throw new InvalidOperationException("This order is paid on delivery.");
        if (o.PaymentStatus == PaymentStatus.Paid) return new(null, true);
        if (o.Status != OrderStatus.Pending || o.PaymentStatus != PaymentStatus.Pending || DateTime.UtcNow > o.CreatedAt + OrderService.PaymentWindow)
            throw new InvalidOperationException("The time to pay for this order has passed. Please order the items again.");
        if (await db.OnlinePayments.AnyAsync(p => p.OrderId == orderId && p.Status == OnlinePaymentStatus.Review && !p.Refunds.Any(r => r.Status != OnlineRefundStatus.Failed), ct))
            throw new InvalidOperationException("We received a payment for this order and are checking it. There’s no need to pay again.");

        var email = o.GuestEmail ?? await db.Users.Where(u => u.Id == userId).Select(u => u.Email).FirstOrDefaultAsync(ct);
        var payment = new OnlinePayment { OrderId = o.Id, Provider = gateway.Name, TransactionId = "P" + Guid.NewGuid().ToString("N")[..28], Amount = o.Total, Currency = (await settings.GetAsync(ct)).Currency };
        // Saved first, so that a payment can never arrive for a reference we don't know.
        db.OnlinePayments.Add(payment);
        await db.SaveChangesAsync(ct);
        var a = o.ShippingAddress;
        try
        {
            return new(await gateway.StartAsync(new GatewayCharge(payment.TransactionId, payment.Amount, payment.Currency, o.OrderNumber, o.Items.Sum(i => i.Quantity),
                a?.FullName ?? "", email ?? "", a?.Phone ?? "", a?.Street ?? "", a?.City ?? "", a?.State ?? "", a?.ZipCode ?? "", a?.Country ?? ""), ct), false);
        }
        catch (InvalidOperationException) { payment.Status = OnlinePaymentStatus.NotPaid; await db.SaveChangesAsync(ct); throw; }
    }

    public async Task<(Guid OrderId, GatewayState State)?> SettleAsync(string transactionId, string? validationId, CancellationToken ct = default)
    {
        var p = await db.OnlinePayments.AsNoTracking().FirstOrDefaultAsync(x => x.TransactionId == transactionId, ct);
        if (p == null) return null;
        if (p.Status is OnlinePaymentStatus.Paid or OnlinePaymentStatus.Review) return (p.OrderId, GatewayState.Paid);
        if (p.Provider != gateway.Name) return (p.OrderId, GatewayState.Unknown); // taken by a gateway that is no longer set up
        var check = await gateway.CheckAsync(transactionId, validationId, ct);
        // A wrong or reused validation number says nothing about this payment, so ask by our own reference.
        if (validationId != null && (check.State == GatewayState.NotPaid || (check.State == GatewayState.Paid && check.TransactionId != transactionId))) check = await gateway.CheckAsync(transactionId, null, ct);
        if (check.State == GatewayState.NotPaid) await db.OnlinePayments.Where(x => x.Id == p.Id && x.Status == OnlinePaymentStatus.Started).ExecuteUpdateAsync(s => s.SetProperty(x => x.Status, OnlinePaymentStatus.NotPaid), ct);
        if (check.State == GatewayState.Paid) await RecordAsync(p.Id, check, ct);
        return (p.OrderId, check.State);
    }

    private async Task RecordAsync(Guid paymentId, GatewayCheck check, CancellationToken ct)
    {
        var paidOrder = await InTransactionAsync(paymentId, p =>
        {
            if (p.Status is OnlinePaymentStatus.Paid or OnlinePaymentStatus.Review) return Task.FromResult<Guid?>(null);
            p.BankTransactionId = Cut(check.BankTransactionId, 100); p.Method = Cut(check.Method, 100); p.PaidAt = DateTime.UtcNow;
            if (check.TransactionId != p.TransactionId || check.Amount != p.Amount || !check.Currency.Equals(p.Currency, StringComparison.OrdinalIgnoreCase))
                return Hold(p, $"The gateway reports {check.Amount:0.00} {check.Currency}, but the order asked for {p.Amount:0.00} {p.Currency}.");
            if (check.Risky) return Hold(p, "The gateway marked this payment as risky. Check with the customer before you accept it.");
            return Task.FromResult(Accept(p));
        }, ct);
        if (paidOrder is { } id) await TellCustomerAsync(id, ct);
    }

    private Task<Guid?> Hold(OnlinePayment p, string why)
    {
        p.Status = OnlinePaymentStatus.Review; p.Attention = why; p.Order.UpdatedAt = DateTime.UtcNow;
        log.LogWarning("Payment {TransactionId} needs review: {Reason}", p.TransactionId, why);
        return Task.FromResult<Guid?>(null);
    }

    /// <summary>The order that is now paid, or null when the money arrived for an order that no longer needs it.</summary>
    private Guid? Accept(OnlinePayment p)
    {
        p.Status = OnlinePaymentStatus.Paid; p.Attention = null; p.UpdatedAt = p.Order.UpdatedAt = DateTime.UtcNow;
        if (p.Order.PaymentStatus != PaymentStatus.Pending) p.Attention = "This order was already paid, so the customer paid twice. Refund this payment.";
        else if (p.Order.Status != OrderStatus.Pending) p.Attention = "The money arrived after the order was cancelled. Refund this payment.";
        if (p.Attention != null) { log.LogWarning("Payment {TransactionId} needs a refund: {Reason}", p.TransactionId, p.Attention); if (p.Order.PaymentStatus == PaymentStatus.Pending) p.Order.PaymentStatus = PaymentStatus.Paid; return null; }
        p.Order.PaymentStatus = PaymentStatus.Paid;
        return p.OrderId;
    }

    /// <summary>Locks the order, so that two notices, a cancellation and a refund can't act on it at once.</summary>
    private Task<T> InTransactionAsync<T>(Guid paymentId, Func<OnlinePayment, Task<T>> change, CancellationToken ct)
        => db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            db.ChangeTracker.Clear();
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT 1 FROM "Orders" WHERE "Id" = (SELECT "OrderId" FROM "OnlinePayments" WHERE "Id" = {paymentId}) FOR UPDATE""", ct);
            var p = await db.OnlinePayments.Include(x => x.Order).ThenInclude(o => o.OnlinePayments).ThenInclude(x => x.Refunds).FirstAsync(x => x.Id == paymentId, ct);
            var result = await change(p);
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return result;
        });

    private async Task TellCustomerAsync(Guid orderId, CancellationToken ct)
    {
        try
        {
            var o = await db.Orders.AsNoTracking().Where(x => x.Id == orderId).Select(x => new { x.UserId, x.OrderNumber }).FirstAsync(ct);
            await notifications.AddAsync(o.UserId, $"paid:{orderId}", "order", "Payment received", $"{o.OrderNumber}. Thank you! We’ll let you know when it ships.", $"/account/orders/{orderId}", ct);
            await orders.SendPaidEmailAsync(orderId, ct);
        }
        catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested) { log.LogWarning(e, "The customer could not be told that order {OrderId} is paid.", orderId); }
    }

    public async Task<bool> CheckOrderAsync(Guid orderId, string? userId, CancellationToken ct = default)
    {
        var open = await db.OnlinePayments.AsNoTracking().Where(p => p.OrderId == orderId && p.Status == OnlinePaymentStatus.Started && (userId == null || p.Order.UserId == userId)).Select(p => p.TransactionId).ToListAsync(ct);
        var sure = true;
        foreach (var id in open) if (await SettleAsync(id, null, ct) is { State: GatewayState.Unknown }) sure = false;
        return sure;
    }

    public async Task SweepAsync(CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        // The gateway's notice can get lost, and a payment marked as not paid can still complete.
        var quiet = now.AddMinutes(-3); var recent = now - OrderService.PaymentWindow - Grace - TimeSpan.FromMinutes(30);
        var open = await db.OnlinePayments.AsNoTracking().Where(p => p.Provider == gateway.Name && ((p.Status == OnlinePaymentStatus.Started && p.CreatedAt < quiet) || (p.Status == OnlinePaymentStatus.NotPaid && p.CreatedAt > recent && p.CreatedAt < quiet)))
            .OrderBy(p => p.CreatedAt).Select(p => p.TransactionId).Take(100).ToListAsync(ct);
        foreach (var id in open) await TryAsync(() => SettleAsync(id, null, ct));

        var late = now - OrderService.PaymentWindow - Grace;
        var unpaid = await db.Orders.AsNoTracking().Where(o => o.PaymentMethod == PaymentMethod.Online && o.PaymentStatus == PaymentStatus.Pending && o.Status == OrderStatus.Pending && !o.IsDeleted && o.CreatedAt < late
                && !o.OnlinePayments.Any(p => p.Status == OnlinePaymentStatus.Started || (p.Status == OnlinePaymentStatus.Review && !p.Refunds.Any(r => r.Status != OnlineRefundStatus.Failed)))) // no clear answer yet
            .OrderBy(o => o.CreatedAt).Select(o => o.Id).Take(100).ToListAsync(ct);
        foreach (var id in unpaid) await TryAsync(() => orders.CancelUnpaidAsync(id, ct));

        var refunds = await db.OnlineRefunds.AsNoTracking().Where(r => r.Status == OnlineRefundStatus.Processing && r.GatewayReference != null && r.Payment.Provider == gateway.Name && (r.UpdatedAt ?? r.CreatedAt) < now.AddMinutes(-30))
            .OrderBy(r => r.UpdatedAt ?? r.CreatedAt).Select(r => new { r.Id, r.PaymentId, r.GatewayReference }).Take(50).ToListAsync(ct);
        foreach (var r in refunds) await TryAsync(async () => { await FinishRefundAsync(r.PaymentId, r.Id, await gateway.CheckRefundAsync(r.GatewayReference!, ct), ct); return true; });

        async Task TryAsync<T>(Func<Task<T>> work)
        {
            try { await work(); }
            catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested) { log.LogWarning(e, "A payment could not be checked. Trying again later."); }
        }
    }

    private static decimal Refundable(OnlinePayment p) => p.Status is OnlinePaymentStatus.Paid or OnlinePaymentStatus.Review ? p.Amount - p.Refunds.Where(r => r.Status != OnlineRefundStatus.Failed).Sum(r => r.Amount) : 0;

    public async Task<IReadOnlyList<OnlinePaymentDto>> GetForOrderAsync(Guid orderId, CancellationToken ct = default)
        => (await db.OnlinePayments.AsNoTracking().Include(p => p.Refunds).Where(p => p.OrderId == orderId).OrderByDescending(p => p.CreatedAt).ToListAsync(ct))
            .Select(p => new OnlinePaymentDto(p.Id, p.Provider, p.TransactionId, p.Status, p.Amount, p.Currency, p.Method, p.BankTransactionId, p.CreatedAt, p.PaidAt, p.Attention, Refundable(p),
                p.Refunds.OrderByDescending(r => r.CreatedAt).Select(r => new OnlineRefundDto(r.Id, r.Amount, r.Reason, r.Status, r.GatewayReference, r.Error, r.CreatedAt, r.CompletedAt)).ToList())).ToList();

    public async Task<IReadOnlyList<OnlinePaymentDto>> RefundAsync(Guid paymentId, RefundPaymentRequest request, string staffId, CancellationToken ct = default)
    {
        if (decimal.Round(request.Amount, 2) != request.Amount) throw new InvalidOperationException("Enter an amount with at most two decimals.");
        var known = await db.OnlinePayments.AsNoTracking().FirstOrDefaultAsync(p => p.Id == paymentId, ct) ?? throw new InvalidOperationException("Payment not found.");
        if (!request.AlreadyReturned && known.Provider != gateway.Name) throw new InvalidOperationException($"This was paid through {known.Provider}, which isn’t set up here now. Refund it there and record it as already returned.");
        // The refund is on record before the gateway is asked, so a crash or a second click can't return the money twice.
        var id = Guid.NewGuid();
        var bank = await InTransactionAsync(paymentId, p =>
        {
            var left = Refundable(p);
            if (left <= 0) throw new InvalidOperationException("There is nothing left to refund on this payment.");
            if (request.Amount > left) throw new InvalidOperationException($"At most {left:0.00} {p.Currency} can still be refunded.");
            if (!request.AlreadyReturned && string.IsNullOrEmpty(p.BankTransactionId)) throw new InvalidOperationException("The gateway gave no bank reference for this payment. Refund it in the gateway’s panel and record it as already returned.");
            db.OnlineRefunds.Add(new OnlineRefund { Id = id, PaymentId = p.Id, Amount = request.Amount, Reason = request.Reason.Trim(), RequestedByUserId = staffId });
            p.Order.UpdatedAt = DateTime.UtcNow;
            return Task.FromResult(p.BankTransactionId);
        }, ct);
        // From here on the outcome is recorded even if the browser goes away.
        var answer = request.AlreadyReturned ? new GatewayRefund(OnlineRefundStatus.Done) : await gateway.RefundAsync(bank!, request.Amount, request.Reason.Trim(), id.ToString("N")[..28], CancellationToken.None);
        await FinishRefundAsync(paymentId, id, answer, CancellationToken.None);
        return await GetForOrderAsync(known.OrderId, ct);
    }

    private async Task FinishRefundAsync(Guid paymentId, Guid refundId, GatewayRefund answer, CancellationToken ct)
    {
        var told = await InTransactionAsync(paymentId, p =>
        {
            var r = p.Refunds.First(x => x.Id == refundId);
            var news = r.Status != answer.Status && answer.Status == OnlineRefundStatus.Done;
            r.Status = answer.Status; r.GatewayReference = Cut(answer.Reference, 100) ?? r.GatewayReference; r.Error = Cut(answer.Error, 500); r.UpdatedAt = DateTime.UtcNow;
            if (answer.Status == OnlineRefundStatus.Done) r.CompletedAt ??= DateTime.UtcNow;
            if (Refundable(p) == 0 && p.Refunds.All(x => x.Status is OnlineRefundStatus.Done or OnlineRefundStatus.Failed)) p.Attention = null;
            // Refunded once every payment for the order has been fully returned.
            var received = p.Order.OnlinePayments.Where(x => x.Status == OnlinePaymentStatus.Paid).ToList();
            if (received.Count > 0) p.Order.PaymentStatus = received.All(x => x.Amount <= x.Refunds.Where(y => y.Status == OnlineRefundStatus.Done).Sum(y => y.Amount)) ? PaymentStatus.Refunded : PaymentStatus.Paid;
            p.Order.UpdatedAt = DateTime.UtcNow;
            return Task.FromResult(news ? (p.Order.UserId, p.Order.Id, p.Order.OrderNumber, r.Amount, p.Currency) : default);
        }, ct);
        if (told.UserId != null) await notifications.AddAsync(told.UserId, $"refund:{refundId}", "order", "Refund sent", $"{told.OrderNumber}. {told.Amount:0.00} {told.Currency} is on its way back to how you paid.", $"/account/orders/{told.Id}", ct);
    }

    public async Task<IReadOnlyList<OnlinePaymentDto>> ResolveRefundAsync(Guid refundId, bool returned, CancellationToken ct = default)
    {
        var r = await db.OnlineRefunds.AsNoTracking().Where(x => x.Id == refundId).Select(x => new { x.PaymentId, x.Payment.OrderId, x.Status }).FirstOrDefaultAsync(ct) ?? throw new InvalidOperationException("Refund not found.");
        if (r.Status is not (OnlineRefundStatus.Requested or OnlineRefundStatus.Processing)) throw new InvalidOperationException("This refund is already settled.");
        await FinishRefundAsync(r.PaymentId, refundId, returned ? new GatewayRefund(OnlineRefundStatus.Done) : new GatewayRefund(OnlineRefundStatus.Failed, null, "Not returned, according to the gateway’s panel."), ct);
        return await GetForOrderAsync(r.OrderId, ct);
    }

    public async Task<IReadOnlyList<OnlinePaymentDto>> AcceptAsync(Guid paymentId, CancellationToken ct = default)
    {
        var orderId = await db.OnlinePayments.Where(p => p.Id == paymentId).Select(p => (Guid?)p.OrderId).FirstOrDefaultAsync(ct) ?? throw new InvalidOperationException("Payment not found.");
        var paid = await InTransactionAsync(paymentId, p => p.Status == OnlinePaymentStatus.Review && Refundable(p) == p.Amount ? Task.FromResult(Accept(p)) : throw new InvalidOperationException("This payment isn’t waiting for review."), ct);
        if (paid is { } id) await TellCustomerAsync(id, ct);
        return await GetForOrderAsync(orderId, ct);
    }

    private static string? Cut(string? v, int max) => string.IsNullOrWhiteSpace(v) ? null : v.Length <= max ? v : v[..max];
}
