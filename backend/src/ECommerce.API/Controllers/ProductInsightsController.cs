using ECommerce.Application.DTOs.Insights;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Caching.Memory;

namespace ECommerce.API.Controllers;

/// <summary>Who is looking at a product. The number of viewers is public; everything else is for administrators.</summary>
[ApiController]
[Route("api/products/{productId:guid}")]
[EnableRateLimiting("product-activity")]
public class ProductInsightsController(Microsoft.AspNetCore.SignalR.IHubContext<ECommerce.API.Live.StoreHub> hub, Microsoft.Extensions.Caching.Memory.IMemoryCache cache, IProductInsightsService _svc) : ControllerBase
{
    private bool IsStaff => User.IsInRole("Admin") || User.IsInRole("Employee");

    [HttpGet("viewers")]
    public async Task<IActionResult> Viewers(Guid productId, CancellationToken ct = default) => Ok(new ViewersDto(await _svc.ViewersAsync(productId, ct)));

    /// <summary>Sent while a shopper has the page open. Staff see the number without being counted.</summary>
    [HttpPost("viewers/{visitorId:guid}")]
    public async Task<IActionResult> CheckIn(Guid productId, Guid visitorId, CancellationToken ct = default)
    {
        if (IsStaff) return await Viewers(productId, ct);
        return await _svc.CheckInAsync(productId, visitorId, ct) is int viewers ? Ok(new ViewersDto(await AnnounceAsync(productId, viewers))) : NotFound();
    }

    /// <summary>Tells the other open pages, but only when the number is a different one.</summary>
    private async Task<int> AnnounceAsync(Guid productId, int viewers)
    {
        var key = $"viewers:{productId}";
        if (cache.TryGetValue(key, out int before) && before == viewers) return viewers;
        cache.Set(key, viewers, TimeSpan.FromMinutes(2));
        await hub.Clients.Group(LiveGroups.Product(productId)).SendAsync("viewers", productId, viewers);
        return viewers;
    }

    [HttpPost("viewers/{visitorId:guid}/leave")]
    public async Task<IActionResult> Leave(Guid productId, Guid visitorId, CancellationToken ct = default)
    {
        await _svc.LeaveAsync(productId, visitorId, ct);
        await AnnounceAsync(productId, await _svc.ViewersAsync(productId, ct));
        return NoContent();
    }

    /// <summary>Guest bags live in the browser, so the page reports them. Signed-in adds are recorded by the cart itself.</summary>
    [HttpPost("cart-adds")]
    public async Task<IActionResult> GuestCartAdd(Guid productId, CartAddReport report, CancellationToken ct = default)
    {
        if (User.Identity?.IsAuthenticated == true) return NoContent();
        return await _svc.RecordCartAddAsync(productId, report.Quantity, ct) ? NoContent() : NotFound();
    }

    [HttpGet("insights")]
    [Authorize(Policy = "perm:reports")]
    [DisableRateLimiting]
    public async Task<IActionResult> Insights(Guid productId, CancellationToken ct = default)
        => await _svc.GetProductAsync(productId, ct) is { } insights ? Ok(insights) : NotFound();
}
