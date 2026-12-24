using System.Collections.Concurrent;
using ECommerce.Application.DTOs.Chat;
using ECommerce.Application.DTOs.Settings;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Identity;
using ECommerce.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;

namespace ECommerce.Tests;

public sealed class LiveTests(PosDatabase data) : IClassFixture<PosDatabase>
{
    private sealed class Settings : IStoreSettingsService
    {
        public Task<StoreSettingsDto> GetAsync(CancellationToken ct = default) => Task.FromResult(new StoreSettingsDto { StoreName = "Test" });
        public Task<StoreSettingsDto> UpdateAsync(UpdateStoreSettingsRequest request, CancellationToken ct = default) => throw new NotSupportedException();
    }
    private sealed class Mailbox : IEmailSender
    {
        public ConcurrentBag<(string To, string Body)> Sent { get; } = [];
        public Task SendAsync(string recipient, string subject, string htmlBody, CancellationToken ct = default) { Sent.Add((recipient, htmlBody)); return Task.CompletedTask; }
    }
    private sealed class Presence : ILivePresence { public bool Online; public bool IsOnline(string group) => Online; public bool StaffAvailable => false; }

    private readonly Mailbox _mail = new();
    private readonly Presence _presence = new();
    private static readonly IConfiguration Config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Authentication:FrontendOrigin"] = "https://shop.test" }).Build();
    private ChatService Chat() => new(data.NewContext(), _presence, _mail, new Settings(), Config, NullLogger<ChatService>.Instance);
    private NotificationService Notifications() => new(data.NewContext(), _mail, new Settings(), Config, NullLogger<NotificationService>.Instance);

    private static ChatCustomer Guest() => new(null, Guid.NewGuid().ToString("N") + Guid.NewGuid().ToString("N"));
    private static SendChatRequest Say(string text, Guid? id = null) => new() { Text = text, ClientId = id ?? Guid.NewGuid(), Name = "Gus", Email = "gus@mail.test" };

    private async Task<string> CustomerAsync()
    {
        var id = "l-" + Guid.NewGuid().ToString("N")[..10];
        await using var db = data.NewContext();
        db.Users.Add(new ApplicationUser { Id = id, UserName = id, NormalizedUserName = id.ToUpperInvariant(), Email = id + "@mail.test", FirstName = "Lea", LastName = "Test", IsActive = true });
        await db.SaveChangesAsync();
        return id;
    }
    private async Task<Order> OrderAsync(string user, DateTime? delivered, params Product[] products)
    {
        await using var db = data.NewContext();
        var o = new Order { UserId = user, OrderNumber = "ORD-" + Guid.NewGuid().ToString("N")[..12], Status = delivered == null ? OrderStatus.Pending : OrderStatus.Delivered, DeliveredAt = delivered, Total = 1 };
        foreach (var p in products) o.Items.Add(new OrderItem { ProductId = p.Id, ProductName = p.Name, Quantity = 1, UnitPrice = 1, Total = 1 });
        db.Orders.Add(o);
        await db.SaveChangesAsync();
        return o;
    }

