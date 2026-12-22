using ECommerce.Application.DTOs.Pos;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;

namespace ECommerce.Tests;

public sealed class PosServiceTests(PosDatabase db) : IClassFixture<PosDatabase>
{
    private static PosSaleRequest Sale(Product p, int qty = 1, Guid? shift = null, decimal lineDiscount = 0) => new()
    {
        TransactionId = Guid.NewGuid(), ShiftId = shift,
        Items = { new PosSaleLineRequest { ProductId = p.Id, Quantity = qty, ExpectedUnitPrice = p.Price, DiscountAmount = lineDiscount } }
    };
    private static PosRefundRequest Refund(PosSaleResponse s, Guid shift, int qty, bool restock = true, PaymentMethod method = PaymentMethod.Cash) => new()
    {
        TransactionId = Guid.NewGuid(), ShiftId = shift, Method = method, Reason = "Changed mind",
        Items = { new PosRefundLineRequest { OrderItemId = s.Items[0].Id, Quantity = qty, Restock = restock } }
    };
    private static async Task<PosException> Fails(int status, Func<Task> act) { var e = await Assert.ThrowsAsync<PosException>(act); Assert.Equal(status, e.StatusCode); return e; }

    [Fact]
    public async Task Sale_records_totals_stock_and_completed_status()
    {
        var p = await db.ProductAsync(19.99m, 10);
        var r = await db.Service().RecordSaleAsync(PosDatabase.Cashier, Sale(p, 3));
        Assert.Equal((59.97m, 6.00m, 65.97m), (r.SubTotal, r.Tax, r.Total));
        Assert.Equal((OrderStatus.Delivered, PaymentStatus.Paid), (r.Status, r.PaymentStatus));
        Assert.Null(r.ReviewNote);
        Assert.Equal(7, await db.StockAsync(p.Id));
    }

