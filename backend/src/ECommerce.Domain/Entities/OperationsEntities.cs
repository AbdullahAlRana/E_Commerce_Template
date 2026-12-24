namespace ECommerce.Domain.Entities;

/// <summary>Something a member of staff changed or tried to change.</summary>
public class AuditEntry
{
    public long Id { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string UserId { get; set; } = string.Empty;
    public string UserName { get; set; } = string.Empty;
    /// <summary>Area of the store, such as "Products".</summary>
    public string Area { get; set; } = string.Empty;
    public string Action { get; set; } = string.Empty;
    public string? TargetId { get; set; }
    /// <summary>What was sent, without passwords and other secrets.</summary>
    public string? Details { get; set; }
    public int StatusCode { get; set; }
    public string? IpAddress { get; set; }
}

/// <summary>An unexpected error, counted once per kind so a repeating one doesn't fill the table.</summary>
public class ErrorReport
{
    public long Id { get; set; }
    /// <summary>Hash of source, type and place in the code.</summary>
    public string Fingerprint { get; set; } = string.Empty;
    /// <summary>"api" or "store".</summary>
    public string Source { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string? Detail { get; set; }
    public string? Url { get; set; }
    public int Count { get; set; }
    public DateTime FirstSeenAt { get; set; }
    public DateTime LastSeenAt { get; set; }
    public DateTime? ResolvedAt { get; set; }
    /// <summary>When the owner was emailed about it.</summary>
    public DateTime? AlertedAt { get; set; }
}
