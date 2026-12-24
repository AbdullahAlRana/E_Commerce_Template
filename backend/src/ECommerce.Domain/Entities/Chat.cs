using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

/// <summary>One ongoing conversation between a customer (or a guest's browser) and the store.</summary>
public class ChatConversation : BaseEntity
{
    /// <summary>Set for signed-in customers.</summary>
    public string? UserId { get; set; }
    /// <summary>SHA-256 of the secret kept in a guest's browser. The secret itself is never stored.</summary>
    public string? GuestKeyHash { get; set; }
    public string CustomerName { get; set; } = string.Empty;
    public string? CustomerEmail { get; set; }
    public bool IsClosed { get; set; }
    public string? AssignedToUserId { get; set; }
    public string? AssignedToName { get; set; }
    public DateTime LastMessageAt { get; set; }
    public string LastMessagePreview { get; set; } = string.Empty;
    public bool LastMessageFromStaff { get; set; }
    public int UnreadByStaff { get; set; }
    public int UnreadByCustomer { get; set; }
    public ICollection<ChatMessage> Messages { get; set; } = new List<ChatMessage>();
}

public class ChatMessage : BaseEntity
{
    public Guid ConversationId { get; set; }
    public ChatConversation Conversation { get; set; } = null!;
    /// <summary>Chosen by the sender's browser, so a retry after a lost connection isn't sent twice.</summary>
    public Guid ClientId { get; set; }
    public bool FromStaff { get; set; }
    public string? SenderUserId { get; set; }
    public string SenderName { get; set; } = string.Empty;
    public string Text { get; set; } = string.Empty;
    /// <summary>What the customer was looking at: "product" or "order".</summary>
    public string? TopicKind { get; set; }
    public string? TopicLabel { get; set; }
    /// <summary>The product's URL name or the order's id.</summary>
    public string? TopicRef { get; set; }
}
