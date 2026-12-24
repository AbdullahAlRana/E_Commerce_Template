using System.Net;
using System.Web;
using ECommerce.Application.DTOs.Addresses;
using ECommerce.Application.DTOs.Orders;
using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Repositories;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

namespace ECommerce.Tests;

public sealed class PaymentTests(PosDatabase data) : IClassFixture<PosDatabase>
{
    private sealed class Settings : IStoreSettingsService
    {
        public Task<StoreSettingsDto> GetAsync(CancellationToken ct = default) => Task.FromResult(new StoreSettingsDto { StoreName = "Test", Currency = "BDT", ShippingFlatRate = 10 });
        public Task<StoreSettingsDto> UpdateAsync(UpdateStoreSettingsRequest request, CancellationToken ct = default) => throw new NotSupportedException();
    }
    private sealed class Mailbox : IEmailSender
    {
        public List<string> Subjects { get; } = [];
        public Task SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct = default) { lock (Subjects) Subjects.Add(subject); return Task.CompletedTask; }
    }
    private sealed class Gateway : IPaymentGateway
    {
        public Func<string, GatewayCheck> Answer = _ => new(GatewayState.NotPaid);
        public GatewayRefund RefundAnswer = new(OnlineRefundStatus.Done, "R1");
        public List<GatewayCharge> Started { get; } = [];
        public int RefundCalls;
        public bool Down;
        public string Name => "Fake"; public bool Enabled => true; public bool Test => true;
        public Task<string> StartAsync(GatewayCharge c, CancellationToken ct = default) { if (Down) throw new InvalidOperationException("down"); Started.Add(c); return Task.FromResult("https://pay.test/" + c.TransactionId); }
        public Task<GatewayCheck> CheckAsync(string id, string? validationId, CancellationToken ct = default) => Task.FromResult(Answer(id));
        public Task<GatewayRefund> RefundAsync(string bank, decimal amount, string reason, string id, CancellationToken ct = default) { Interlocked.Increment(ref RefundCalls); return Task.FromResult(RefundAnswer); }
        public Task<GatewayRefund> CheckRefundAsync(string reference, CancellationToken ct = default) => Task.FromResult(RefundAnswer);
        public void Pays(decimal? amount = null, bool risky = false) => Answer = id => new(GatewayState.Paid, id, amount ?? Started.First(s => s.TransactionId == id).Amount, "BDT", "BANK1", "BKASH-BKash", risky);
    }

    private readonly Gateway _gateway = new();
    private readonly Mailbox _mail = new();
    private static readonly IConfiguration Config = new ConfigurationBuilder().Build();
    private OrderService Orders(IPaymentGateway? gateway = null)
    {
        var db = data.NewContext();
        return new(new OrderRepository(db), new CartRepository(db), new AddressRepository(db), new CouponRepository(db), new UnitOfWork(db), db, _mail, NullLogger<OrderService>.Instance, new Settings(), gateway ?? _gateway);
    }
    private PaymentService Payments() => new(data.NewContext(), _gateway, Orders(), new NotificationService(data.NewContext(), _mail, new Settings(), Config, NullLogger<NotificationService>.Instance), new Settings(), NullLogger<PaymentService>.Instance);

    private async Task<(string User, Product Product)> BagAsync()
    {
        var id = "p-" + Guid.NewGuid().ToString("N")[..10]; var p = await data.ProductAsync(price: 50, stock: 5);
        await using var db = data.NewContext();
        db.Users.Add(new ApplicationUser { Id = id, UserName = id, NormalizedUserName = id.ToUpperInvariant(), Email = id + "@mail.test", FirstName = "Ana", LastName = "Test", IsActive = true });
        db.Carts.Add(new Cart { UserId = id, Items = { new CartItem { ProductId = p.Id, Quantity = 2, UnitPrice = 50 } } });
        await db.SaveChangesAsync();
        return (id, p);
    }
    private static CreateOrderRequest Checkout(PaymentMethod method = PaymentMethod.Online) => new() { PaymentMethod = method, ShippingAddress = new AddressDto { FullName = "Ana", Phone = "1", Street = "S", City = "Dhaka", State = "D", ZipCode = "1000", Country = "Bangladesh" } };
    private async Task<(string User, Product Product, OrderDto Order)> OrderAsync() { var (u, p) = await BagAsync(); return (u, p, await Orders().CreateOrderAsync(u, Checkout())); }
    private async Task<string> StartAsync(OrderDto o, string user) { Assert.StartsWith("https://pay.test/", (await Payments().StartAsync(o.Id, user))!.Url); return _gateway.Started[^1].TransactionId; }
    private async Task<Order> StateAsync(Guid id) { await using var db = data.NewContext(); return await db.Orders.AsNoTracking().Include(o => o.OnlinePayments).ThenInclude(p => p.Refunds).FirstAsync(o => o.Id == id); }
    private async Task AgeAsync(Guid id, int minutes)
    {
        await using var db = data.NewContext(); var at = DateTime.UtcNow.AddMinutes(-minutes);
        await db.Orders.Where(o => o.Id == id).ExecuteUpdateAsync(s => s.SetProperty(o => o.CreatedAt, at));
        await db.OnlinePayments.Where(p => p.OrderId == id).ExecuteUpdateAsync(s => s.SetProperty(p => p.CreatedAt, at));
    }

    [Fact]
    public async Task Paid_once_however_often_the_gateway_reports_it()
    {
        var (user, product, order) = await OrderAsync();
        Assert.Empty(_mail.Subjects); // confirmed only when paid
        Assert.NotNull(order.PayBy);
        var id = await StartAsync(order, user);
        Assert.Equal(order.Total, _gateway.Started[^1].Amount);
        _gateway.Pays();
        await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => Payments().SettleAsync(id, "v")));
        var o = await StateAsync(order.Id);
        Assert.Equal((PaymentStatus.Paid, OrderStatus.Pending), (o.PaymentStatus, o.Status));
        Assert.Equal((OnlinePaymentStatus.Paid, "BANK1", null), (o.OnlinePayments.Single().Status, o.OnlinePayments.Single().BankTransactionId, o.OnlinePayments.Single().Attention));
        Assert.Single(_mail.Subjects);
        Assert.Equal(3, await data.StockAsync(product.Id));
        Assert.True((await Payments().StartAsync(order.Id, user))!.Paid); // no second charge
        Assert.Null((await Orders().GetByIdAsync(order.Id, user, false))!.PayBy);
    }

    [Fact]
    public async Task Only_the_gateway_can_say_an_order_is_paid()
    {
        var (user, _, order) = await OrderAsync(); var id = await StartAsync(order, user);
        Assert.Null(await Payments().SettleAsync("unknown", "v"));
        Assert.Null(await Payments().StartAsync(order.Id, "someone-else"));
        Assert.Equal(GatewayState.NotPaid, (await Payments().SettleAsync(id, "forged"))!.Value.State);
        // Another order's genuine payment, presented for this one.
        _gateway.Answer = _ => new(GatewayState.Paid, "other", order.Total, "BDT", "B", "x");
        await Payments().SettleAsync(id, "reused");
        Assert.Equal(PaymentStatus.Pending, (await StateAsync(order.Id)).PaymentStatus);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Orders().UpdateStatusAsync(order.Id, new UpdateOrderStatusRequest { Status = OrderStatus.Pending, PaymentStatus = PaymentStatus.Paid }));
        await Assert.ThrowsAsync<InvalidOperationException>(() => Orders().UpdateStatusAsync(order.Id, new UpdateOrderStatusRequest { Status = OrderStatus.Shipped }));
    }

    [Theory, InlineData(1.0, false), InlineData(null, true)]
    public async Task Wrong_amount_or_risk_waits_for_staff(double? amount, bool risky)
    {
        var (user, _, order) = await OrderAsync(); var id = await StartAsync(order, user);
        _gateway.Pays((decimal?)amount, risky);
        await Payments().SettleAsync(id, null);
        var p = (await StateAsync(order.Id)).OnlinePayments.Single();
        Assert.Equal(OnlinePaymentStatus.Review, p.Status); Assert.NotNull(p.Attention);
        Assert.Equal(PaymentStatus.Pending, (await StateAsync(order.Id)).PaymentStatus);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Payments().StartAsync(order.Id, user));
        await AgeAsync(order.Id, 60); await Payments().SweepAsync();
        Assert.Equal(OrderStatus.Pending, (await StateAsync(order.Id)).Status); // money is here, so never expires by itself
        await Payments().AcceptAsync(p.Id);
        Assert.Equal(PaymentStatus.Paid, (await StateAsync(order.Id)).PaymentStatus);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Payments().AcceptAsync(p.Id));
    }

    [Fact]
    public async Task Declined_payment_can_be_tried_again_and_a_double_payment_is_flagged()
    {
        var (user, _, order) = await OrderAsync();
        var first = await StartAsync(order, user); await Payments().SettleAsync(first, null);
        var second = await StartAsync(order, user);
        Assert.NotEqual(first, second);
        _gateway.Pays();
        await Payments().SettleAsync(second, null); await Payments().SettleAsync(first, null);
        var o = await StateAsync(order.Id);
        Assert.All(o.OnlinePayments, p => Assert.Equal(OnlinePaymentStatus.Paid, p.Status));
        var extra = o.OnlinePayments.Single(p => p.TransactionId == first);
        Assert.Contains("twice", extra.Attention);
        await Payments().RefundAsync(extra.Id, new RefundPaymentRequest { Amount = extra.Amount, Reason = "Paid twice" }, "a");
        o = await StateAsync(order.Id);
        Assert.Equal(PaymentStatus.Paid, o.PaymentStatus); // the other payment stands
        Assert.All(o.OnlinePayments, p => Assert.Null(p.Attention));
    }

    [Fact]
    public async Task Unpaid_order_expires_and_late_money_is_flagged()
    {
        var (user, product, order) = await OrderAsync(); var id = await StartAsync(order, user);
        await AgeAsync(order.Id, 35); await Payments().SweepAsync();
        Assert.Equal(OrderStatus.Pending, (await StateAsync(order.Id)).Status); // grace for someone on the payment page
        await Assert.ThrowsAsync<InvalidOperationException>(() => Payments().StartAsync(order.Id, user));
        await AgeAsync(order.Id, 50);
        _gateway.Answer = _ => new(GatewayState.Unknown);
        await using (var db = data.NewContext()) await db.OnlinePayments.Where(p => p.TransactionId == id).ExecuteUpdateAsync(s => s.SetProperty(p => p.Status, OnlinePaymentStatus.Started));
        await Payments().SweepAsync();
        Assert.Equal(OrderStatus.Pending, (await StateAsync(order.Id)).Status); // no conclusions while the gateway is silent
        _gateway.Answer = _ => new(GatewayState.NotPaid);
        await Task.WhenAll(Payments().SweepAsync(), Payments().SweepAsync());
        Assert.Equal(OrderStatus.Cancelled, (await StateAsync(order.Id)).Status);
        Assert.Equal(5, await data.StockAsync(product.Id));
        _gateway.Pays(); await Payments().SettleAsync(id, null);
        var o = await StateAsync(order.Id);
        Assert.Equal((OrderStatus.Cancelled, PaymentStatus.Paid), (o.Status, o.PaymentStatus));
        Assert.Contains("cancelled", o.OnlinePayments.Single().Attention);
    }

    [Fact]
    public async Task Lost_notice_is_picked_up_before_the_order_expires()
    {
        var (user, _, order) = await OrderAsync(); await StartAsync(order, user);
        _gateway.Pays(); await AgeAsync(order.Id, 50); await Payments().SweepAsync();
        var o = await StateAsync(order.Id);
        Assert.Equal((OrderStatus.Pending, PaymentStatus.Paid), (o.Status, o.PaymentStatus));
    }

    [Fact]
    public async Task Refunds_never_exceed_what_was_paid()
    {
        var (user, _, order) = await OrderAsync(); var id = await StartAsync(order, user); _gateway.Pays(); await Payments().SettleAsync(id, null);
        var pay = (await StateAsync(order.Id)).OnlinePayments.Single();
        var tries = await Task.WhenAll(Enumerable.Range(0, 5).Select(async _ => { try { await Payments().RefundAsync(pay.Id, new RefundPaymentRequest { Amount = pay.Amount - 10, Reason = "Return" }, "a"); return true; } catch (InvalidOperationException) { return false; } }));
        Assert.Single(tries, t => t); Assert.Equal(1, _gateway.RefundCalls);
        Assert.Equal(PaymentStatus.Paid, (await StateAsync(order.Id)).PaymentStatus);
        // No answer: counts as returned until staff have looked it up.
        _gateway.RefundAnswer = new(OnlineRefundStatus.Requested, null, "no answer");
        var refund = (await Payments().RefundAsync(pay.Id, new RefundPaymentRequest { Amount = 10, Reason = "Rest" }, "a")).Single();
        Assert.Equal(0, refund.Refundable);
        var after = await Payments().ResolveRefundAsync(refund.Refunds.Single(r => r.Status == OnlineRefundStatus.Requested).Id, returned: false);
        Assert.Equal(10, after.Single().Refundable);
        await Payments().RefundAsync(pay.Id, new RefundPaymentRequest { Amount = 10, Reason = "In panel", AlreadyReturned = true }, "a");
        Assert.Equal(2, _gateway.RefundCalls);
        Assert.Equal(PaymentStatus.Refunded, (await StateAsync(order.Id)).PaymentStatus);
        await Orders().UpdateStatusAsync(order.Id, new UpdateOrderStatusRequest { Status = OrderStatus.Refunded });
    }

    [Fact]
    public async Task Checkout_offers_only_what_is_set_up()
    {
        var (user, _) = await BagAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => Orders(new NoPaymentGateway()).CreateOrderAsync(user, Checkout()));
        await Assert.ThrowsAsync<InvalidOperationException>(() => Orders().CreateOrderAsync(user, Checkout(PaymentMethod.CreditCard)));
        var cod = await Orders(new NoPaymentGateway()).CreateOrderAsync(user, Checkout(PaymentMethod.CashOnDelivery));
        Assert.Null(cod.PayBy); Assert.Single(_mail.Subjects);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Payments().StartAsync(cod.Id, user));
    }
}

