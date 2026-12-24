using System.Security.Cryptography;
using System.Text.Encodings.Web;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

/// <summary>Reminds customers of a bag they left behind: once, and only while it is recent.</summary>
public sealed class BagReminders(AppDbContext db, IStoreSettingsService settings, IEmailSender email, ISmsSender sms, SiteLinks links, ILogger<BagReminders> log)
{
    private static readonly TimeSpan Oldest = TimeSpan.FromDays(3);

    public async Task<int> SendDueAsync(CancellationToken ct)
    {
        var s = await settings.GetAsync(ct);
        if (s.BagReminderHours <= 0) return 0;
        var now = DateTime.UtcNow; var quiet = now.AddHours(-s.BagReminderHours); var oldest = now - Oldest;
        var due = await (from c in db.Carts join u in db.Users on c.UserId equals u.Id
                         where c.ChangedAt != null && c.ChangedAt < quiet && c.ChangedAt > oldest && (c.RemindedAt == null || c.RemindedAt < c.ChangedAt)
                             && u.IsActive && u.EmailConfirmed && u.BagReminders && u.Email != null
                             // Not twice in a week, however often the bag changes.
                             && (c.RemindedAt == null || c.RemindedAt < now.AddDays(-7))
                             && c.Items.Any(i => i.Product.IsActive && !i.Product.IsDeleted && (i.VariantId == null ? i.Product.StockQuantity : i.Variant!.IsDeleted ? 0 : i.Variant.StockQuantity) > 0)
                             && !db.Orders.Any(o => o.UserId == c.UserId && o.CreatedAt > c.ChangedAt)
                             && !db.UserRoles.Any(r => r.UserId == u.Id && db.Roles.Any(x => x.Id == r.RoleId && (x.Name == "Admin" || x.Name == "Employee")))
                         orderby c.ChangedAt select new { c.Id, c.RemindedAt, c.UserId, u.Email, u.FirstName, u.PhoneNumber, u.PhoneNumberConfirmed, u.BagReminderToken }).Take(200).ToListAsync(ct);
        var sent = 0;
        foreach (var c in due)
        {
            // Marked first: a crash may lose one reminder, but nobody gets two.
            if (await db.Carts.Where(x => x.Id == c.Id && x.RemindedAt == c.RemindedAt).ExecuteUpdateAsync(x => x.SetProperty(y => y.RemindedAt, now), ct) != 1) continue;
            try
            {
                var token = c.BagReminderToken;
                if (token == null) { token = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(24)); await db.Users.Where(u => u.Id == c.UserId).ExecuteUpdateAsync(x => x.SetProperty(u => u.BagReminderToken, token), ct); }
                var items = await db.CartItems.AsNoTracking().Where(i => i.CartId == c.Id && i.Product.IsActive && !i.Product.IsDeleted && (i.VariantId == null ? i.Product.StockQuantity : i.Variant!.IsDeleted ? 0 : i.Variant.StockQuantity) > 0)
                    .Select(i => new { i.Product.Name, i.Quantity, Option = i.VariantId == null ? null : i.Variant!.Option1 + (i.Variant.Option2 == "" ? "" : " / " + i.Variant.Option2), Price = (i.Product.DiscountPrice ?? i.Product.Price) + (i.VariantId == null ? 0 : i.Variant!.PriceExtra) }).Take(6).ToListAsync(ct);
                var enc = HtmlEncoder.Default; var stop = links.To($"/bag-reminders/stop?token={token}");
                var list = string.Concat(items.Select(i => $"<li>{enc.Encode(i.Name)}{(i.Option == null ? "" : $" ({enc.Encode(i.Option)})")}, {i.Quantity} × {i.Price:0.00} {enc.Encode(s.Currency)}</li>"));
                await email.SendWithUnsubscribeAsync(c.Email!, $"You left something in your bag at {s.StoreName}",
                    $"<p>Hi {enc.Encode(c.FirstName)},</p><p>Your bag is still waiting for you:</p><ul>{list}</ul><p><a href=\"{enc.Encode(links.To("/cart"))}\">Go to your bag</a></p><p>Items in your bag aren’t reserved.</p><p><small><a href=\"{enc.Encode(stop)}\">Stop bag reminders</a></small></p>", stop, ct);
                sent++;
                if (s.BagReminderSms && c.PhoneNumberConfirmed && c.PhoneNumber != null) await sms.SendAsync(c.PhoneNumber, $"{s.StoreName}: your bag is still waiting for you. {links.To("/cart")} Stop: {stop}", ct);
            }
            catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested) { log.LogWarning(e, "A bag reminder could not be sent."); }
        }
        return sent;
    }

    public async Task<bool> StopAsync(string token, CancellationToken ct) => !string.IsNullOrWhiteSpace(token) && await db.Users.Where(u => u.BagReminderToken == token).ExecuteUpdateAsync(x => x.SetProperty(u => u.BagReminders, false), ct) == 1;
    public Task SetAsync(string userId, bool on, CancellationToken ct) => db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(x => x.SetProperty(u => u.BagReminders, on), ct);
}
