using System.ComponentModel.DataAnnotations;

namespace ECommerce.Application.DTOs.Chat;

public class ChatMessageDto
{
    public Guid Id { get; set; }
    public Guid ConversationId { get; set; }
    public Guid ClientId { get; set; }
    public bool FromStaff { get; set; }
    public string SenderName { get; set; } = string.Empty;
    public string Text { get; set; } = string.Empty;
    public string? TopicKind { get; set; }
    public string? TopicLabel { get; set; }
    public string? TopicRef { get; set; }
    public DateTime CreatedAt { get; set; }
}

/// <summary>What the customer's chat window needs. It never says which staff member is assigned.</summary>
public class CustomerChatDto
{
    public Guid Id { get; set; }
    public bool IsClosed { get; set; }
    public int Unread { get; set; }
    /// <summary>The store has read everything the customer wrote.</summary>
    public bool SeenByStaff { get; set; }
    public List<ChatMessageDto> Messages { get; set; } = new();
    public bool HasMore { get; set; }
}

public class ConversationDto
{
    public Guid Id { get; set; }
    public string? UserId { get; set; }
    public bool IsGuest { get; set; }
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
    public bool IsOnline { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class ConversationDetailDto : ConversationDto
{
    public List<ChatMessageDto> Messages { get; set; } = new();
    public bool HasMore { get; set; }
    /// <summary>A signed-in customer's latest orders, so staff don't have to look them up.</summary>
    public List<ChatOrderDto> RecentOrders { get; set; } = new();
}
public class ChatOrderDto { public Guid Id { get; set; } public string OrderNumber { get; set; } = string.Empty; public int Status { get; set; } public decimal Total { get; set; } public DateTime CreatedAt { get; set; } }

public class ChatPageDto { public List<ChatMessageDto> Messages { get; set; } = new(); public bool HasMore { get; set; } }

public class SendChatRequest
{
    public Guid ClientId { get; set; }
    [Required, StringLength(2000, MinimumLength = 1)] public string Text { get; set; } = string.Empty;
    /// <summary>Guests only.</summary>
    [MaxLength(80)] public string? Name { get; set; }
    [EmailAddress, MaxLength(256)] public string? Email { get; set; }
    public Guid? ProductId { get; set; }
    public Guid? OrderId { get; set; }
}
public class StaffChatRequest { public Guid ClientId { get; set; } [Required, StringLength(2000, MinimumLength = 1)] public string Text { get; set; } = string.Empty; }
public class ChatAssignRequest { public bool ToMe { get; set; } }
public class ChatCloseRequest { public bool Closed { get; set; } }