    [Fact]
    public async Task Guest_chat_is_private_and_a_retry_is_sent_once()
    {
        var guest = Guest(); var id = Guid.NewGuid();
        await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => Chat().SendAsync(guest, Say("Hello?", id))));
        var mine = await Chat().GetMineAsync(guest);
        Assert.Equal("Hello?", Assert.Single(mine!.Messages).Text);
        Assert.Null(await Chat().GetMineAsync(Guest()));
        Assert.Null(await Chat().GetMineAsync(new ChatCustomer(null, "short")));
        Assert.Equal(1, (await Chat().GetConversationAsync(mine.Id))!.UnreadByStaff);
    }

    [Fact]
    public async Task Reply_counts_as_unread_assigns_and_emails_only_when_away()
    {
        var guest = Guest();
        var c = (await Chat().SendAsync(guest, Say("Hi"))).ConversationId;
        await Chat().ReplyAsync(c, PosDatabase.AdminId, "Mo", new StaffChatRequest { ClientId = Guid.NewGuid(), Text = "secret answer" });
        await Chat().ReplyAsync(c, PosDatabase.CashierId, "Jo", new StaffChatRequest { ClientId = Guid.NewGuid(), Text = "and more" });
        var staff = await Chat().GetConversationAsync(c);
        Assert.Equal((2, 0, "Mo"), (staff!.UnreadByCustomer, staff.UnreadByStaff, staff.AssignedToName));
        // One email for the whole unread stretch, and an unconfirmed address never gets the text.
        Assert.DoesNotContain("secret answer", Assert.Single(_mail.Sent, m => m.To == "gus@mail.test").Body);
        await Chat().ReadAsync(guest);
        _presence.Online = true;
        await Chat().ReplyAsync(c, PosDatabase.AdminId, "Mo", new StaffChatRequest { ClientId = Guid.NewGuid(), Text = "x" });
        Assert.Single(_mail.Sent, m => m.To == "gus@mail.test");
    }

    [Fact]
    public async Task Closed_chat_reopens_and_waiting_follows_who_wrote_last()
    {
        var guest = Guest();
        var c = (await Chat().SendAsync(guest, Say("One"))).ConversationId;
        async Task<bool> Waiting() => (await Chat().GetConversationsAsync("waiting", null, 1, 100)).Items.Any(x => x.Id == c);
        Assert.True(await Waiting());
        await Chat().SetClosedAsync(c, true);
        Assert.False(await Waiting());
        await Chat().SendAsync(guest, Say("Two"));
        Assert.True(await Waiting());
        await Chat().ReplyAsync(c, PosDatabase.AdminId, "Mo", new StaffChatRequest { Text = "Done" });
        Assert.False(await Waiting());
    }

    [Fact]
    public async Task Guest_chat_moves_to_the_account_after_signing_in()
    {
        var guest = Guest(); var user = await CustomerAsync();
        await Chat().SendAsync(new ChatCustomer(user, null), Say("From my account"));
        await Chat().SendAsync(guest, Say("As a guest"));
        var both = await Chat().GetMineAsync(new ChatCustomer(user, guest.GuestKey));
        Assert.Equal(["From my account", "As a guest"], both!.Messages.Select(m => m.Text));
        Assert.Null(await Chat().GetMineAsync(guest));
        // Without an earlier conversation the guest's one is taken over whole.
        var second = Guest(); var other = await CustomerAsync();
        await Chat().SendAsync(second, Say("Hello"));
        Assert.Single((await Chat().GetMineAsync(new ChatCustomer(other, second.GuestKey)))!.Messages);
        Assert.Null(await Chat().GetMineAsync(second));
    }

    [Fact]
    public async Task Only_your_own_order_can_be_attached()
    {
        var user = await CustomerAsync(); var order = await OrderAsync(user, null, await data.ProductAsync());
        var mine = Say("Where is it?"); mine.OrderId = order.Id;
        Assert.Equal(order.OrderNumber, (await Chat().SendAsync(new ChatCustomer(user, null), mine)).TopicLabel);
        var theirs = Say("Where is it?"); theirs.OrderId = order.Id;
        Assert.Null((await Chat().SendAsync(new ChatCustomer(await CustomerAsync(), null), theirs)).TopicLabel);
    }

    [Fact]
    public async Task Review_reminder_goes_out_once_and_only_for_unreviewed_items()
    {
        var p = await data.ProductAsync(); var q = await data.ProductAsync();
        string asks = await CustomerAsync(), reviewed = await CustomerAsync(), tooSoon = await CustomerAsync();
        await OrderAsync(asks, DateTime.UtcNow.AddDays(-4), p, q); await OrderAsync(reviewed, DateTime.UtcNow.AddDays(-4), p); await OrderAsync(tooSoon, DateTime.UtcNow.AddDays(-1), p);
        await using (var db = data.NewContext()) { db.Reviews.Add(new Review { ProductId = p.Id, UserId = reviewed, UserName = "R", Rating = 5 }); await db.SaveChangesAsync(); }
        await Task.WhenAll(Enumerable.Range(0, 3).Select(_ => Notifications().SendReviewRemindersAsync()));
        await Notifications().SendReviewRemindersAsync();
        Assert.Single(_mail.Sent, m => m.To == asks + "@mail.test");
        Assert.DoesNotContain(_mail.Sent, m => m.To == reviewed + "@mail.test" || m.To == tooSoon + "@mail.test");
        Assert.Equal(1, (await Notifications().GetAsync(asks)).Unread);
        await Notifications().ReadAsync(asks, null);
        Assert.Equal(0, (await Notifications().GetAsync(asks)).Unread);
    }

    [Fact]
    public async Task Order_status_is_announced_once()
    {
        var user = await CustomerAsync(); var o = await OrderAsync(user, DateTime.UtcNow, await data.ProductAsync());
        await Notifications().AnnounceOrdersAsync([o.Id]); await Notifications().AnnounceOrdersAsync([o.Id]);
        Assert.Equal("Your order has arrived", Assert.Single((await Notifications().GetAsync(user)).Items).Title);
    }

    /// <summary>Plain SQL, as somebody would type it into a database tool.</summary>
    [Fact]
    public async Task Any_database_change_is_announced()
    {
        var p = await data.ProductAsync(stock: 5); var user = await CustomerAsync(); var o = await OrderAsync(user, null, p);
        await using var db = data.NewContext();
        await using var connection = new NpgsqlConnection(db.Database.GetConnectionString());
        await connection.OpenAsync();
        var heard = new List<string>();
        connection.Notification += (_, e) => heard.Add(e.Payload);
        await using (var listen = new NpgsqlCommand("LISTEN store_changes", connection)) await listen.ExecuteNonQueryAsync();
        await db.Database.ExecuteSqlAsync($"""UPDATE "Products" SET "StockQuantity" = 4 WHERE "Id" = {p.Id}""");
        await db.Database.ExecuteSqlAsync($"""UPDATE "Products" SET "StockQuantity" = 4 WHERE "Id" = {p.Id}"""); // no change, no news
        await db.Database.ExecuteSqlAsync($"""UPDATE "Orders" SET "Status" = 3 WHERE "Id" = {o.Id}""");
        while (await connection.WaitAsync(700)) { }
        Assert.Single(heard, h => h.Contains(p.Id.ToString()));
        Assert.Contains(user, Assert.Single(heard, h => h.Contains(o.Id.ToString()) && h.Contains("\"s\": true")));
    }

    [Fact]
    public async Task Bought_together_uses_real_orders_and_leaves_out_sold_out_items()
    {
        Product a = await data.ProductAsync(), often = await data.ProductAsync(), once = await data.ProductAsync(), soldOut = await data.ProductAsync(stock: 0);
        await OrderAsync("x", DateTime.UtcNow, a, often, soldOut); await OrderAsync("y", DateTime.UtcNow, a, often, once);
        var db = data.NewContext();
        var service = new ProductService(new Infrastructure.Repositories.ProductRepository(db), null!, null!, null!, db, null!);
        var s = await service.GetBoughtTogetherAsync([a.Id], 6);
        Assert.True(s.BoughtTogether);
        Assert.Equal([often.Id, once.Id], s.Products.Select(p => p.Id));
        var lonely = await service.GetBoughtTogetherAsync([(await data.ProductAsync()).Id], 3);
        Assert.False(lonely.BoughtTogether);
        Assert.Equal(3, lonely.Products.Count);
    }
}
