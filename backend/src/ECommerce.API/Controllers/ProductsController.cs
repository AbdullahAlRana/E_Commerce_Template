using Microsoft.AspNetCore.OutputCaching;
using ECommerce.Application.Common;
using ECommerce.Application.DTOs.Products;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ProductsController : ControllerBase
{
    private readonly IProductService _svc;
    public ProductsController(IProductService svc) => _svc = svc;

    [OutputCache(PolicyName = "catalog")]
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null,
        [FromQuery] Guid? categoryId = null, [FromQuery] Guid? brandId = null, [FromQuery] decimal? minPrice = null, [FromQuery] decimal? maxPrice = null,
        [FromQuery] bool? featured = null, [FromQuery] string? sort = null, [FromQuery] bool? active = null, [FromQuery] string? stock = null, CancellationToken ct = default)
        => Ok(await _svc.GetAllAsync(page, pageSize, search, categoryId, brandId, minPrice, maxPrice, featured, sort, User.Can("products"), active, stock, ct));

    /// <summary>The homepage lists: picks, popular, on sale and newest. Refreshed about once a minute.</summary>
    [OutputCache(PolicyName = "catalog")]
    [HttpGet("home")]
    public async Task<IActionResult> Home([FromServices] IMemoryCache cache, CancellationToken ct = default)
        => Ok(await cache.GetOrCreateAsync("home-products", e => { e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(1); return _svc.GetHomeAsync(ct); }));

    [Authorize(Roles = "Admin")]
    [HttpGet("export")]
    public async Task<IActionResult> Export(CancellationToken ct = default) => File(await _svc.ExportCsvAsync(ct), "text/csv", $"products-{DateTime.UtcNow:yyyy-MM-dd}.csv");

    /// <summary>Checks a CSV file, or applies it when it has no problems.</summary>
    [Authorize(Roles = "Admin")]
    [HttpPost("import")]
    [RequestSizeLimit(12 * 1024 * 1024)]
    public async Task<IActionResult> Import(IFormFile file, [FromServices] IProductImport import, [FromQuery] bool apply = false, [FromQuery] bool createMissing = false, CancellationToken ct = default)
    {
        if (file is not { Length: > 0 and <= 10 * 1024 * 1024 }) return BadRequest(new { message = "Choose a CSV file of at most 10 MB." });
        using var reader = new StreamReader(file.OpenReadStream(), new System.Text.UTF8Encoding(false, true));
        string text;
        try { text = await reader.ReadToEndAsync(ct); }
        catch (System.Text.DecoderFallbackException) { return BadRequest(new { message = "Save the file as “CSV UTF-8” and try again. Otherwise letters such as é or বা would be damaged." }); }
        return Ok(await import.RunAsync(text, apply, createMissing, ct));
    }

    [OutputCache(PolicyName = "catalog")]
    [HttpGet("bought-together")]
    public async Task<IActionResult> BoughtTogether([FromQuery] List<Guid> ids, [FromQuery] int take = 6, CancellationToken ct = default) => Ok(await _svc.GetBoughtTogetherAsync(ids, take, ct));

    [OutputCache(PolicyName = "catalog")]
    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, CancellationToken ct = default)
    {
        var r = await _svc.GetByIdAsync(id, User.Can("products"), ct);
        return r == null ? NotFound() : Ok(r);
    }

    /// <summary>Product page lookup by its URL name, e.g. /api/products/by-slug/linen-throw.</summary>
    [OutputCache(PolicyName = "catalog")]
    [HttpGet("by-slug/{slug}")]
    public async Task<IActionResult> GetBySlug(string slug, CancellationToken ct = default)
    {
        var r = await _svc.GetBySlugAsync(slug, User.Can("products"), ct);
        return r == null ? NotFound() : Ok(r);
    }

    [OutputCache(PolicyName = "catalog")]
    [HttpGet("{id:guid}/related")]
    public async Task<IActionResult> Related(Guid id, [FromQuery] int take = 8, CancellationToken ct = default)
        => Ok(await _svc.GetRelatedAsync(id, take, ct));

    [Authorize(Policy = "perm:products")]
    [HttpPost]
    public async Task<IActionResult> Create(CreateProductRequest request, CancellationToken ct = default)
        => Ok(await _svc.CreateAsync(request, ct));

    [Authorize(Policy = "perm:products")]
    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, UpdateProductRequest request, CancellationToken ct = default)
    {
        var r = await _svc.UpdateAsync(id, request, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [Authorize(Policy = "perm:products")]
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct = default)
        => (await _svc.DeleteAsync(id, ct)) ? NoContent() : NotFound();
}
