using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

/// <summary>A courier/delivery company the store hands parcels to (managed in Studio → Deliveries).</summary>
public class DeliveryPartner : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public string? Phone { get; set; }
    public string? Email { get; set; }
    /// <summary>Public tracking page, with <c>{tracking}</c> where the tracking number goes, e.g. https://track.example/{tracking}.</summary>
    public string? TrackingUrlTemplate { get; set; }
    public string? Notes { get; set; }
    public bool IsActive { get; set; } = true;
}
