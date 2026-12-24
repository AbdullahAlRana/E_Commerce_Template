using System.ComponentModel.DataAnnotations;
using System.Text.Encodings.Web;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Entities;
using ECommerce.Domain.Enums;
using ECommerce.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace ECommerce.Infrastructure.Services;

public sealed record CampaignDto(Guid Id, string Subject, string Body, CampaignStatus Status, DateTime? SendAt, DateTime? FinishedAt, DateTime CreatedAt, int Recipients, int Sent, int Failed);
public sealed record CampaignRequest([Required, StringLength(200, MinimumLength = 1)] string Subject, [Required, StringLength(100_000, MinimumLength = 1)] string Body);

/// <summary>Newsletters: written in the Studio, sent in the background a batch at a time.</summary>
public sealed class Campaigns(AppDbContext db, IEmailSender email, IStoreSettingsService settings, SiteLinks links, IConfiguration config, ILogger<Campaigns> log)
{
    private const int MaxAttempts = 3;
    private IQueryable<NewsletterSubscriber> Readers => db.NewsletterSubscribers.Where(s => s.UnsubscribedAt == null && !s.IsDeleted);

    public Task<int> CountReadersAsync(CancellationToken ct) => Readers.CountAsync(ct);
    public async Task<IReadOnlyList<CampaignDto>> GetAllAsync(CancellationToken ct) => await db.NewsletterCampaigns.AsNoTracking().Where(c => !c.IsDeleted).OrderByDescending(c => c.CreatedAt).Take(100)
        .Select(c => new CampaignDto(c.Id, c.Subject, c.Body, c.Status, c.SendAt, c.FinishedAt, c.CreatedAt, c.Deliveries.Count, c.Deliveries.Count(d => d.SentAt != null), c.Deliveries.Count(d => d.Failed))).ToListAsync(ct);

