namespace ECommerce.Application.Services.Interfaces;

/// <summary>XML files that tell search engines what the store sells.</summary>
public interface ISearchFeedService
{
    /// <summary>Every public page (products with their photos, categories, help pages) for search engines.</summary>
    Task<string> SitemapAsync(string siteUrl, CancellationToken ct = default);
    /// <summary>Product data for Google Merchant Center: price, sale price, stock, brand, photos.</summary>
    Task<string> GoogleProductsAsync(string siteUrl, CancellationToken ct = default);
}
