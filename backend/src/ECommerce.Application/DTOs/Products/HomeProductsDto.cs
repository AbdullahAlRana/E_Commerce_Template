namespace ECommerce.Application.DTOs.Products;

/// <summary>The product lists on the homepage. Everything in them is live and in stock.</summary>
public sealed class HomeProductsDto
{
    /// <summary>Featured products, starting with the best rated one from each category so the mix is varied.</summary>
    public List<ProductDto> Picks { get; set; } = new();
    /// <summary>What shoppers visited, added and ordered most in the last 30 days, most popular first.</summary>
    public List<ProductDto> Popular { get; set; } = new();
    /// <summary>Reduced products, biggest saving first.</summary>
    public List<ProductDto> OnSale { get; set; } = new();
    /// <summary>Recently added products, mixed across categories.</summary>
    public List<ProductDto> Newest { get; set; } = new();
}