    public async Task<Guid?> SaveAsync(Guid? id, CampaignRequest r, CancellationToken ct)
    {
        var c = id == null ? new NewsletterCampaign() : await db.NewsletterCampaigns.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct);
        if (c == null) return null;
        if (c.Status != CampaignStatus.Draft) throw new InvalidOperationException("Only a draft can be changed. Cancel the sending first.");
        if (id == null) db.NewsletterCampaigns.Add(c);
        c.Subject = r.Subject.Trim().ReplaceLineEndings(" "); c.Body = RichTextSanitizer.Clean(r.Body) ?? throw new InvalidOperationException("Write something first."); c.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return c.Id;
    }

    public async Task TestAsync(Guid id, string to, CancellationToken ct)
    {
        var c = await db.NewsletterCampaigns.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct) ?? throw new InvalidOperationException("Newsletter not found.");
        await email.SendAsync(to, $"[Test] {c.Subject}", await WrapAsync(c.Body, links.To("/newsletter/unsubscribe"), ct), ct);
    }

    public async Task ScheduleAsync(Guid id, DateTime? at, CancellationToken ct)
    {
        if (await CountReadersAsync(ct) == 0) throw new InvalidOperationException("Nobody has signed up for the newsletter yet.");
        var when = at?.ToUniversalTime() ?? DateTime.UtcNow;
        if (when > DateTime.UtcNow.AddYears(1)) throw new InvalidOperationException("Choose a date within a year.");
        if (await db.NewsletterCampaigns.Where(c => c.Id == id && !c.IsDeleted && c.Status == CampaignStatus.Draft).ExecuteUpdateAsync(x => x.SetProperty(c => c.Status, CampaignStatus.Scheduled).SetProperty(c => c.SendAt, when), ct) != 1)
            throw new InvalidOperationException("This newsletter is already on its way.");
    }

    /// <summary>A scheduled one becomes a draft again. One that has started stops; those already sent can't be taken back.</summary>
    public async Task CancelAsync(Guid id, CancellationToken ct)
    {
        if (await db.NewsletterCampaigns.Where(c => c.Id == id && c.Status == CampaignStatus.Scheduled).ExecuteUpdateAsync(x => x.SetProperty(c => c.Status, CampaignStatus.Draft).SetProperty(c => c.SendAt, (DateTime?)null), ct) == 1) return;
        if (await db.NewsletterCampaigns.Where(c => c.Id == id && c.Status == CampaignStatus.Sending).ExecuteUpdateAsync(x => x.SetProperty(c => c.Status, CampaignStatus.Cancelled).SetProperty(c => c.FinishedAt, DateTime.UtcNow), ct) != 1)
            throw new InvalidOperationException("There is nothing to stop.");
    }

    public async Task<bool> DeleteAsync(Guid id, CancellationToken ct) => await db.NewsletterCampaigns.Where(c => c.Id == id && c.Status == CampaignStatus.Draft).ExecuteUpdateAsync(x => x.SetProperty(c => c.IsDeleted, true), ct) == 1;

    /// <summary>Runs about once a minute and sends one batch, so mail providers don't take us for a spammer.</summary>
    public async Task<int> SendDueAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow; var sent = 0;
        foreach (var id in await db.NewsletterCampaigns.Where(c => c.Status == CampaignStatus.Scheduled && c.SendAt <= now && !c.IsDeleted).Select(c => c.Id).ToListAsync(ct))
            await db.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
            {
                await using var tx = await db.Database.BeginTransactionAsync(ct);
                if (await db.NewsletterCampaigns.Where(c => c.Id == id && c.Status == CampaignStatus.Scheduled).ExecuteUpdateAsync(x => x.SetProperty(c => c.Status, CampaignStatus.Sending), ct) == 1)
                    await db.Database.ExecuteSqlInterpolatedAsync($"""
                        INSERT INTO "NewsletterDeliveries" ("CampaignId", "SubscriberId", "Attempts", "Failed")
                        SELECT {id}, "Id", 0, false FROM "NewsletterSubscribers" WHERE "UnsubscribedAt" IS NULL AND NOT "IsDeleted" ON CONFLICT DO NOTHING
                        """, ct);
                await tx.CommitAsync(ct);
            });
        var left = Math.Clamp(config.GetValue("Email:NewsletterPerMinute", 60), 1, 2000);
        foreach (var c in await db.NewsletterCampaigns.AsNoTracking().Where(c => c.Status == CampaignStatus.Sending).OrderBy(c => c.SendAt).ToListAsync(ct))
        {
            var retry = DateTime.UtcNow.AddMinutes(-10);
            var next = await db.NewsletterDeliveries.AsNoTracking().Where(d => d.CampaignId == c.Id && d.SentAt == null && !d.Failed && (d.TriedAt == null || d.TriedAt < retry)).OrderBy(d => d.Attempts).ThenBy(d => d.SubscriberId).Take(left)
                .Select(d => new { d.SubscriberId, d.Attempts, d.Subscriber.Email, d.Subscriber.UnsubscribeToken, Gone = d.Subscriber.UnsubscribedAt != null || d.Subscriber.IsDeleted }).ToListAsync(ct);
            foreach (var d in next)
            {
                if (!await db.NewsletterCampaigns.AnyAsync(x => x.Id == c.Id && x.Status == CampaignStatus.Sending, ct)) break;
                var row = db.NewsletterDeliveries.Where(x => x.CampaignId == c.Id && x.SubscriberId == d.SubscriberId);
                // Left the list since: send nothing.
                if (d.Gone) { await row.ExecuteDeleteAsync(ct); continue; }
                if (await row.Where(x => x.Attempts == d.Attempts && x.SentAt == null).ExecuteUpdateAsync(x => x.SetProperty(y => y.Attempts, d.Attempts + 1).SetProperty(y => y.TriedAt, DateTime.UtcNow), ct) != 1) continue;
                left--;
                try
                {
                    var stop = links.To($"/newsletter/unsubscribe?token={d.UnsubscribeToken}");
                    await email.SendWithUnsubscribeAsync(d.Email, c.Subject, await WrapAsync(c.Body, stop, ct), stop, ct);
                    await row.ExecuteUpdateAsync(x => x.SetProperty(y => y.SentAt, DateTime.UtcNow), CancellationToken.None);
                    sent++;
                }
                catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested)
                {
                    log.LogWarning(e, "A newsletter could not be sent to one reader.");
                    if (d.Attempts + 1 >= MaxAttempts) await row.ExecuteUpdateAsync(x => x.SetProperty(y => y.Failed, true), ct);
                }
            }
            if (!await db.NewsletterDeliveries.AnyAsync(d => d.CampaignId == c.Id && d.SentAt == null && !d.Failed, ct))
                await db.NewsletterCampaigns.Where(x => x.Id == c.Id && x.Status == CampaignStatus.Sending).ExecuteUpdateAsync(x => x.SetProperty(y => y.Status, CampaignStatus.Sent).SetProperty(y => y.FinishedAt, DateTime.UtcNow), ct);
            if (left <= 0) break;
        }
        return sent;
    }

    private async Task<string> WrapAsync(string body, string stop, CancellationToken ct)
    {
        var enc = HtmlEncoder.Default;
        // Photos uploaded to the store have short addresses, which mean nothing inside an email.
        body = body.Replace("src=\"/uploads/", $"src=\"{enc.Encode((config["Payments:ApiUrl"] is { Length: > 0 } api ? api.TrimEnd('/') : links.Origin))}/uploads/");
        return $"<div style=\"max-width:600px;margin:0 auto;font-family:Arial,sans-serif;font-size:16px;line-height:1.5\">{body}<hr><p><small>You get this because you signed up for news from {enc.Encode((await settings.GetAsync(ct)).StoreName)}. <a href=\"{enc.Encode(stop)}\">Unsubscribe</a></small></p></div>";
    }
}
