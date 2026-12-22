using System.ComponentModel.DataAnnotations;

namespace ECommerce.Application.DTOs.Insights;

public sealed class CartAddReport { [Range(1, 99)] public int Quantity { get; set; } = 1; }

public sealed record ViewersDto(int Viewers);

/// <summary>One product in a ranking. <see cref="Value"/> is what it is ranked by; <see cref="Detail"/> is the supporting figure.</summary>
public sealed record RankedProductDto(Guid ProductId, string Name, string Slug, string? ImageUrl, int StockQuantity, int Value, int Detail);

public sealed class StoreInsightsDto
{
    public int Days { get; set; }
    public int ViewersNow { get; set; }
    public int Visits { get; set; }
    public int CartAdds { get; set; }
    public int UnitsOrdered { get; set; }
    /// <summary>Value: people viewing now. Detail: visits started in the last hour.</summary>
    public List<RankedProductDto> PopularNow { get; set; } = new();
    /// <summary>Value: visits. Detail: visitors.</summary>
    public List<RankedProductDto> MostNoticed { get; set; } = new();
    /// <summary>Value: times added. Detail: units added.</summary>
    public List<RankedProductDto> MostAdded { get; set; } = new();
    /// <summary>Value: units. Detail: orders.</summary>
    public List<RankedProductDto> MostOrdered { get; set; } = new();
}

public sealed class ProductInsightsDto
{
    public int ViewersNow { get; set; }
    public int Visits24h { get; set; }
    public int Visits7d { get; set; }
    public int Visits30d { get; set; }
    public int Visitors30d { get; set; }
    public int CartAdds30d { get; set; }
    public int Orders30d { get; set; }
    public int UnitsOrdered30d { get; set; }
    public int WishlistSaves { get; set; }
    public List<DailyVisitsDto> Daily { get; set; } = new();
}

public sealed record DailyVisitsDto(DateTime Date, int Visits);
