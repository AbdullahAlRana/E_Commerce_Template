using System.ComponentModel.DataAnnotations;
using ECommerce.Domain.Enums;

namespace ECommerce.Application.DTOs.Returns;

public class ReturnItemDto
{
    public Guid Id { get; set; }
    public Guid OrderItemId { get; set; }
    public Guid ProductId { get; set; }
    public string ProductName { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public decimal UnitPrice { get; set; }
}

public class ReturnRequestDto
{
    public Guid Id { get; set; }
    public Guid OrderId { get; set; }
    public string OrderNumber { get; set; } = string.Empty;
    public string UserId { get; set; } = string.Empty;
    public string? CustomerName { get; set; }
    public string? CustomerPhone { get; set; }
    public ReturnStatus Status { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string? AdminNote { get; set; }
    public Guid? PickupPartnerId { get; set; }
    public string? PickupPartnerName { get; set; }
    public string? PickupManName { get; set; }
    public string? PickupManPhone { get; set; }
    public decimal? RefundAmount { get; set; }
    public DateTime? CompletedAt { get; set; }
    public List<ReturnItemDto> Items { get; set; } = new();
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public class CreateReturnItemRequest
{
    [Required] public Guid OrderItemId { get; set; }
    [Range(1, 999)] public int Quantity { get; set; }
}

public class CreateReturnRequest
{
    [Required, StringLength(1000, MinimumLength = 1)] public string Reason { get; set; } = string.Empty;
    [Required, MinLength(1), MaxLength(100)] public List<CreateReturnItemRequest> Items { get; set; } = new();
}

/// <summary>Staff decision on a return. Pickup details are recorded when moving to PickedUp.</summary>
public class UpdateReturnRequest
{
    [Required] public ReturnStatus Status { get; set; }
    [StringLength(1000)] public string? AdminNote { get; set; }
    public Guid? PickupPartnerId { get; set; }
    [StringLength(120)] public string? PickupManName { get; set; }
    [StringLength(40)] public string? PickupManPhone { get; set; }
}
