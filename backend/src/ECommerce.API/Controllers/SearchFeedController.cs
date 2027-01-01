using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

namespace ECommerce.API.Controllers;

/// <summary>Served by the storefront as /sitemap.xml, /google-products.xml and (for AI assistants) /products.md. Rebuilt every ten minutes at most.</summary>
[ApiController]
[Route("api/seo")]
public sealed class SearchFeedController(ISearchFeedService feeds, IMemoryCache cache, IConfiguration config) : ControllerBase
{
    [HttpGet("sitemap.xml")]
    public Task<IActionResult> Sitemap(CancellationToken ct) => File("sitemap", site => feeds.SitemapAsync(site, ct));

    [HttpGet("google-products.xml")]
    public Task<IActionResult> GoogleProducts(CancellationToken ct) => File("google-products", site => feeds.GoogleProductsAsync(site, ct));

    [HttpGet("products.md")]
    public Task<IActionResult> MarkdownProducts(CancellationToken ct) => File("products-md", site => feeds.MarkdownProductsAsync(site, ct), "text/markdown");

    private async Task<IActionResult> File(string name, Func<string, Task<string>> build, string type = "application/xml")
    {
        // The configured address, never the request's Host header, so nobody can put their own links in the cached file.
        var site = config["Authentication:FrontendOrigin"] ?? config.GetSection("Cors:Origins").Get<string[]>()?.FirstOrDefault();
        if (string.IsNullOrWhiteSpace(site)) return Problem("Configure Authentication:FrontendOrigin with the storefront address.", statusCode: 503);
        var text = await cache.GetOrCreateAsync("seo-" + name, e => { e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(10); return build(site); });
        return Content(text!, type + "; charset=utf-8");
    }
}
