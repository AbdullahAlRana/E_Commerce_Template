namespace ECommerce.Application.Services.Interfaces;

public record NotificationDto(Guid Id, string Kind, string Title, string Body, string Link, bool IsRead, DateTime CreatedAt);
public record NotificationListDto(IReadOnlyList<NotificationDto> Items, int Unread);

public interface INotificationService
{
    Task<NotificationListDto> GetAsync(string userId, CancellationToken ct = default);
    /// <summary>Marks one as read, or all of them.</summary>
    Task ReadAsync(string userId, Guid? id, CancellationToken ct = default);
    /// <summary>False when this customer was already told.</summary>
    Task<bool> AddAsync(string userId, string key, string kind, string title, string body, string link, CancellationToken ct = default);
    /// <summary>Tells customers where their online orders are now.</summary>
    Task AnnounceOrdersAsync(IReadOnlyCollection<Guid> orderIds, CancellationToken ct = default);
    /// <summary>Asks once per order, a few days after delivery, for a review of what hasn't been reviewed. Returns how many customers were asked.</summary>
    Task<int> SendReviewRemindersAsync(CancellationToken ct = default);
}
