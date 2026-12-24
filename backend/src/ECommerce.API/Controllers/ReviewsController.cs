using ECommerce.Application.DTOs.Reviews;
using ECommerce.Application.Services.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ReviewsController : ControllerBase
{
    private readonly IReviewService _svc;
    public ReviewsController(IReviewService svc) => _svc = svc;

    [HttpGet("product/{productId:guid}")]
    public async Task<IActionResult> ByProduct(Guid productId, CancellationToken ct = default)
        => Ok(await _svc.GetByProductAsync(productId, ct));

    [Authorize]
    [HttpPost]
    public async Task<IActionResult> Create(CreateReviewRequest request, CancellationToken ct = default)
    {
        var userId = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
            ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value ?? string.Empty;
        return Ok(await _svc.CreateAsync(userId, PublicName(User), request, ct));
    }

    /// <summary>"First L." rather than the login name, which is the user's email address.</summary>
    internal static string PublicName(System.Security.Claims.ClaimsPrincipal user)
    {
        var first = user.FindFirst(System.Security.Claims.ClaimTypes.GivenName)?.Value?.Trim();
        var last = user.FindFirst(System.Security.Claims.ClaimTypes.Surname)?.Value?.Trim();
        return string.IsNullOrEmpty(first) ? "Customer" : string.IsNullOrEmpty(last) ? first : $"{first} {last[0]}.";
    }

    [Authorize]
    [HttpGet("to-review")]
    public async Task<IActionResult> ToReview(CancellationToken ct = default)
        => Ok(await _svc.GetToReviewAsync(User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)!.Value, ct));

    [Authorize(Policy = "perm:support")]
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] int? rating = null, [FromQuery] string? search = null, CancellationToken ct = default)
        => Ok(await _svc.GetAllAsync(page, pageSize, rating, search, ct));

    [Authorize(Roles = "Admin")]
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct = default)
        => (await _svc.DeleteAsync(id, ct)) ? NoContent() : NotFound();
}