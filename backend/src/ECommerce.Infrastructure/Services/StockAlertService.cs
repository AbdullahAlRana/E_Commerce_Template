using System.Text.Encodings.Web;
using ECommerce.Application.DTOs.Questions;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public class StockAlertService(AppDbContext db, IEmailSender email, IStoreSettingsService settings, IConfiguration config, INotificationService notifications, ILogger<StockAlertService> log) : IStockAlertService
{
    public const int MaxAttempts = 5;
    private const int BatchSize = 100;
    private static readonly TimeSpan KeepSent = TimeSpan.FromDays(30);

    public async Task SubscribeAsync(Guid productId, Guid? variantId, string address, string? userId, CancellationToken ct = default)
    {
        var product = await db.Products.AsNoTracking().Where(p => p.Id == productId && p.IsActive && !p.IsDeleted).Select(p => new { StockQuantity = variantId == null ? p.StockQuantity : p.Variants.Where(v => v.Id == variantId && !v.IsDeleted).Select(v => (int?)v.StockQuantity).FirstOrDefault() }).FirstOrDefaultAsync(ct)
            ?? throw new InvalidOperationException("This product is no longer available.");
        if (product.StockQuantity == null) throw new InvalidOperationException("That option is no longer available.");
        if (product.StockQuantity > 0) throw new InvalidOperationException("Good news: this is back in stock now. Refresh the page to order it.");
        var clean = address.Trim();
        var normalized = clean.ToLowerInvariant();
        // Asking twice is fine and changes nothing.
        if (await db.StockAlerts.AnyAsync(a => a.ProductId == productId && a.VariantId == variantId && a.NormalizedEmail == normalized && a.NotifiedAt == null, ct)) return;
        db.StockAlerts.Add(new StockAlert { ProductId = productId, VariantId = variantId, Email = clean, NormalizedEmail = normalized, UserId = userId });
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException e) when (e.InnerException is Npgsql.PostgresException { SqlState: Npgsql.PostgresErrorCodes.UniqueViolation }) { /* a double click got there first */ }
    }

    public async Task<IReadOnlyList<StockDemandDto>> GetDemandAsync(CancellationToken ct = default)
        => await db.StockAlerts.AsNoTracking().Where(a => a.NotifiedAt == null && !a.Product.IsDeleted)
            .GroupBy(a => new { a.ProductId, a.Product.Name, a.Product.Slug, a.Product.StockQuantity })
            .OrderByDescending(g => g.Count()).ThenBy(g => g.Key.Name).Take(100)
            .Select(g => new StockDemandDto { ProductId = g.Key.ProductId, ProductName = g.Key.Name, ProductSlug = g.Key.Slug, StockQuantity = g.Key.StockQuantity, Waiting = g.Count(), LastRequestedAt = g.Max(a => a.CreatedAt) })
            .ToListAsync(ct);

    public async Task<int> SendDueAsync(CancellationToken ct = default)
    {
        // Addresses are kept only as long as they are needed.
        var old = DateTime.UtcNow - KeepSent;
        await db.StockAlerts.Where(a => a.NotifiedAt < old || a.Product.IsDeleted || a.Variant!.IsDeleted).ExecuteDeleteAsync(ct);

        var due = await db.StockAlerts.AsNoTracking()
            .Where(a => a.NotifiedAt == null && a.Product.IsActive && !a.Product.IsDeleted && (a.VariantId == null ? a.Product.StockQuantity > 0 : a.Variant!.StockQuantity > 0))
            .OrderBy(a => a.Attempts).ThenBy(a => a.CreatedAt).Take(BatchSize)
            .Select(a => new { a.Id, a.Email, a.UserId, a.Attempts, Name = a.VariantId == null ? a.Product.Name : a.Product.Name + " (" + a.Variant!.Option1 + (a.Variant.Option2 == "" ? "" : " / " + a.Variant.Option2) + ")", a.Product.Slug }).ToListAsync(ct);
        if (due.Count == 0) return 0;

        var store = (await settings.GetAsync(ct)).StoreName;
        var origin = (config["Authentication:FrontendOrigin"] ?? config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault() ?? "").TrimEnd('/');
        var enc = HtmlEncoder.Default;
        var sent = 0;
        foreach (var a in due)
        {
            // Claim it first, so a second server can't send the same email.
            var claimed = await db.StockAlerts.Where(x => x.Id == a.Id && x.NotifiedAt == null)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.NotifiedAt, DateTime.UtcNow).SetProperty(x => x.Attempts, x => x.Attempts + 1), ct);
            if (claimed == 0) continue;
            try
            {
                if (a.UserId != null) await notifications.AddAsync(a.UserId, $"stock:{a.Id}", "stock", "Back in stock", $"{a.Name} is available again.", $"/products/{a.Slug}", ct);
                var link = $"{origin}/products/{Uri.EscapeDataString(a.Slug)}";
                await email.SendAsync(a.Email, $"{a.Name} is back in stock",
                    $"<p>Good news! <strong>{enc.Encode(a.Name)}</strong> is available again.</p><p><a href=\"{enc.Encode(link)}\">See it in the store</a></p>"
                    + $"<p style=\"color:#73796f;font-size:12px\">You asked {enc.Encode(store)} to tell you. This is the only email you’ll get about it. We can’t hold items, so it may sell out again.</p>", ct);
                sent++;
            }
            catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested)
            {
                log.LogWarning(e, "A back-in-stock email could not be sent (attempt {Attempt}).", a.Attempts + 1);
                if (a.Attempts + 1 < MaxAttempts)
                    await db.StockAlerts.Where(x => x.Id == a.Id).ExecuteUpdateAsync(s => s.SetProperty(x => x.NotifiedAt, (DateTime?)null), ct);
            }
        }
        return sent;
    }
}
