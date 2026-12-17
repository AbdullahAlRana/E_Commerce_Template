using System.Security.Cryptography;
using System.Text.Encodings.Web;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public class NewsletterService : INewsletterService
{
    private readonly AppDbContext _db;
    private readonly IEmailSender _email;
    private readonly IConfiguration _config;
    private readonly ILogger<NewsletterService> _log;

    public NewsletterService(AppDbContext db, IEmailSender email, IConfiguration config, ILogger<NewsletterService> log)
    { _db = db; _email = email; _config = config; _log = log; }

    /// <summary>Adds or re-activates a subscriber. Already-subscribed emails are a quiet no-op, so the endpoint never reveals who is on the list.</summary>
    public async Task SubscribeAsync(string email, string? source, CancellationToken ct = default)
    {
        var clean = email.Trim();
        var normalized = clean.ToLowerInvariant();
        var existing = await _db.Set<NewsletterSubscriber>().FirstOrDefaultAsync(s => s.NormalizedEmail == normalized, ct);
        if (existing is { UnsubscribedAt: null, IsDeleted: false }) return;

        var subscriber = existing ?? new NewsletterSubscriber { Email = clean, NormalizedEmail = normalized };
        subscriber.UnsubscribeToken = NewToken();
        subscriber.UnsubscribedAt = null;
        subscriber.IsDeleted = false;
        subscriber.Source = string.IsNullOrWhiteSpace(source) ? "footer" : source.Trim()[..Math.Min(source.Trim().Length, 40)];
        subscriber.UpdatedAt = DateTime.UtcNow;
        if (existing == null) _db.Add(subscriber);
        await _db.SaveChangesAsync(ct);

        try
        {
            var link = FrontendLink("/newsletter/unsubscribe", ("token", subscriber.UnsubscribeToken));
            await _email.SendAsync(clean, "You’re on the list",
                "<p>Thanks for signing up! We’ll send new arrivals, restocks and the occasional offer — never more than a couple of emails a month.</p>"
                + $"<p style=\"color:#73796f;font-size:12px\">Changed your mind? <a href=\"{HtmlEncoder.Default.Encode(link)}\">Unsubscribe</a> with one click.</p>", ct);
        }
        catch (Exception ex) { _log.LogWarning(ex, "Could not send the newsletter welcome email."); }
    }

    public async Task<bool> UnsubscribeAsync(string token, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(token)) return false;
        var s = await _db.Set<NewsletterSubscriber>().FirstOrDefaultAsync(x => x.UnsubscribeToken == token.Trim(), ct);
        if (s == null) return false;
        if (s.UnsubscribedAt == null) { s.UnsubscribedAt = DateTime.UtcNow; s.UpdatedAt = DateTime.UtcNow; await _db.SaveChangesAsync(ct); }
        return true;
    }

    private static string NewToken() => Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();

    private string FrontendLink(string path, params (string Name, string Value)[] query)
    {
        var origin = _config["Authentication:FrontendOrigin"] ?? _config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault() ?? string.Empty;
        return $"{origin.TrimEnd('/')}{path}?{string.Join("&", query.Select(q => $"{Uri.EscapeDataString(q.Name)}={Uri.EscapeDataString(q.Value)}"))}";
    }
}
