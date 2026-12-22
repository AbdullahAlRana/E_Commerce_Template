using ECommerce.Application.DTOs.Cart;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class CartController : ControllerBase
{
    private readonly ICartService _svc;
    private readonly IProductInsightsService _insights;
    private readonly ILogger<CartController> _log;
    public CartController(ICartService svc, IProductInsightsService insights, ILogger<CartController> log) { _svc = svc; _insights = insights; _log = log; }

    private string UserId => User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
        ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value ?? string.Empty;

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct = default) => Ok(await _svc.GetCartAsync(UserId, ct));

    [HttpPost("items")]
    public async Task<IActionResult> Add(AddToCartRequest request, CancellationToken ct = default)
    {
        var cart = await _svc.AddItemAsync(UserId, request, ct);
        if (!User.IsInRole("Admin") && !User.IsInRole("Employee"))
        {
            // The item is already in the bag, so a problem with the statistics must not fail the request.
            try { await _insights.RecordCartAddAsync(request.ProductId, request.Quantity, CancellationToken.None); }
            catch (Exception e) { _log.LogWarning(e, "A bag add could not be recorded for insights."); }
        }
        return Ok(cart);
    }

    [HttpPost("merge")]
    public async Task<IActionResult> Merge(MergeCartRequest request, CancellationToken ct = default) => Ok(await _svc.MergeGuestItemsAsync(UserId, request, ct));

    [HttpPut("items/{itemId:guid}")]
    public async Task<IActionResult> Update(Guid itemId, UpdateCartItemRequest request, CancellationToken ct = default) => Ok(await _svc.UpdateItemAsync(UserId, itemId, request, ct));

    [HttpDelete("items/{itemId:guid}")]
    public async Task<IActionResult> Remove(Guid itemId, CancellationToken ct = default) => Ok(await _svc.RemoveItemAsync(UserId, itemId, ct));

    [HttpDelete]
    public async Task<IActionResult> Clear(CancellationToken ct = default) { await _svc.ClearAsync(UserId, ct); return NoContent(); }
}
