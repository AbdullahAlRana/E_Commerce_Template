namespace ECommerce.Application.Services.Interfaces;

/// <summary>Files that tell search engines and AI assistants what the store sells.</summary>
public interface ISearchFeedService
{
    /// <summary>Every public page (products with their photos, categories, help pages) for search engines.</summary>
    Task<string> SitemapAsync(string siteUrl, CancellationToken ct = default);
    /// <summary>Product data for Google Merchant Center: price, sale price, stock, brand, photos.</summary>
    Task<string> GoogleProductsAsync(string siteUrl, CancellationToken ct = default);
    /// <summary>Every product as plain Markdown, for AI assistants: price, stock, options, rating and description.</summary>
    Task<string> MarkdownProductsAsync(string siteUrl, CancellationToken ct = default);
}
