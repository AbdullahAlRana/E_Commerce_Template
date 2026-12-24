using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Chat;

namespace ECommerce.Application.Services.Interfaces;

/// <summary>Who is writing: a signed-in customer, a guest's browser, or both right after signing in.</summary>
public record ChatCustomer(string? UserId, string? GuestKey);

public interface IChatService
{
    Task<CustomerChatDto?> GetMineAsync(ChatCustomer who, CancellationToken ct = default);
    Task<ChatPageDto> GetMineOlderAsync(ChatCustomer who, DateTime before, CancellationToken ct = default);
    Task<ChatMessageDto> SendAsync(ChatCustomer who, SendChatRequest request, CancellationToken ct = default);
    Task ReadAsync(ChatCustomer who, CancellationToken ct = default);

    Task<PagedResult<ConversationDto>> GetConversationsAsync(string filter, string? search, int page, int pageSize, CancellationToken ct = default);
    Task<ConversationDetailDto?> GetConversationAsync(Guid id, CancellationToken ct = default);
    Task<ChatPageDto> GetOlderAsync(Guid id, DateTime before, CancellationToken ct = default);
    Task<ChatMessageDto?> ReplyAsync(Guid id, string staffId, string staffName, StaffChatRequest request, CancellationToken ct = default);
    Task<bool> ReadByStaffAsync(Guid id, CancellationToken ct = default);
    Task<bool> AssignAsync(Guid id, string? staffId, string? staffName, CancellationToken ct = default);
    Task<bool> SetClosedAsync(Guid id, bool closed, CancellationToken ct = default);
    /// <summary>Open conversations where the customer wrote last.</summary>
    Task<int> CountWaitingAsync(CancellationToken ct = default);
    /// <summary>Guest conversations are not kept for ever.</summary>
    Task<int> CleanUpAsync(CancellationToken ct = default);
}

/// <summary>Who is connected right now. Kept by the live connection, used to decide whether a reply also needs an email.</summary>
public interface ILivePresence
{
    bool IsOnline(string group);
    bool StaffAvailable { get; }
}

public static class LiveGroups
{
    public const string Staff = "staff", OrderStaff = "staff:orders", ChatStaff = "staff:support";
    public static string User(string id) => "user:" + id;
    public static string Guest(string keyHash) => "guest:" + keyHash;
    public static string Product(Guid id) => "product:" + id;
    public static string For(string? userId, string? guestKeyHash) => userId != null ? User(userId) : Guest(guestKeyHash ?? "");
    public static bool IsValidGuestKey(string? key) => key is { Length: >= 32 and <= 64 } && key.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');
    public static string Hash(string key) => Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(key)));
}