    [Fact]
    public async Task Same_transaction_sent_concurrently_is_recorded_once()
    {
        var p = await db.ProductAsync(10m, 50);
        var sale = Sale(p, 2);
        var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(async _ =>
        {
            for (var i = 0; ; i++) try { return await db.Service().RecordSaleAsync(PosDatabase.Cashier, sale); } catch (PosException e) when (e.StatusCode == 503 && i < 5) { }
        }));
        Assert.Single(results.Select(r => r.Id).Distinct());
        Assert.Equal(48, await db.StockAsync(p.Id));
    }

    [Fact]
    public async Task Concurrent_sales_never_lose_or_oversell_stock()
    {
        var p = await db.ProductAsync(10m, 5);
        var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => db.Service().RecordSaleAsync(PosDatabase.Cashier, Sale(p))));
        Assert.Equal(0, await db.StockAsync(p.Id));
        Assert.Equal(3, results.Count(r => r.ReviewNote?.Contains("beyond recorded stock") == true));
    }

    [Fact]
    public async Task Split_payment_must_add_up_and_counts_each_tender()
    {
        var p = await db.ProductAsync(100m);
        var shift = await db.OpenShiftAsync();
        var sale = Sale(p, 1, shift.Id);
        sale.Payments = new() { new() { Method = PaymentMethod.Cash, Amount = 50m, Tendered = 60m }, new() { Method = PaymentMethod.CardTerminal, Amount = 59m } };
        await Fails(400, () => db.Service().RecordSaleAsync(PosDatabase.Admin, sale));
        Assert.Equal(100, await db.StockAsync(p.Id));
        sale.Payments[1].Amount = 60m;
        var r = await db.Service().RecordSaleAsync(PosDatabase.Admin, sale);
        Assert.Equal(2, r.Payments.Count);
        var report = await db.Service().GetShiftReportAsync(PosDatabase.Admin, shift.Id);
        Assert.Equal((50m, 60m, 150m), (report.CashSales, report.CardSales, report.ExpectedCash));
    }

    [Fact]
    public async Task Bad_tenders_are_rejected()
    {
        var p = await db.ProductAsync(10m);
        var card = Sale(p); card.Payments = new() { new() { Method = PaymentMethod.CardTerminal, Amount = 11m, Reference = "4111 1111 1111 1111" } };
        await Fails(400, () => db.Service().RecordSaleAsync(PosDatabase.Admin, card));
        var shortCash = Sale(p); shortCash.Payments = new() { new() { Method = PaymentMethod.Cash, Amount = 11m, Tendered = 5m } };
        await Fails(400, () => db.Service().RecordSaleAsync(PosDatabase.Admin, shortCash));
        var wrongMethod = Sale(p); wrongMethod.PaymentMethod = PaymentMethod.CashOnDelivery;
        await Fails(400, () => db.Service().RecordSaleAsync(PosDatabase.Admin, wrongMethod));
    }

    [Fact]
    public async Task Cashier_discount_is_limited_and_admin_is_not()
    {
        var p = await db.ProductAsync(100m);
        var r = await db.Service().RecordSaleAsync(PosDatabase.Cashier, Sale(p, 1, null, 10m));
        Assert.Equal((90m, 9m, 99m), (r.SubTotal, r.Tax, r.Total));
        await Fails(403, () => db.Service().RecordSaleAsync(PosDatabase.Cashier, Sale(p, 1, null, 11m)));
        var split = Sale(p, 1, null, 6m); split.DiscountAmount = 6m;
        await Fails(403, () => db.Service().RecordSaleAsync(PosDatabase.Cashier, split));
        await db.Service().RecordSaleAsync(PosDatabase.Admin, Sale(p, 1, null, 50m));
    }

    [Fact]
    public async Task Offline_sale_keeps_price_tax_and_cashier_and_is_flagged()
    {
        var p = await db.ProductAsync(20m);
        var sale = Sale(p);
        sale.Items[0].ExpectedUnitPrice = 15m; sale.CapturedTax = 3m; sale.CashierId = PosDatabase.CashierId;
        sale.RecordedAt = DateTimeOffset.UtcNow.AddDays(-2);
        var r = await db.Service().RecordSaleAsync(PosDatabase.Admin, sale);
        Assert.Equal(18m, r.Total);
        Assert.Contains("catalog price", r.ReviewNote);
        Assert.Contains("Tax charged", r.ReviewNote);
        Assert.StartsWith(PosDatabase.CashierId, r.Cashier);
        Assert.True(r.CreatedAt < DateTime.UtcNow.AddDays(-1));
    }

    [Fact]
    public async Task Partial_refunds_add_up_to_exactly_what_was_paid()
    {
        var p = await db.ProductAsync(3.33m, 10);
        var shift = await db.OpenShiftAsync();
        var sale = Sale(p, 3, shift.Id); sale.DiscountAmount = 1m;
        var r = await db.Service().RecordSaleAsync(PosDatabase.Admin, sale);
        for (var i = 0; i < 3; i++) r = await db.Service().RefundAsync(PosDatabase.Admin, r.Id, Refund(r, shift.Id, 1, restock: i != 1));
        Assert.Equal(r.Total, r.RefundedAmount);
        Assert.Equal((OrderStatus.Refunded, PaymentStatus.Refunded), (r.Status, r.PaymentStatus));
        Assert.Equal(9, await db.StockAsync(p.Id)); // the damaged unit stays out
        var report = await db.Service().GetShiftReportAsync(PosDatabase.Admin, shift.Id);
        Assert.Equal((0m, 100m, 3), (report.NetSales, report.ExpectedCash, report.RefundCount));
        await Fails(409, () => db.Service().RefundAsync(PosDatabase.Admin, r.Id, Refund(r, shift.Id, 1)));
    }

    [Fact]
    public async Task Concurrent_refunds_cannot_return_more_than_was_sold()
    {
        var p = await db.ProductAsync(10m, 10);
        var shift = await db.OpenShiftAsync();
        var r = await db.Service().RecordSaleAsync(PosDatabase.Admin, Sale(p, 2, shift.Id));
        var outcomes = await Task.WhenAll(Enumerable.Range(0, 5).Select(async _ =>
        {
            try { await db.Service().RefundAsync(PosDatabase.Admin, r.Id, Refund(r, shift.Id, 1)); return true; } catch (PosException) { return false; }
        }));
        Assert.Equal(2, outcomes.Count(x => x));
        Assert.Equal(10, await db.StockAsync(p.Id));
        Assert.Equal(r.Total, (await db.Service().GetSaleAsync(r.Id))!.RefundedAmount);
    }

    [Fact]
    public async Task Refund_retry_is_safe_and_needs_permission_and_an_open_shift()
    {
        var p = await db.ProductAsync(10m, 10);
        var shift = await db.OpenShiftAsync();
        var r = await db.Service().RecordSaleAsync(PosDatabase.Admin, Sale(p, 2, shift.Id));
        await Fails(403, () => db.Service().RefundAsync(PosDatabase.Cashier, r.Id, Refund(r, shift.Id, 1)));
        await Fails(409, () => db.Service().RefundAsync(PosDatabase.Admin, r.Id, Refund(r, Guid.NewGuid(), 1)));
        var refund = Refund(r, shift.Id, 1);
        await db.Service().RefundAsync(PosDatabase.Admin, r.Id, refund);
        var again = await db.Service().RefundAsync(PosDatabase.Admin, r.Id, refund);
        Assert.Equal(11m, again.RefundedAmount);
        Assert.Equal(9, await db.StockAsync(p.Id));
        var allowed = PosDatabase.Settings(); allowed.PosCashierCanRefund = true;
        await db.Service(allowed).RefundAsync(PosDatabase.Cashier, r.Id, Refund(r, shift.Id, 1, method: PaymentMethod.CardTerminal));
        Assert.Equal(11m, (await db.Service().GetShiftReportAsync(PosDatabase.Admin, shift.Id)).CardRefunds);
    }

    [Fact]
    public async Task Loyalty_is_earned_redeemed_and_reversed()
    {
        var p = await db.ProductAsync(250m);
        var shift = await db.OpenShiftAsync();
        var phone = "555" + Random.Shared.Next(1000000, 9999999);
        var first = Sale(p, 1, shift.Id); first.CustomerPhone = phone; first.CustomerName = "Sam";
        Assert.Equal(2, (await db.Service().RecordSaleAsync(PosDatabase.Cashier, first)).MemberPoints);
        var second = Sale(p, 1, shift.Id); second.CustomerPhone = phone; second.RedeemPoints = 2; second.RedeemAmount = 2m;
        var r = await db.Service().RecordSaleAsync(PosDatabase.Cashier, second);
        Assert.Equal((2m, 2, 2), (r.Discount, r.LoyaltyPointsEarned, r.MemberPoints)); // spend 250 + 248 = 498
        Assert.Null(r.ReviewNote);
        await db.Service().RefundAsync(PosDatabase.Admin, r.Id, Refund(r, shift.Id, 1));
        var member = await db.Service().LookupMembershipAsync(null, phone);
        Assert.Equal((2, 250m), (member.Points, member.EligibleSpend));
    }

    [Fact]
    public async Task Shift_counts_cash_and_freezes_on_close()
    {
        var p = await db.ProductAsync(10m);
        var shift = await db.OpenShiftAsync(PosDatabase.Cashier);
        await db.Service().RecordSaleAsync(PosDatabase.Cashier, Sale(p, 1, shift.Id));
        var move = new CashMovementRequest { Id = Guid.NewGuid(), Type = CashMovementType.PayOut, Amount = 30m, Reason = "Milk" };
        await db.Service().AddMovementAsync(PosDatabase.Cashier, shift.Id, move);
        await db.Service().AddMovementAsync(PosDatabase.Cashier, shift.Id, move);
        await Fails(409, () => db.Service().AddMovementAsync(PosDatabase.Cashier, shift.Id, new CashMovementRequest { Id = Guid.NewGuid(), Type = CashMovementType.PayOut, Amount = 500m, Reason = "Too much" }));
        await Fails(403, () => db.Service().CloseShiftAsync(PosDatabase.OtherCashier, shift.Id, new CloseShiftRequest { CountedCash = 81m }));
        var z = await db.Service().CloseShiftAsync(PosDatabase.Cashier, shift.Id, new CloseShiftRequest { CountedCash = 80m });
        Assert.Equal((81m, 80m, -1m), (z.ExpectedCash, z.CountedCash, z.Variance));
        await Fails(409, () => db.Service().CloseShiftAsync(PosDatabase.Cashier, shift.Id, new CloseShiftRequest { CountedCash = 81m }));
        var late = await db.Service().RecordSaleAsync(PosDatabase.Cashier, Sale(p, 1, shift.Id));
        Assert.Contains("after its shift was closed", late.ReviewNote);
        Assert.Equal(81m, (await db.Service().GetShiftReportAsync(PosDatabase.Cashier, shift.Id)).ExpectedCash);
    }

    [Fact]
    public async Task A_register_has_one_open_shift()
    {
        var name = "Front " + Guid.NewGuid().ToString("N")[..6];
        var tries = await Task.WhenAll(Enumerable.Range(0, 4).Select(async _ =>
        {
            try { await db.Service().OpenShiftAsync(PosDatabase.Cashier, new OpenShiftRequest { Id = Guid.NewGuid(), RegisterName = name }); return 200; } catch (PosException e) { return e.StatusCode; }
        }));
        Assert.Single(tries, 200);
        Assert.Equal(3, tries.Count(s => s == 409));
    }

    [Fact]
    public async Task Sales_can_be_searched_and_reviewed()
    {
        var p = await db.ProductAsync(10m, 0);
        var r = await db.Service().RecordSaleAsync(PosDatabase.Cashier, Sale(p));
        var found = await db.Service().GetSalesAsync(r.OrderNumber.ToLowerInvariant(), null, true, 1, 20);
        Assert.True(Assert.Single(found.Items).NeedsReview);
        await db.Service().ClearReviewAsync(r.Id);
        Assert.Empty((await db.Service().GetSalesAsync(r.OrderNumber, null, true, 1, 20)).Items);
    }
}
