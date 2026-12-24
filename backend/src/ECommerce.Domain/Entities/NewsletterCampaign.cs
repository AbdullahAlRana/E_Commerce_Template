using ECommerce.Domain.Common;
using ECommerce.Domain.Enums;

namespace ECommerce.Domain.Entities;

/// <summary>One email to everybody on the newsletter list.</summary>
public class NewsletterCampaign : BaseEntity
{
    public string Subject { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    public CampaignStatus Status { get; set; } = CampaignStatus.Draft;
    /// <summary>When it goes out. Set when it leaves draft.</summary>
    public DateTime? SendAt { get; set; }
    public DateTime? FinishedAt { get; set; }
    public ICollection<NewsletterDelivery> Deliveries { get; set; } = new List<NewsletterDelivery>();
}

/// <summary>One copy of a campaign, so a restart never sends it twice to the same person.</summary>
public class NewsletterDelivery
{
    public Guid CampaignId { get; set; }
    public NewsletterCampaign Campaign { get; set; } = null!;
    public Guid SubscriberId { get; set; }
    public NewsletterSubscriber Subscriber { get; set; } = null!;
    public int Attempts { get; set; }
    /// <summary>Set just before each try. The result is known once SentAt or Failed is set.</summary>
    public DateTime? TriedAt { get; set; }
    public DateTime? SentAt { get; set; }
    public bool Failed { get; set; }
}
