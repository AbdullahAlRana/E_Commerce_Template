using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

/// <summary>Something a customer should know, shown under the bell in the store.</summary>
public class UserNotification : BaseEntity
{
    public string UserId { get; set; } = string.Empty;
    /// <summary>What it is about, e.g. "order:{id}:3". Unique per customer, so nothing is announced twice.</summary>
    public string Key { get; set; } = string.Empty;
    /// <summary>"order", "review", "question" or "stock".</summary>
    public string Kind { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Body { get; set; } = string.Empty;
    /// <summary>A path in the store.</summary>
    public string Link { get; set; } = string.Empty;
    public DateTime? ReadAt { get; set; }
}
