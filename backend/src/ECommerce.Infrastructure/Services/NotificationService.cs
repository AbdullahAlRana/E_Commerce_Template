using System.Text.Encodings.Web;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public class NotificationService(AppDbContext db, IEmailSender email, IStoreSettingsService settings, IConfiguration config, ILogger<NotificationService> log) : INotificationService
{
    /// <summary>Long enough to have tried the product.</summary>
    public static readonly TimeSpan RemindAfter = TimeSpan.FromDays(3);
    private static readonly TimeSpan RemindUntil = TimeSpan.FromDays(30);

    public async Task<NotificationListDto> GetAsync(string userId, CancellationToken ct = default)
    {
        var mine = db.UserNotifications.AsNoTracking().Where(n => n.UserId == userId);
        var items = await mine.OrderByDescending(n => n.CreatedAt).Take(30).Select(n => new NotificationDto(n.Id, n.Kind, n.Title, n.Body, n.Link, n.ReadAt != null, n.CreatedAt)).ToListAsync(ct);
        return new NotificationListDto(items, await mine.CountAsync(n => n.ReadAt == null, ct));
    }

    public Task ReadAsync(string userId, Guid? id, CancellationToken ct = default)
        => db.UserNotifications.Where(n => n.UserId == userId && n.ReadAt == null && (id == null || n.Id == id)).ExecuteUpdateAsync(s => s.SetProperty(n => n.ReadAt, DateTime.UtcNow), ct);

    public async Task<bool> AddAsync(string userId, string key, string kind, string title, string body, string link, CancellationToken ct = default)
        // Guests have no account to notify; they get emails.
        => !userId.StartsWith("guest:", StringComparison.Ordinal) && await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "UserNotifications" ("Id", "UserId", "Key", "Kind", "Title", "Body", "Link", "CreatedAt", "IsDeleted")
            VALUES ({Guid.NewGuid()}, {userId}, {key}, {kind}, {title}, {body}, {link}, {DateTime.UtcNow}, false)
            ON CONFLICT ("UserId", "Key") DO NOTHING
            """, ct) > 0;

    public async Task AnnounceOrdersAsync(IReadOnlyCollection<Guid> orderIds, CancellationToken ct = default)
    {
        var orders = await db.Orders.AsNoTracking().Where(o => orderIds.Contains(o.Id) && o.PosTransactionId == null && !o.IsDeleted)
            .Select(o => new { o.Id, o.UserId, o.OrderNumber, o.Status }).ToListAsync(ct);
        foreach (var o in orders)
        {
            var (title, body) = o.Status switch
            {
                OrderStatus.Confirmed => ("Your order is confirmed", "We’re getting it ready."),
                OrderStatus.Shipped => ("Your order is on its way", "See where it is now."),
                OrderStatus.OutForDelivery => ("Out for delivery today", "Your parcel is on the last stretch."),
                OrderStatus.Delivered => ("Your order has arrived", "How is it? Rate what you bought to help other shoppers."),
                OrderStatus.Cancelled => ("Your order was cancelled", "Open it for the details."),
                OrderStatus.Refunded => ("Your order was refunded", "Open it for the details."),
                _ => ("", "")
            };
            if (title != "") await AddAsync(o.UserId, $"order:{o.Id}:{(int)o.Status}", "order", title, $"{o.OrderNumber}. {body}", $"/account/orders/{o.Id}", ct);
        }
    }

    public async Task<int> SendReviewRemindersAsync(CancellationToken ct = default)
    {
        DateTime latest = DateTime.UtcNow - RemindAfter, earliest = DateTime.UtcNow - RemindUntil;
        var due = await db.Orders.AsNoTracking()
            .Where(o => o.Status == OrderStatus.Delivered && !o.IsDeleted && o.PosTransactionId == null && o.DeliveredAt <= latest && o.DeliveredAt >= earliest
                && !db.UserNotifications.Any(n => n.UserId == o.UserId && n.Key == "review:" + o.Id)
                && db.Users.Any(u => u.Id == o.UserId && u.IsActive))
            .Select(o => new
            {
                o.Id, o.UserId, o.OrderNumber,
                Email = db.Users.Where(u => u.Id == o.UserId).Select(u => u.Email).FirstOrDefault(),
                Items = o.Items.Where(i => db.Products.Any(p => p.Id == i.ProductId && p.IsActive && !p.IsDeleted) && !db.Reviews.Any(r => r.ProductId == i.ProductId && r.UserId == o.UserId && !r.IsDeleted)).Select(i => i.ProductName).ToList()
            })
            .Where(o => o.Items.Count > 0).Take(100).ToListAsync(ct);

        var asked = 0;
        foreach (var o in due)
        {
            var names = o.Items.Count == 1 ? o.Items[0] : $"{o.Items[0]} and {o.Items.Count - 1} more";
            // Whoever adds the notification sends the email, so two servers never both do.
            if (!await AddAsync(o.UserId, $"review:{o.Id}", "review", "How was your order?", Cut($"Tell other shoppers about {names}.", 500), $"/account/orders/{o.Id}", ct)) continue;
            asked++;
            if (string.IsNullOrEmpty(o.Email)) continue;
            try
            {
                var enc = HtmlEncoder.Default;
                var origin = (config["Authentication:FrontendOrigin"] ?? config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault() ?? "").TrimEnd('/');
                await email.SendAsync(o.Email, "How was your order?", $"<p>You’ve had your order {enc.Encode(o.OrderNumber)} for a few days. How is it?</p><ul>{string.Concat(o.Items.Select(i => $"<li>{enc.Encode(i)}</li>"))}</ul>"
                    + $"<p><a href=\"{enc.Encode($"{origin}/account/orders/{o.Id}")}\">Write a review</a></p><p style=\"color:#73796f;font-size:12px\">{enc.Encode((await settings.GetAsync(ct)).StoreName)} asks once per order. Nothing to say? Just ignore this.</p>", ct);
            }
            catch (Exception e) { log.LogWarning(e, "A review reminder email could not be sent."); }
        }
        return asked;
    }

    private static string Cut(string s, int max) => s.Length <= max ? s : s[..(max - 1)] + "…";
}
