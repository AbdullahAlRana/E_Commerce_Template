using ECommerce.Domain.Common;

namespace ECommerce.Domain.Entities;

/// <summary>An area with its own delivery price and time. Addresses outside every zone pay the flat fee from Settings.</summary>
public class DeliveryZone : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    /// <summary>Cities, districts or states, separated by commas, compared with the address.</summary>
    public string Areas { get; set; } = string.Empty;
    public decimal Fee { get; set; }
    /// <summary>Orders above this ship free. Empty means never.</summary>
    public decimal? FreeAbove { get; set; }
    public int MinDays { get; set; } = 1;
    public int MaxDays { get; set; } = 3;
    /// <summary>The first match wins.</summary>
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}
