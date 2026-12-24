using System.Text;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Orders;
using ECommerce.Application.DTOs.Questions;
using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Persistence;
using ECommerce.Infrastructure.Repositories;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

namespace ECommerce.Tests;

public sealed class ShopperRequestTests(PosDatabase data) : IClassFixture<PosDatabase>
{
    private sealed class Settings : IStoreSettingsService
    {
        public Task<StoreSettingsDto> GetAsync(CancellationToken ct = default) => Task.FromResult(new StoreSettingsDto { StoreName = "Test", Currency = "EUR" });
        public Task<StoreSettingsDto> UpdateAsync(UpdateStoreSettingsRequest request, CancellationToken ct = default) => throw new NotSupportedException();
    }
    private sealed class Mailbox : IEmailSender
    {
        public List<(string To, string Subject, string Body)> Sent { get; } = [];
        public bool Broken { get; set; }
        public Task SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct = default)
        {
            if (Broken) throw new InvalidOperationException("mail server down");
            lock (Sent) Sent.Add((recipient, subject, htmlBody));
            return Task.CompletedTask;
        }
    }
    private readonly Mailbox _mail = new();
    private static readonly IConfiguration Config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Authentication:FrontendOrigin"] = "https://shop.test" }).Build();

    private StockAlertService Alerts() => new(data.NewContext(), _mail, new Settings(), Config, Notifications(), NullLogger<StockAlertService>.Instance);
    private NotificationService Notifications() => new(data.NewContext(), _mail, new Settings(), Config, NullLogger<NotificationService>.Instance);
    private ProductQuestionService Questions() => new(data.NewContext(), _mail, new Settings(), Config, Notifications(), NullLogger<ProductQuestionService>.Instance);
    private OrderService Orders()
    {
        var db = data.NewContext();
        return new(new OrderRepository(db), new CartRepository(db), new AddressRepository(db), new CouponRepository(db), new UnitOfWork(db), db, _mail, NullLogger<OrderService>.Instance, new Settings(), new NoPaymentGateway());
    }
    private ReviewService Reviews() { var db = data.NewContext(); return new(new ReviewRepository(db), new ProductRepository(db), new UnitOfWork(db), db); }

    private async Task<string> CustomerAsync()
    {
        var id = "c-" + Guid.NewGuid().ToString("N")[..10];
        await using var db = data.NewContext();
        db.Users.Add(new ApplicationUser { Id = id, UserName = id, NormalizedUserName = id.ToUpperInvariant(), Email = id + "@mail.test", NormalizedEmail = (id + "@mail.test").ToUpperInvariant(), FirstName = "Ana", LastName = "Test", IsActive = true });
        await db.SaveChangesAsync();
        return id;
    }
    private async Task<Order> OrderAsync(string user, Product p, OrderStatus status = OrderStatus.Pending, int quantity = 2, string? coupon = null, PaymentStatus paid = PaymentStatus.Pending)
    {
        await using var db = data.NewContext();
        var o = new Order { UserId = user, OrderNumber = "ORD-" + Guid.NewGuid().ToString("N")[..12].ToUpperInvariant(), Status = status, PaymentStatus = paid, Total = 20, CouponCode = coupon };
        o.Items.Add(new OrderItem { ProductId = p.Id, ProductName = p.Name, Quantity = quantity, UnitPrice = 10, Total = 20 });
        db.Orders.Add(o);
        await db.SaveChangesAsync();
        return o;
    }
    private async Task StockAsync(Guid id, int stock) { await using var db = data.NewContext(); await db.Products.Where(p => p.Id == id).ExecuteUpdateAsync(s => s.SetProperty(p => p.StockQuantity, stock)); }

    [Fact]
    public async Task Customer_cancels_once_and_stock_and_coupon_come_back()
    {
        var user = await CustomerAsync(); var p = await data.ProductAsync(stock: 5);
        var code = "C" + Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
        await using (var db = data.NewContext()) { db.Coupons.Add(new Coupon { Code = code, Value = 5, UsedCount = 1, IsActive = true }); await db.SaveChangesAsync(); }
        var o = await OrderAsync(user, p, coupon: code);

        // Six clicks at once: one wins, the others are told it is too late.
        var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(async _ =>
        {
            try { return (await Orders().CancelOwnAsync(o.Id, user))!.Status == OrderStatus.Cancelled; } catch (InvalidOperationException) { return false; }
        }));
        Assert.Single(results, r => r);
        Assert.Equal(7, await data.StockAsync(p.Id));
        await using var check = data.NewContext();
        Assert.Equal(0, (await check.Coupons.SingleAsync(c => c.Code == code)).UsedCount);
        Assert.Single(_mail.Sent, m => m.Subject.Contains("cancelled"));
    }

    [Fact]
    public async Task Staff_and_customer_cancelling_together_return_the_stock_once()
    {
        var user = await CustomerAsync(); var p = await data.ProductAsync(stock: 5); var o = await OrderAsync(user, p);
        await Task.WhenAll(Enumerable.Range(0, 6).Select(async i =>
        {
            try { if (i % 2 == 0) await Orders().UpdateStatusAsync(o.Id, new UpdateOrderStatusRequest { Status = OrderStatus.Cancelled }); else await Orders().CancelOwnAsync(o.Id, user); } catch (InvalidOperationException) { }
        }));
        Assert.Equal(7, await data.StockAsync(p.Id));
    }

    [Fact]
    public async Task Customer_cannot_cancel_shipped_paid_or_someone_elses_order()
    {
        var user = await CustomerAsync(); var p = await data.ProductAsync(stock: 5);
        var shipped = await OrderAsync(user, p, OrderStatus.Shipped); var paid = await OrderAsync(user, p, paid: PaymentStatus.Paid); var mine = await OrderAsync(user, p);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Orders().CancelOwnAsync(shipped.Id, user));
        await Assert.ThrowsAsync<InvalidOperationException>(() => Orders().CancelOwnAsync(paid.Id, user));
        Assert.Null(await Orders().CancelOwnAsync(mine.Id, await CustomerAsync()));
        Assert.Equal(5, await data.StockAsync(p.Id));
    }

    [Fact]
    public async Task Tracking_needs_the_matching_email()
    {
        var user = await CustomerAsync(); var o = await OrderAsync(user, await data.ProductAsync(), OrderStatus.Shipped);
        var found = await Orders().TrackAsync($" #{o.OrderNumber.ToLowerInvariant()} ", $"{user.ToUpperInvariant()}@mail.test");
        Assert.Equal((OrderStatus.Shipped, 2), (found!.Status, found.Items.Single().Quantity));
        Assert.Null(await Orders().TrackAsync(o.OrderNumber, "someone@else.test"));
    }

    [Fact]
    public async Task Stock_alert_is_sent_once_when_the_product_is_back()
    {
        var p = await data.ProductAsync(stock: 0);
        await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => Alerts().SubscribeAsync(p.Id, null, "Ana@Mail.test ", null)));
        Assert.Equal(1, (await Alerts().GetDemandAsync()).Single(d => d.ProductId == p.Id).Waiting);
        await Alerts().SendDueAsync();
        Assert.DoesNotContain(_mail.Sent, m => m.Subject.StartsWith(p.Name));

        await StockAsync(p.Id, 3);
        await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => Alerts().SendDueAsync()));
        await Alerts().SendDueAsync();
        var mail = Assert.Single(_mail.Sent, m => m.Subject.StartsWith(p.Name));
        Assert.Contains($"https://shop.test/products/{p.Slug}", mail.Body);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Alerts().SubscribeAsync(p.Id, null, "b@mail.test", null));
        // Sold out again: the same person may ask again.
        await StockAsync(p.Id, 0);
        await Alerts().SubscribeAsync(p.Id, null, "ana@mail.test", null);
        Assert.Equal(1, (await Alerts().GetDemandAsync()).Single(d => d.ProductId == p.Id).Waiting);
    }

    [Fact]
    public async Task Stock_alert_is_retried_but_not_for_ever()
    {
        var p = await data.ProductAsync(stock: 0);
        await Alerts().SubscribeAsync(p.Id, null, "retry@mail.test", null);
        await StockAsync(p.Id, 1);
        _mail.Broken = true;
        for (var i = 0; i < StockAlertService.MaxAttempts + 2; i++) await Alerts().SendDueAsync();
        await using var db = data.NewContext();
        var alert = await db.StockAlerts.SingleAsync(a => a.ProductId == p.Id);
        Assert.Equal(StockAlertService.MaxAttempts, alert.Attempts);
        Assert.NotNull(alert.NotifiedAt);
    }

    [Fact]
    public async Task Question_is_public_only_after_an_answer_and_emails_once()
    {
        var user = await CustomerAsync(); var p = await data.ProductAsync();
        var q = await Questions().AskAsync(p.Id, user, "Ana T.", new AskQuestionRequest { Text = "Is it <b>washable</b>?" });
        Assert.Empty(await Questions().GetAnsweredAsync(p.Id));
        Assert.Single(await Questions().GetMineWaitingAsync(p.Id, user));
        await Questions().AnswerAsync(q.Id, PosDatabase.AdminId, new AnswerQuestionRequest { Answer = "Yes, at 30°." });
        await Questions().AnswerAsync(q.Id, PosDatabase.AdminId, new AnswerQuestionRequest { Answer = "Yes, at 40°." });
        Assert.Equal("Yes, at 40°.", (await Questions().GetAnsweredAsync(p.Id)).Single().Answer);
        Assert.DoesNotContain("<b>", Assert.Single(_mail.Sent, m => m.To == user + "@mail.test").Body);
        Assert.True(await Questions().DeleteAsync(q.Id));
        Assert.Empty(await Questions().GetAnsweredAsync(p.Id));
    }

    [Fact]
    public async Task Only_delivered_buyers_are_verified()
    {
        var buyer = await CustomerAsync(); var other = await CustomerAsync(); var p = await data.ProductAsync();
        await OrderAsync(buyer, p, OrderStatus.Delivered); await OrderAsync(other, p, OrderStatus.Pending);
        Assert.True((await Reviews().CreateAsync(buyer, "B", new() { ProductId = p.Id, Rating = 5 })).VerifiedPurchase);
        Assert.False((await Reviews().CreateAsync(other, "O", new() { ProductId = p.Id, Rating = 2 })).VerifiedPurchase);
        Assert.Equal([buyer], (await Reviews().GetByProductAsync(p.Id)).Where(r => r.VerifiedPurchase).Select(r => r.UserId));
        var staff = await Reviews().GetAllAsync(1, 20, null, p.Name);
        Assert.Equal((2, 1), (staff.TotalCount, staff.Items.Count(r => r.VerifiedPurchase)));
    }

    [Fact]
    public async Task Orders_export_and_csv_is_safe_for_spreadsheets()
    {
        var user = await CustomerAsync(); var o = await OrderAsync(user, await data.ProductAsync());
        var text = Encoding.UTF8.GetString(await Orders().ExportCsvAsync(null, o.OrderNumber));
        Assert.Equal(3, text.Split("\r\n").Length);
        Assert.Contains($"Online,Ana Test,{user}@mail.test,Pending", text);
        Assert.Equal("\uFEFFa,b,c\r\n\"'=1+1,\"\"x\"\"\",-2.5,\r\n", Encoding.UTF8.GetString(Csv.Write(["a", "b", "c"], [["=1+1,\"x\"", -2.5m, null]])));
    }
}
