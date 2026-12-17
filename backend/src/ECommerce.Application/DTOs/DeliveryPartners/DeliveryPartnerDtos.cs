using System.ComponentModel.DataAnnotations;

namespace ECommerce.Application.DTOs.DeliveryPartners;

public class DeliveryPartnerDto
{
    public Guid Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public string? TrackingUrlTemplate { get; set; }
    public string? Notes { get; set; }
    public bool IsActive { get; set; }
}

public class CreateDeliveryPartnerRequest
{
    [Required, StringLength(120, MinimumLength = 1)] public string Name { get; set; } = string.Empty;
    [StringLength(40)] public string? Phone { get; set; }
    [EmailAddress, StringLength(256)] public string? Email { get; set; }
    [StringLength(300)] public string? TrackingUrlTemplate { get; set; }
    [StringLength(500)] public string? Notes { get; set; }
    public bool IsActive { get; set; } = true;
}

public class UpdateDeliveryPartnerRequest : CreateDeliveryPartnerRequest { }
