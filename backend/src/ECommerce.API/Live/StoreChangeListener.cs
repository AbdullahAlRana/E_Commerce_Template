using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Channels;
using ECommerce.Application.DTOs.Chat;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Persistence;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Npgsql;

namespace ECommerce.API.Live;

/// <summary>
/// Passes database changes on to open pages. Triggers announce every committed change on the "store_changes" channel, so it makes
/// no difference who made it: the Studio, the till, another server or somebody typing SQL.
/// </summary>
public sealed class StoreChangeListener(IServiceScopeFactory scopes, IHubContext<StoreHub> hub, IMemoryCache cache, LivePresence presence, Microsoft.AspNetCore.OutputCaching.IOutputCacheStore pages, IConfiguration config, ILogger<StoreChangeListener> log) : BackgroundService
{
    public sealed record Change([property: JsonPropertyName("t")] string Table, [property: JsonPropertyName("op")] string Op, [property: JsonPropertyName("id")] string? Id,
        [property: JsonPropertyName("u")] string? UserId, [property: JsonPropertyName("o")] Guid? OrderId, [property: JsonPropertyName("p")] Guid? ProductId, [property: JsonPropertyName("s")] bool? StatusChanged);

    /// <summary>One save often touches many rows; wait this long so they travel together.</summary>
    private static readonly TimeSpan Gather = TimeSpan.FromMilliseconds(100);
    private const int MaxRows = 300;
    private readonly Channel<Change> _queue = Channel.CreateUnbounded<Change>(new UnboundedChannelOptions { SingleReader = true });

    protected override Task ExecuteAsync(CancellationToken stop) => Task.WhenAll(ListenAsync(stop), SendAsync(stop));

