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

    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] string? search = null,
        [FromQuery] Guid? categoryId = null, [FromQuery] Guid? brandId = null, [FromQuery] decimal? minPrice = null, [FromQuery] decimal? maxPrice = null,
        [FromQuery] bool? featured = null, [FromQuery] string? sort = null, [FromQuery] bool? active = null, [FromQuery] string? stock = null, CancellationToken ct = default)
        => Ok(await _svc.GetAllAsync(page, pageSize, search, categoryId, brandId, minPrice, maxPrice, featured, sort, User.IsInRole("Admin") || User.IsInRole("Employee"), active, stock, ct));

    /// <summary>The homepage lists: picks, popular, on sale and newest. Refreshed about once a minute.</summary>
    [HttpGet("home")]
    public async Task<IActionResult> Home([FromServices] IMemoryCache cache, CancellationToken ct = default)
        => Ok(await cache.GetOrCreateAsync("home-products", e => { e.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(1); return _svc.GetHomeAsync(ct); }));

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, CancellationToken ct = default)
    {
        var r = await _svc.GetByIdAsync(id, User.IsInRole("Admin") || User.IsInRole("Employee"), ct);
        return r == null ? NotFound() : Ok(r);
    }

    /// <summary>Product page lookup by its URL name, e.g. /api/products/by-slug/linen-throw.</summary>
    [HttpGet("by-slug/{slug}")]
    public async Task<IActionResult> GetBySlug(string slug, CancellationToken ct = default)
    {
        var r = await _svc.GetBySlugAsync(slug, User.IsInRole("Admin") || User.IsInRole("Employee"), ct);
        return r == null ? NotFound() : Ok(r);
    }

    [HttpGet("{id:guid}/related")]
    public async Task<IActionResult> Related(Guid id, [FromQuery] int take = 8, CancellationToken ct = default)
        => Ok(await _svc.GetRelatedAsync(id, take, ct));

    [Authorize(Roles = "Admin,Employee")]
    [HttpPost]
    public async Task<IActionResult> Create(CreateProductRequest request, CancellationToken ct = default)
        => Ok(await _svc.CreateAsync(request, ct));

    [Authorize(Roles = "Admin,Employee")]
    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, UpdateProductRequest request, CancellationToken ct = default)
    {
        var r = await _svc.UpdateAsync(id, request, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [Authorize(Roles = "Admin,Employee")]
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct = default)
        => (await _svc.DeleteAsync(id, ct)) ? NoContent() : NotFound();
}
