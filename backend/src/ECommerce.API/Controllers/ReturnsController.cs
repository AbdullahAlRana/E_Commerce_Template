using ECommerce.Application.DTOs.Returns;
using ECommerce.Application.Services.Interfaces;
using ECommerce.Domain.Enums;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace ECommerce.API.Controllers;

[ApiController]
[Route("api/returns")]
[Authorize]
public class ReturnsController : ControllerBase
{
    private readonly IReturnService _svc;
    public ReturnsController(IReturnService svc) => _svc = svc;

    private string UserId => User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value
        ?? User.FindFirst(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)?.Value ?? string.Empty;
    private bool IsStaff => User.IsInRole("Admin") || User.IsInRole("Employee");

    [HttpPost("/api/orders/{orderId:guid}/returns")]
    public async Task<IActionResult> Create(Guid orderId, CreateReturnRequest request, CancellationToken ct = default)
        => Ok(await _svc.CreateAsync(UserId, orderId, request, ct));

    [HttpGet("/api/orders/{orderId:guid}/returns")]
    public async Task<IActionResult> ForOrder(Guid orderId, CancellationToken ct = default)
        => Ok(await _svc.GetForOrderAsync(orderId, UserId, IsStaff, ct));

    [Authorize(Roles = "Admin,Employee")]
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] int page = 1, [FromQuery] int pageSize = 20, [FromQuery] ReturnStatus? status = null, [FromQuery] string? search = null, CancellationToken ct = default)
        => Ok(await _svc.GetAllAsync(page, pageSize, status, search, ct));

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, CancellationToken ct = default)
    {
        var r = await _svc.GetByIdAsync(id, UserId, IsStaff, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [Authorize(Roles = "Admin,Employee")]
    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, UpdateReturnRequest request, CancellationToken ct = default)
    {
        var r = await _svc.UpdateAsync(id, request, ct);
        return r == null ? NotFound() : Ok(r);
    }

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id, CancellationToken ct = default)
    {
        var r = await _svc.CancelAsync(id, UserId, ct);
        return r == null ? NotFound() : Ok(r);
    }
}