/// <summary>The SSLCommerz client against canned answers in the format its own libraries read.</summary>
public sealed class SslCommerzTests
{
    private sealed class Server(Func<HttpRequestMessage, string, string?> answer) : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage r, CancellationToken ct)
        {
            var body = r.Content == null ? r.RequestUri!.Query : await r.Content.ReadAsStringAsync(ct);
            return answer(r, body) is { } json ? new(HttpStatusCode.OK) { Content = new StringContent(json) } : new(HttpStatusCode.BadGateway);
        }
    }
    private static SslCommerzGateway Make(Func<HttpRequestMessage, string, string?> answer) => new(new HttpClient(new Server(answer)), new SslCommerzOptions("shop", "p&w", false, "https://api.shop.test"), NullLogger<SslCommerzGateway>.Instance);
    private static GatewayCharge Charge() => new("P1", 1250.5m, "BDT", "ORD-1", 2, new string('n', 80), "a@b.test", "017", "Road 1", "Dhaka", "", "1205", "Bangladesh");

    [Fact]
    public async Task Start_sends_the_order_and_returns_the_page()
    {
        System.Collections.Specialized.NameValueCollection? sent = null;
        var url = await Make((r, body) => { Assert.Equal("https://sandbox.sslcommerz.com/gwprocess/v4/api.php", r.RequestUri!.ToString()); sent = HttpUtility.ParseQueryString(body); return """{"status":"SUCCESS","GatewayPageURL":"https://sandbox.sslcommerz.com/pay/1"}"""; }).StartAsync(Charge());
        Assert.Equal("https://sandbox.sslcommerz.com/pay/1", url);
        Assert.Equal(("1250.50", "p&w", "https://api.shop.test/api/payments/ipn", "N/A", 50), (sent!["total_amount"], sent["store_passwd"], sent["ipn_url"], sent["cus_state"], sent["cus_name"]!.Length));
    }

    [Theory, InlineData("""{"status":"FAILED","failedreason":"Store Credential Error"}"""), InlineData("""{"status":"SUCCESS","GatewayPageURL":"javascript:alert(1)"}"""), InlineData("<html>"), InlineData(null)]
    public async Task Start_that_fails_is_a_clear_message(string? answer) => Assert.Contains("couldn’t be opened", (await Assert.ThrowsAsync<InvalidOperationException>(() => Make((_, _) => answer).StartAsync(Charge()))).Message);

    [Fact]
    public async Task Check_reads_amounts_in_the_currency_that_was_asked()
    {
        var bdt = await Make((_, q) => { Assert.Contains("store_passwd=p%26w", q); return """{"APIConnect":"DONE","status":"VALIDATED","tran_id":"P1","amount":"1250.50","currency_type":"BDT","currency_amount":"1250.50","bank_tran_id":"B9","card_type":"BKASH-BKash","risk_level":"0"}"""; }).CheckAsync("P1", "v1");
        Assert.Equal(new GatewayCheck(GatewayState.Paid, "P1", 1250.5m, "BDT", "B9", "BKASH-BKash", false), bdt);
        var usd = await Make((_, _) => """{"APIConnect":"DONE","status":"VALID","tran_id":"P1","amount":2400.00,"currency_type":"USD","currency_amount":20,"bank_tran_id":"B9","card_type":"VISA","risk_level":1}""").CheckAsync("P1", "v1");
        Assert.Equal((20m, "USD", true), (usd.Amount, usd.Currency, usd.Risky));
    }

    [Fact]
    public async Task Check_without_a_validation_number_finds_the_paid_attempt()
    {
        var g = Make((r, q) => q.Contains("val_id=v2") ? """{"APIConnect":"DONE","status":"VALID","tran_id":"P1","amount":"5.00","currency_type":"BDT"}"""
            : """{"APIConnect":"DONE","no_of_trans_found":2,"element":[{"status":"FAILED","val_id":""},{"status":"VALID","val_id":"v2"}]}""");
        Assert.Equal((GatewayState.Paid, 5m), ((await g.CheckAsync("P1", null)).State, (await g.CheckAsync("P1", null)).Amount));
    }

    [Theory, InlineData(null, GatewayState.Unknown), InlineData("<html>", GatewayState.Unknown), InlineData("""{"APIConnect":"FAILED"}""", GatewayState.Unknown),
        InlineData("""{"APIConnect":"DONE","status":"INVALID_TRANSACTION"}""", GatewayState.NotPaid), InlineData("""{"APIConnect":"DONE","status":"PENDING"}""", GatewayState.NotPaid)]
    public async Task Outage_is_never_read_as_an_answer(string? json, GatewayState expected) => Assert.Equal(expected, (await Make((_, _) => json).CheckAsync("P1", "v")).State);

    [Theory, InlineData("""{"APIConnect":"DONE","status":"success","refund_ref_id":"R7"}""", OnlineRefundStatus.Processing), InlineData("""{"APIConnect":"DONE","status":"failed","errorReason":"Low balance"}""", OnlineRefundStatus.Failed),
        InlineData("""{"APIConnect":"INVALID_REQUEST"}""", OnlineRefundStatus.Failed), InlineData(null, OnlineRefundStatus.Requested)]
    public async Task Refund_answers(string? json, OnlineRefundStatus expected) => Assert.Equal(expected, (await Make((_, _) => json).RefundAsync("B9", 10, "Return", "r1")).Status);
}
