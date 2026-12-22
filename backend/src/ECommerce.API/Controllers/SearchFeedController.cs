using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

namespace ECommerce.API.Controllers;

/// <summary>Served to search engines by the storefront as /sitemap.xml and /google-products.xml. Rebuilt every ten minutes at most.</summary>
[ApiController]
[Route("api/seo")]
public sealed class SearchFeedController(ISearchFeedService feeds, IMemoryCache cache, IConfiguration config) : ControllerBase
{
    [HttpGet("sitemap.xml")]
    public Task<IActionResult> Sitemap(CancellationToken ct) => Xml("sitemap", site => feeds.SitemapAsync(site, ct));

    [HttpGet("google-products.xml")]
    public Task<IActionResult> GoogleProducts(CancellationToken ct) => Xml("google-products", site => feeds.GoogleProductsAsync(site, ct));

    private async Task<IActionResult> Xml(string name, Func<string, Task<string>> build)
    {
        // The configured address, never the request's Host header, so nobody can put their own links in the cached file.
        var site = config["Authentication:FrontendOrigin"] ?? config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault();
        if (string.IsNullOrWhiteSpace(site)) return Problem("Configure Authentication:FrontendOrigin with the storefront address.", statusCode: 503);
        var xml = await cache.GetOrCreateAsync("seo-" + name, e => { e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(10); return build(site); });
        return Content(xml!, "application/xml; charset=utf-8");
    }
}