    private async Task ListenAsync(CancellationToken stop)
    {
        // A pooler in transaction mode (PgBouncer) can't LISTEN; give a direct address in ConnectionStrings:Live then.
        var connectionString = new NpgsqlConnectionStringBuilder(config.GetConnectionString("Live") ?? config.GetConnectionString("DefaultConnection")) { Pooling = false, KeepAlive = 30, ApplicationName = "store-live" }.ConnectionString;
        var missed = false;
        var since = DateTime.UtcNow.AddMinutes(-10); // a restart takes less
        while (!stop.IsCancellationRequested)
        {
            try
            {
                await using var connection = new NpgsqlConnection(connectionString);
                await connection.OpenAsync(stop);
                connection.Notification += (_, e) =>
                {
                    try { if (JsonSerializer.Deserialize<Change>(e.Payload) is { } c) _queue.Writer.TryWrite(c); }
                    catch (JsonException x) { log.LogWarning(x, "A database change could not be read."); }
                };
                await using (var listen = new NpgsqlCommand("LISTEN store_changes", connection)) await listen.ExecuteNonQueryAsync(stop);
                // Whatever changed while we weren't listening is unknown, so pages read their data again.
                if (missed) { ForgetCaches(); await pages.EvictByTagAsync("catalog", stop); await hub.Clients.All.SendAsync("resync", stop); missed = false; }
                // Customers still hear about orders that moved on meanwhile. Announcing one twice does nothing.
                await using (var scope = scopes.CreateAsyncScope())
                {
                    var moved = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Orders.Where(o => o.UpdatedAt > since).Select(o => o.Id).ToListAsync(stop);
                    if (moved.Count > 0) await scope.ServiceProvider.GetRequiredService<INotificationService>().AnnounceOrdersAsync(moved, stop);
                }
                while (true) await connection.WaitAsync(stop);
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { return; }
            catch (Exception e)
            {
                if (!missed) since = DateTime.UtcNow.AddMinutes(-2); // a dead connection can go unnoticed for a moment
                missed = true;
                log.LogWarning(e, "Live updates lost the database connection. Trying again in five seconds.");
                try { await Task.Delay(TimeSpan.FromSeconds(5), stop); } catch (OperationCanceledException) { return; }
            }
        }
    }

    private async Task SendAsync(CancellationToken stop)
    {
        try
        {
            while (await _queue.Reader.WaitToReadAsync(stop))
            {
                await Task.Delay(Gather, stop);
                var batch = new List<Change>();
                while (_queue.Reader.TryRead(out var c)) batch.Add(c);
                try { await DispatchAsync(batch, stop); }
                catch (Exception e) when (e is not OperationCanceledException || !stop.IsCancellationRequested) { log.LogWarning(e, "Some live updates could not be sent."); }
            }
        }
        catch (OperationCanceledException) { /* shutting down */ }
    }

    private void ForgetCaches() { cache.Remove("home-products"); cache.Remove("store-settings"); }

    private sealed record VariantNews(Guid Id, int StockQuantity, decimal PriceExtra);

    private async Task DispatchAsync(List<Change> batch, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var staff = hub.Clients.Group(LiveGroups.Staff);
        List<Guid> Ids(string table) => batch.Where(c => c.Table == table && c.Id != null).Select(c => Guid.Parse(c.Id!)).Distinct().ToList();
        bool Has(string table) => batch.Any(c => c.Table == table);

        // Before anyone is told, or they would read the old copy again.
        if (Has("Products") || Has("Categories") || Has("Brands") || Has("Reviews")) await pages.EvictByTagAsync("catalog", ct);
        if (Has("StoreSettings")) { cache.Remove("store-settings"); await hub.Clients.All.SendAsync("changed", "settings", ct); }
        if (Has("Categories") || Has("Brands")) await hub.Clients.All.SendAsync("changed", "catalog", ct);

        var products = Ids("Products");
        if (products.Count > 0)
        {
            cache.Remove("home-products");
            if (products.Count > MaxRows) await hub.Clients.All.SendAsync("resync", ct);
            else
            {
                var rows = await db.Products.AsNoTracking().Where(p => products.Contains(p.Id)).Select(p => new { p.Id, p.Name, p.Price, p.DiscountPrice, p.StockQuantity, OnSale = p.IsActive && !p.IsDeleted, Variants = p.Variants.Where(v => !v.IsDeleted).Select(v => new VariantNews(v.Id, v.StockQuantity, v.PriceExtra)).ToList() }).ToListAsync(ct);
                // Shoppers learn that a product is gone, but not what a hidden one is called or costs.
                var news = products.Select(id => rows.FirstOrDefault(r => r.Id == id) is { OnSale: true } r
                    ? new { id, gone = false, name = (string?)r.Name, price = r.Price, discountPrice = r.DiscountPrice, stockQuantity = r.StockQuantity, variants = r.Variants }
                    : new { id, gone = true, name = (string?)null, price = 0m, discountPrice = (decimal?)null, stockQuantity = 0, variants = new List<VariantNews>() }).ToList();
                await hub.Clients.All.SendAsync("products", news, ct);
            }
            await staff.SendAsync("changed", "products", ct);
        }

        var orders = Ids("Orders");
        if (orders.Count > 0)
        {
            var added = batch.Where(c => c is { Table: "Orders", Op: "INSERT" }).Select(c => Guid.Parse(c.Id!)).ToHashSet();
            var rows = await db.Orders.AsNoTracking().Where(o => orders.Contains(o.Id)).OrderByDescending(o => o.CreatedAt).Take(MaxRows).Select(o => new { o.Id, o.OrderNumber, o.UserId, o.Status, o.Total, InStore = o.PosTransactionId != null }).ToListAsync(ct);
            // In-store sales are saved under the cashier, who isn't the customer.
            foreach (var o in rows.Where(o => !o.InStore)) await hub.Clients.Group(LiveGroups.User(o.UserId)).SendAsync("order", new { id = o.Id, orderNumber = o.OrderNumber, status = (int)o.Status, isNew = added.Contains(o.Id) }, ct);
            var moved = batch.Where(c => c is { Table: "Orders", StatusChanged: true }).Select(c => Guid.Parse(c.Id!)).Distinct().ToList();
            if (moved.Count > 0) await scope.ServiceProvider.GetRequiredService<INotificationService>().AnnounceOrdersAsync(moved, ct);
            await staff.SendAsync("changed", "orders", ct);
            foreach (var o in rows.Where(o => !o.InStore && added.Contains(o.Id)).Take(5)) await hub.Clients.Group(LiveGroups.OrderStaff).SendAsync("newOrder", new { id = o.Id, orderNumber = o.OrderNumber, total = o.Total }, ct);
        }

        foreach (var r in batch.Where(c => c.Table == "ReturnRequests" && c.UserId != null).DistinctBy(c => c.OrderId)) await hub.Clients.Group(LiveGroups.User(r.UserId!)).SendAsync("order", new { id = r.OrderId, isNew = false }, ct);
        foreach (var id in batch.Where(c => c.Table is "ProductQuestions" or "Reviews" && c.ProductId != null).Select(c => c.ProductId!.Value).Distinct()) await hub.Clients.Group(LiveGroups.Product(id)).SendAsync("feedback", id, ct);
        foreach (var (table, topic) in new[] { ("ReturnRequests", "returns"), ("ProductQuestions", "questions"), ("Reviews", "reviews"), ("StockAlerts", "stockAlerts"), ("Coupons", "coupons"), ("DeliveryPartners", "deliveries") })
            if (Has(table)) await staff.SendAsync("changed", topic, ct);

        foreach (var g in batch.Where(c => c.Table == "UserNotifications" && c.UserId != null).GroupBy(c => c.UserId!))
        {
            var fresh = g.Where(c => c.Op == "INSERT").Select(c => Guid.Parse(c.Id!)).ToList();
            var rows = await db.UserNotifications.AsNoTracking().Where(n => fresh.Contains(n.Id)).OrderBy(n => n.CreatedAt).Select(n => new { n.Title, n.Body, n.Link, n.Kind }).ToListAsync(ct);
            await hub.Clients.Group(LiveGroups.User(g.Key)).SendAsync("notifications", rows, ct);
        }

        await ChatAsync(db, batch, Ids("ChatMessages"), Ids("ChatConversations"), ct);
    }

    private async Task ChatAsync(AppDbContext db, List<Change> batch, List<Guid> changedMessages, List<Guid> conversations, CancellationToken ct)
    {
        var staff = hub.Clients.Group(LiveGroups.ChatStaff);
        var added = batch.Where(c => c is { Table: "ChatMessages", Op: "INSERT" }).Select(c => Guid.Parse(c.Id!)).ToHashSet();
        if (added.Count > 0)
        {
            var rows = await db.ChatMessages.AsNoTracking().Where(m => added.Contains(m.Id)).OrderBy(m => m.CreatedAt).Select(m => new { m.Conversation.UserId, m.Conversation.GuestKeyHash, Dto = new ChatMessageDto
            {
                Id = m.Id, ConversationId = m.ConversationId, ClientId = m.ClientId, FromStaff = m.FromStaff, SenderName = m.SenderName, Text = m.Text,
                TopicKind = m.TopicKind, TopicLabel = m.TopicLabel, TopicRef = m.TopicRef, CreatedAt = m.CreatedAt
            } }).ToListAsync(ct);
            foreach (var m in rows)
            {
                var customer = LiveGroups.For(m.UserId, m.GuestKeyHash);
                presence.Remember(m.Dto.ConversationId, customer);
                await staff.SendAsync("chatMessage", m.Dto, ct);
                await hub.Clients.Group(customer).SendAsync("chatMessage", m.Dto, ct);
            }
        }
        if (conversations.Count > 0)
        {
            var rows = await db.ChatConversations.AsNoTracking().Where(c => conversations.Contains(c.Id)).Select(c => new { c.UserId, c.GuestKeyHash, c.IsClosed, c.UnreadByCustomer, c.UnreadByStaff }).ToListAsync(ct);
            foreach (var c in rows) await hub.Clients.Group(LiveGroups.For(c.UserId, c.GuestKeyHash)).SendAsync("chatState", new { isClosed = c.IsClosed, unread = c.UnreadByCustomer, seenByStaff = c.UnreadByStaff == 0 }, ct);
            await staff.SendAsync("changed", "chat", ct);
        }
    }
}
